<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/*
 * Membership endpoints for the signed-in reader.
 *
 *   GET  catalogue          public plan catalogue (prices, features, allowances)
 *   GET  me                 current plan, renewal date and remaining usage
 *   POST checkout           start a web purchase (disabled until payments are approved)
 *   GET  manage             where to manage or cancel a subscription
 *   POST restore            restore purchases after a reinstall (provider verified)
 *
 * No action here grants premium access. Checkout returns never do either:
 * entitlements change only through a signed webhook or store verification.
 */

$action = strtolower(trim((string)($_GET['action'] ?? 'catalogue')));
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$payments = subs_payments_config($config);
$paymentsEnabled = subs_payments_enabled($config);

if ($action === 'catalogue' && $method === 'GET') {
    $plans = array_map('subs_public_plan', array_values(subs_plans($pdo)));
    // Active store product IDs let the phone app ask the store for its prices.
    $storeProducts = ['google_play' => [], 'apple' => []];
    $mapped = $pdo->query("SELECT provider, plan_key, product_id FROM payment_products WHERE active=1 AND provider IN ('google_play','apple')")->fetchAll();
    foreach ($mapped as $row) {
        $storeProducts[(string)$row['provider']][(string)$row['plan_key']] = (string)$row['product_id'];
    }
    reply([
        'plans' => $plans,
        'store_products' => $storeProducts,
        'payments' => [
            'enabled' => $paymentsEnabled,
            'mode' => $payments['mode'],
            'message' => $paymentsEnabled ? '' : 'Payments are not switched on yet. An administrator can change your plan in the meantime.',
        ],
        'resets_at' => subs_period_reset(),
    ]);
}

if ($action === 'me' && $method === 'GET') {
    $userId = require_user_id();
    $effective = subs_user_effective($pdo, $userId);
    $plan = $effective['plan'];
    $tts = subs_usage_snapshot($pdo, $userId, 'tts');
    $ai = subs_usage_snapshot($pdo, $userId, 'ai');
    $memberships = [];
    $mq = $pdo->prepare('SELECT id,plan_key,source,provider,status,current_period_start,current_period_end,grace_until,cancel_at_period_end,grant_expires_at FROM memberships WHERE user_id=? ORDER BY id DESC LIMIT 20');
    $mq->execute([$userId]);
    foreach ($mq->fetchAll() as $row) {
        $memberships[] = [
            'id' => (int)$row['id'],
            'plan_key' => $row['plan_key'],
            'source' => $row['source'],
            'provider' => $row['provider'],
            'status' => $row['status'],
            'period_start' => $row['current_period_start'],
            'period_end' => $row['current_period_end'],
            'grace_until' => $row['grace_until'],
            'cancel_at_period_end' => (bool)$row['cancel_at_period_end'],
            'grant_expires_at' => $row['grant_expires_at'],
            'active' => subs_membership_active($row),
        ];
    }
    $transactions = [];
    $tq = $pdo->prepare('SELECT provider,plan_key,amount_cents,currency,status,event_time,created_at FROM payment_transactions WHERE user_id=? ORDER BY id DESC LIMIT 20');
    $tq->execute([$userId]);
    foreach ($tq->fetchAll() as $row) {
        $transactions[] = [
            'provider' => $row['provider'],
            'plan_key' => $row['plan_key'],
            'amount_cents' => (int)$row['amount_cents'],
            'currency' => $row['currency'],
            'status' => $row['status'],
            'date' => $row['event_time'] ?? $row['created_at'],
        ];
    }
    reply([
        'plan' => $plan ? subs_public_plan($plan) : null,
        'plan_key' => $effective['plan_key'],
        'source' => $effective['source'],
        'provider' => $effective['provider'],
        'status' => $effective['status'],
        'renewal_date' => $effective['period_end'],
        'cancel_at_period_end' => $effective['cancel_at_period_end'],
        'usage' => [
            'narration' => [
                'used' => $tts['used'],
                'reserved' => $tts['reserved'],
                'limit' => $tts['limit'],
                'remaining' => $tts['remaining'],
                'resets_at' => $tts['resets_at'],
            ],
            'assistant' => [
                'used' => $ai['used'],
                'reserved' => $ai['reserved'],
                'limit' => $ai['limit'],
                'remaining' => $ai['remaining'],
                'resets_at' => $ai['resets_at'],
            ],
        ],
        'memberships' => $memberships,
        'payments' => $transactions,
        'payment_account_token' => subs_ensure_account_token($pdo, $userId),
        'payments_enabled' => $paymentsEnabled,
    ]);
}

if ($action === 'checkout' && $method === 'POST') {
    $userId = require_user_id();
    require_same_origin();
    $body = request_body();
    $planKey = strtolower(trim((string)($body['plan_key'] ?? '')));
    if (!in_array($planKey, ['plus', 'pro_plus'], true)) {
        reply(['error' => 'Choose EchoReader Plus or EchoReader Pro Plus.'], 422);
    }
    if (!$paymentsEnabled) {
        reply(['error' => 'Payments are not switched on yet. No money was taken. Please contact support to change your plan for now.', 'code' => 'payments_disabled'], 409);
    }
    $plan = subs_plan($pdo, $planKey);
    if (!$plan || !$plan['active']) reply(['error' => 'That plan is not available.'], 404);
    if (!$plan['price_approved']) {
        reply(['error' => 'The price for this plan is waiting for owner approval.', 'code' => 'price_unapproved'], 409);
    }
    $product = $pdo->prepare("SELECT * FROM payment_products WHERE provider='web' AND plan_key=? AND active=1 LIMIT 1");
    $product->execute([$planKey]);
    $mapped = $product->fetch();
    if (!$mapped) {
        reply(['error' => 'Web checkout for this plan is not set up yet.', 'code' => 'product_not_configured'], 409);
    }
    // The web gateway adapter is connected in the payment integration phase. Until then
    // we record a pending transaction and never grant access from the return URL.
    $reference = 'er_' . bin2hex(random_bytes(12));
    $pdo->prepare("INSERT INTO payment_transactions (user_id,provider,provider_transaction_id,plan_key,product_id,amount_cents,currency,status) VALUES (?,?,?,?,?,?,?,'pending')")
        ->execute([$userId, 'web', $reference, $planKey, $mapped['product_id'], (int)$mapped['price_cents'], $mapped['currency']]);
    $checkoutUrl = trim((string)($payments['web']['checkout_url'] ?? ''));
    if ($checkoutUrl === '') {
        reply(['error' => 'The web payment gateway is not connected yet. No money was taken.', 'code' => 'gateway_not_configured'], 503);
    }
    subs_log_event($pdo, $userId, null, 'checkout_started', $planKey . ' ' . $reference, 'web');
    reply([
        'ok' => true,
        'reference' => $reference,
        'checkout_url' => $checkoutUrl,
        'note' => 'Access is added only after the gateway confirms the payment on the server. The return page cannot unlock a plan.',
    ]);
}

if ($action === 'manage' && $method === 'GET') {
    $userId = require_user_id();
    $effective = subs_user_effective($pdo, $userId);
    $portal = trim((string)($payments['web']['manage_url'] ?? ''));
    if ($effective['provider'] === 'web' && $paymentsEnabled && $portal !== '') {
        reply(['url' => $portal, 'message' => 'Manage or cancel your subscription in the payment portal.']);
    }
    if (in_array($effective['provider'], ['google_play'], true)) {
        reply(['url' => 'https://play.google.com/store/account/subscriptions', 'message' => 'Manage or cancel your subscription in Google Play.']);
    }
    if ($effective['provider'] === 'apple') {
        reply(['url' => 'https://apps.apple.com/account/subscriptions', 'message' => 'Manage or cancel your subscription in your Apple account.']);
    }
    reply(['url' => '', 'message' => 'Your plan was set by the EchoReader team. Contact support to change or cancel it.']);
}

if ($action === 'restore' && $method === 'POST') {
    $userId = require_user_id();
    require_same_origin();
    if (!$paymentsEnabled) {
        reply(['error' => 'Restoring purchases becomes available when payments are switched on.', 'code' => 'payments_disabled'], 409);
    }
    $body = request_body();
    $provider = strtolower(trim((string)($body['provider'] ?? '')));
    if (!in_array($provider, ['google_play', 'apple'], true)) {
        reply(['error' => 'Choose the store you purchased from.'], 422);
    }
    if ($provider === 'google_play') {
        $purchaseToken = trim((string)($body['purchase_token'] ?? ''));
        if ($purchaseToken === '' || strlen($purchaseToken) > 4096) {
            reply(['error' => 'The Google Play purchase could not be read. Try again from the app.'], 422);
        }
        // Restores are verified with Google Play on the server. A token from the app
        // is never trusted on its own, and it must belong to this EchoReader account.
        $billing = billing_provider('google_play');
        try {
            $normalized = $billing->verifyPurchase($payments, $purchaseToken, subs_ensure_account_token($pdo, $userId));
        } catch (Throwable $error) {
            $reason = $error->getMessage();
            if ($reason === 'This Google Play subscription is not active.') {
                reply(['error' => 'This Google Play subscription is not active.', 'code' => 'not_active'], 409);
            }
            if ($reason === 'This Google Play purchase belongs to a different EchoReader account.') {
                reply(['error' => 'This Google Play purchase belongs to a different EchoReader account.', 'code' => 'account_mismatch'], 409);
            }
            error_log('Echo Reader Google Play restore check failed: ' . $reason);
            reply(['error' => 'Google Play could not verify this purchase right now. Please try again in a moment.', 'code' => 'restore_check_failed'], 502);
        }
        $normalized['user_id'] = $userId;
        $normalized['event_time'] = subs_now();
        $rawEvent = (string)json_encode($normalized, JSON_UNESCAPED_SLASHES);
        $eventId = 'restore:' . substr(hash('sha256', $purchaseToken), 0, 48);
        $stored = subs_store_event($pdo, 'google_play', $eventId, (string)$normalized['event_type'], $rawEvent, true, $normalized);
        if (!$stored['duplicate'] || $stored['status'] !== 'processed') {
            $result = subs_process_stored_event($pdo, (int)$stored['id']);
            if (empty($result['ok'])) {
                reply(['error' => 'This Google Play purchase could not be restored. Please contact support.', 'code' => 'restore_failed'], 409);
            }
        }
        // Say the plan is active only when this Google Play subscription really is active.
        $membership = $pdo->prepare("SELECT * FROM memberships WHERE user_id=? AND provider='google_play' AND provider_subscription_id=? ORDER BY id DESC LIMIT 1");
        $membership->execute([$userId, $purchaseToken]);
        $row = $membership->fetch();
        if (!$row || !subs_membership_active($row)) {
            reply(['restored' => false, 'error' => 'This Google Play subscription has ended. Renew it in Google Play to use it again.', 'code' => 'not_active'], 409);
        }
        reply(['restored' => true, 'already' => (bool)$stored['duplicate'], 'plan_key' => $row['plan_key'], 'message' => 'Your plan is active. Thank you!']);
    }
    // Apple restores are added when the Apple app is built.
    reply(['error' => 'Apple restore is not connected yet. Contact support with your store receipt and we will restore your plan.', 'code' => 'restore_not_configured'], 503);
}

reply(['error' => 'Unknown membership action.'], 404);
