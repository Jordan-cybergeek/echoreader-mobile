<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/*
 * Admin membership management.
 *   GET  overview        members, tiers, providers, status, usage, costs, alerts
 *   GET  user_detail     one account: memberships, payments, refunds, usage, events
 *   GET  events          recent billing events and the failed-event queue
 *   POST grant           time-limited manual membership (permission + step-up + audit)
 *   POST revoke          revoke a manual membership
 *   POST plan_update     price and allowance settings, price approval
 *   POST product_set     activate a store product mapping after approval
 *   POST event_retry     retry one failed billing event
 *   POST reconcile       run daily reconciliation now
 *   POST alert_ack       acknowledge an operator alert
 *
 * Every POST needs memberships.manage, the same-origin check, a recent administrator
 * password check (account_admin.php?action=step_up) and is written to admin_audit.
 */

$actorId = require_user_id();
$action = strtolower(trim((string)($_GET['action'] ?? 'overview')));
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$viewPermissions = ['overview', 'user_detail', 'events'];
if (in_array($action, $viewPermissions, true)) {
    if (!user_has_permission($actorId, 'memberships.view')) {
        reply(['error' => 'You do not have permission to view memberships.'], 403);
    }
    if ($method !== 'GET') reply(['error' => 'Use GET for this action.'], 405);
} else {
    if (!user_has_permission($actorId, 'memberships.manage')) {
        reply(['error' => 'You do not have permission to manage memberships.'], 403);
    }
    if ($method !== 'POST') reply(['error' => 'Use POST for this action.'], 405);
    require_same_origin();
    $body = request_body();
    if ((int)($_SESSION['admin_stepup_until'] ?? 0) < time()) {
        reply(['error' => 'Additional administrator verification is required.'], 428);
    }
}

function membership_money(int $cents, string $currency = 'USD'): string
{
    if (strtoupper($currency) === 'USD') return '$' . number_format($cents / 100, 2);
    return $currency . ' ' . number_format($cents / 100, 2);
}

if ($action === 'overview') {
    $q = trim((string)($_GET['q'] ?? ''));
    $filter = strtolower(trim((string)($_GET['filter'] ?? 'all')));
    $period = subs_period_start();
    $params = [];
    $where = '1=1';
    if ($q !== '') {
        $where .= ' AND (u.id=? OR u.email LIKE ? OR u.name LIKE ?)';
        $params[] = ctype_digit($q) ? (int)$q : 0;
        $params[] = '%' . $q . '%';
        $params[] = '%' . $q . '%';
    }
    $sql = "SELECT u.id,u.name,u.email,u.username,u.echo_plus,u.is_admin,u.is_super_admin,u.account_status
        FROM users u WHERE $where ORDER BY u.id DESC LIMIT 100";
    $query = $pdo->prepare($sql);
    $query->execute($params);
    $users = $query->fetchAll();
    $plans = subs_plans($pdo);
    $members = [];
    $matched = 0;
    foreach ($users as $user) {
        $userId = (int)$user['id'];
        $effective = subs_user_effective($pdo, $userId);
        if ($filter !== 'all') {
            $matching = false;
            $mq = $pdo->prepare('SELECT status,cancel_at_period_end,current_period_end FROM memberships WHERE user_id=? ORDER BY id DESC');
            $mq->execute([$userId]);
            $rows = $mq->fetchAll();
            foreach ($rows as $row) {
                $isCancelled = $row['status'] === 'canceled' || (int)$row['cancel_at_period_end'] === 1 || in_array($row['status'], ['expired', 'revoked', 'refunded', 'chargeback'], true);
                if ($filter === 'cancelled' && $isCancelled) $matching = true;
                if ($filter === 'active' && subs_membership_active($row) && !$isCancelled) $matching = true;
                if ($filter === 'paid' && subs_membership_active($row)) $matching = true;
            }
            if ($filter === 'free' && $effective['plan_key'] === 'free') $matching = true;
            if (!$matching) continue;
        }
        $matched++;
        $uq = $pdo->prepare('SELECT service,used,reserved,limit_units,cost_usd FROM subscription_usage WHERE user_id=? AND period_start=?');
        $uq->execute([$userId, $period]);
        $usage = ['tts' => ['used' => 0, 'limit' => 0, 'cost_usd' => 0.0], 'ai' => ['used' => 0, 'limit' => 0, 'cost_usd' => 0.0]];
        foreach ($uq->fetchAll() as $row) {
            $svc = $row['service'] === 'ai' ? 'ai' : 'tts';
            $usage[$svc] = ['used' => (int)$row['used'], 'limit' => (int)$row['limit_units'], 'cost_usd' => (float)$row['cost_usd']];
        }
        $mq = $pdo->prepare('SELECT id,plan_key,source,provider,status,current_period_start,current_period_end,grace_until,cancel_at_period_end,grant_expires_at FROM memberships WHERE user_id=? ORDER BY id DESC LIMIT 5');
        $mq->execute([$userId]);
        $rows = [];
        foreach ($mq->fetchAll() as $row) {
            $rows[] = [
                'id' => (int)$row['id'], 'plan_key' => $row['plan_key'], 'source' => $row['source'],
                'provider' => $row['provider'], 'status' => $row['status'],
                'period_start' => $row['current_period_start'], 'period_end' => $row['current_period_end'],
                'grace_until' => $row['grace_until'], 'cancel_at_period_end' => (bool)$row['cancel_at_period_end'],
                'grant_expires_at' => $row['grant_expires_at'], 'active' => subs_membership_active($row),
            ];
        }
        $paid = $pdo->prepare("SELECT COUNT(*) FROM payment_transactions WHERE user_id=? AND status='succeeded'");
        $paid->execute([$userId]);
        $members[] = [
            'user_id' => $userId,
            'name' => $user['name'],
            'email' => $user['email'],
            'plan_key' => $effective['plan_key'],
            'plan_name' => $plans[$effective['plan_key']]['display_name'] ?? ucfirst($effective['plan_key']),
            'source' => $effective['source'],
            'provider' => $effective['provider'],
            'status' => $effective['status'],
            'renewal_date' => $effective['period_end'],
            'cancel_at_period_end' => $effective['cancel_at_period_end'],
            'memberships' => $rows,
            'usage' => $usage,
            'est_cost_usd' => round($usage['tts']['cost_usd'] + $usage['ai']['cost_usd'], 4),
            'payments_count' => (int)$paid->fetchColumn(),
        ];
    }

    $alerts = $pdo->query("SELECT id,alert_key,severity,message,created_at FROM platform_alerts WHERE status='open' ORDER BY id DESC LIMIT 50")->fetchAll();
    $failedEvents = (int)$pdo->query("SELECT COUNT(*) FROM payment_events WHERE status='failed'")->fetchColumn();
    $lastRun = $pdo->query('SELECT ran_by,started_at,finished_at,checked_count,mismatch_count FROM reconciliation_runs ORDER BY id DESC LIMIT 1')->fetch() ?: null;
    $counts = $pdo->query("SELECT
        COALESCE(SUM(status='active'),0) AS active_memberships,
        COALESCE(SUM(status IN ('canceled','expired','revoked','refunded','chargeback')),0) AS cancelled_memberships,
        COUNT(*) AS total_memberships FROM memberships")->fetch();
    $monthCost = (float)$pdo->query("SELECT COALESCE(SUM(cost_usd),0) FROM subscription_usage WHERE period_start=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')")->fetchColumn();
    $budgetState = subs_app_budget_state($pdo);
    $products = $pdo->query('SELECT id,provider,product_id,plan_key,billing_period,price_cents,currency,active FROM payment_products ORDER BY provider,plan_key')->fetchAll();
    $paymentsConfig = subs_payments_config($config);
    $providers = [
        'web' => trim((string)($paymentsConfig['web']['webhook_secret'] ?? '')) !== '',
        'google_play' => trim((string)($paymentsConfig['google_play']['package_name'] ?? '')) !== '',
        'apple' => trim((string)($paymentsConfig['apple']['bundle_id'] ?? '')) !== '',
    ];
    reply([
        'members' => $members,
        'matched' => $matched,
        'plans' => array_values(array_map('subs_public_plan', $plans)),
        'counts' => [
            'active_memberships' => (int)$counts['active_memberships'],
            'cancelled_memberships' => (int)$counts['cancelled_memberships'],
            'total_memberships' => (int)$counts['total_memberships'],
            'failed_events' => $failedEvents,
        ],
        'costs' => ['month_est_usd' => round($monthCost, 4), 'budget_usd' => $budgetState['budget_usd'], 'spent_usd' => round($budgetState['spent_usd'], 4)],
        'payments' => [
            'mode' => $paymentsConfig['mode'],
            'enabled' => subs_payments_enabled($config),
            'providers_configured' => $providers,
            'products' => $products,
            'webhook_url' => account_base_url($config) . '/api/billing.php?provider=',
        ],
        'alerts' => $alerts,
        'last_reconciliation' => $lastRun,
        'period_start' => $period,
    ]);
}

if ($action === 'user_detail') {
    $userId = (int)($_GET['user_id'] ?? 0);
    if ($userId < 1) reply(['error' => 'Choose an account.'], 422);
    $uq = $pdo->prepare('SELECT id,name,email,username,echo_plus,is_admin,is_super_admin,account_status FROM users WHERE id=?');
    $uq->execute([$userId]);
    $user = $uq->fetch();
    if (!$user) reply(['error' => 'Account not found.'], 404);
    $effective = subs_user_effective($pdo, $userId);
    $memberships = $pdo->prepare('SELECT * FROM memberships WHERE user_id=? ORDER BY id DESC LIMIT 50');
    $memberships->execute([$userId]);
    $payments = $pdo->prepare('SELECT id,provider,provider_transaction_id,plan_key,product_id,amount_cents,currency,status,event_time,created_at FROM payment_transactions WHERE user_id=? ORDER BY id DESC LIMIT 50');
    $payments->execute([$userId]);
    $refunds = $pdo->prepare('SELECT id,provider,provider_refund_id,amount_cents,currency,status,reason,created_at FROM payment_refunds WHERE user_id=? ORDER BY id DESC LIMIT 50');
    $refunds->execute([$userId]);
    $usage = $pdo->prepare('SELECT service,period_start,used,reserved,limit_units,cost_usd FROM subscription_usage WHERE user_id=? ORDER BY period_start DESC, service ASC LIMIT 24');
    $usage->execute([$userId]);
    $events = $pdo->prepare('SELECT id,membership_id,event_type,detail,actor,created_at FROM subscription_events WHERE user_id=? ORDER BY id DESC LIMIT 50');
    $events->execute([$userId]);
    $tokens = ['tts' => subs_usage_snapshot($pdo, $userId, 'tts'), 'ai' => subs_usage_snapshot($pdo, $userId, 'ai')];
    reply([
        'user' => $user,
        'effective' => ['plan_key' => $effective['plan_key'], 'source' => $effective['source'], 'provider' => $effective['provider'], 'status' => $effective['status'], 'renewal_date' => $effective['period_end']],
        'memberships' => $memberships->fetchAll(),
        'payments' => $payments->fetchAll(),
        'refunds' => $refunds->fetchAll(),
        'usage' => $usage->fetchAll(),
        'snapshots' => $tokens,
        'events' => $events->fetchAll(),
    ]);
}

if ($action === 'events') {
    $status = strtolower(trim((string)($_GET['status'] ?? 'all')));
    $where = $status === 'failed' ? "WHERE status='failed'" : '';
    $rows = $pdo->query("SELECT id,provider,event_id,event_type,event_time,signature_valid,status,attempts,error,user_id,received_at,processed_at,next_retry_at FROM payment_events $where ORDER BY id DESC LIMIT 100")->fetchAll();
    reply(['events' => $rows, 'failed_count' => (int)$pdo->query("SELECT COUNT(*) FROM payment_events WHERE status='failed'")->fetchColumn()]);
}

if ($action === 'grant') {
    $userId = (int)($body['user_id'] ?? 0);
    $planKey = strtolower(trim((string)($body['plan_key'] ?? '')));
    $days = (int)($body['days'] ?? 0);
    $reason = trim((string)($body['reason'] ?? ''));
    $result = subs_grant_admin($pdo, $actorId, $userId, $planKey, $days, $reason);
    if (empty($result['ok'])) reply(['error' => $result['error']], 422);
    reply(['ok' => true, 'membership_id' => $result['membership_id']]);
}

if ($action === 'revoke') {
    $membershipId = (int)($body['membership_id'] ?? 0);
    $reason = trim((string)($body['reason'] ?? ''));
    $result = subs_revoke_admin($pdo, $actorId, $membershipId, $reason);
    if (empty($result['ok'])) reply(['error' => $result['error']], 422);
    reply(['ok' => true]);
}

if ($action === 'plan_update') {
    $planKey = strtolower(trim((string)($body['plan_key'] ?? '')));
    $plan = subs_plan($pdo, $planKey);
    if (!$plan) reply(['error' => 'Plan not found.'], 404);
    $updates = [];
    $before = $plan;
    if (array_key_exists('price_cents', $body)) {
        $price = (int)$body['price_cents'];
        if ($planKey === 'free' && $price !== 0) reply(['error' => 'The Free plan must stay at zero.'], 422);
        if ($price < 0 || $price > 10000000) reply(['error' => 'Price is out of range.'], 422);
        $updates['price_cents'] = $price;
    }
    if (array_key_exists('tts_monthly_chars', $body)) {
        $value = (int)$body['tts_monthly_chars'];
        if ($value < 0 || $value > 5000000) reply(['error' => 'Narration allowance is out of range.'], 422);
        $updates['tts_monthly_chars'] = $value;
    }
    if (array_key_exists('ai_monthly_tokens', $body)) {
        $value = (int)$body['ai_monthly_tokens'];
        if ($value < 0 || $value > 5000000) reply(['error' => 'AI allowance is out of range.'], 422);
        if ($planKey !== 'pro_plus' && $value > 0) reply(['error' => 'Only Pro Plus includes Ask Echo.'], 422);
        $updates['ai_monthly_tokens'] = $value;
    }
    if (array_key_exists('price_approved', $body)) {
        $approved = filter_var($body['price_approved'], FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
        if ($approved === 1 && $planKey !== 'free' && !user_is_super_admin($actorId)) {
            reply(['error' => 'Only a Super Admin can approve a price.'], 403);
        }
        $updates['price_approved'] = $approved;
    }
    if (!$updates) reply(['error' => 'No plan values were changed.'], 422);
    $sets = [];
    $values = [];
    foreach ($updates as $column => $value) { $sets[] = $column . '=?'; $values[] = $value; }
    $values[] = $planKey;
    $pdo->prepare('UPDATE subscription_plans SET ' . implode(',', $sets) . ' WHERE plan_key=?')->execute($values);
    record_admin_event($pdo, $actorId, 'membership_plan_update', null, 'Plan update: ' . $planKey, json_encode($before, JSON_UNESCAPED_SLASHES), json_encode($updates, JSON_UNESCAPED_SLASHES));
    reply(['ok' => true, 'plan' => subs_public_plan((array)subs_plan($pdo, $planKey))]);
}

if ($action === 'product_set') {
    $id = (int)($body['id'] ?? 0);
    $query = $pdo->prepare('SELECT * FROM payment_products WHERE id=?');
    $query->execute([$id]);
    $product = $query->fetch();
    if (!$product) reply(['error' => 'Product mapping not found.'], 404);
    $active = filter_var($body['active'] ?? $product['active'], FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
    $productId = trim((string)($body['product_id'] ?? $product['product_id']));
    if ($productId === '' || strlen($productId) > 191) reply(['error' => 'Enter a valid store product ID.'], 422);
    $planKey = strtolower(trim((string)($body['plan_key'] ?? $product['plan_key'])));
    if (!in_array($planKey, ['plus', 'pro_plus'], true)) reply(['error' => 'Choose Plus or Pro Plus.'], 422);
    if ($active === 1) {
        $plan = subs_plan($pdo, $planKey);
        if (!$plan || !$plan['price_approved']) {
            reply(['error' => 'Approve the plan price before activating a product.'], 409);
        }
        if (!user_is_super_admin($actorId)) reply(['error' => 'Only a Super Admin can activate a payment product.'], 403);
    }
    $pdo->prepare('UPDATE payment_products SET product_id=?, plan_key=?, active=?, updated_at=UTC_TIMESTAMP() WHERE id=?')
        ->execute([$productId, $planKey, $active, $id]);
    record_admin_event($pdo, $actorId, 'membership_product_update', null, 'Product ' . $product['provider'] . ' ' . $productId, $product['product_id'] . '/' . $product['plan_key'] . '/' . $product['active'], $productId . '/' . $planKey . '/' . $active);
    reply(['ok' => true]);
}

if ($action === 'event_retry') {
    $eventId = (int)($body['event_id'] ?? 0);
    $result = subs_retry_event($pdo, $eventId);
    if (empty($result['ok'])) {
        record_admin_event($pdo, $actorId, 'membership_event_retry', null, 'Event #' . $eventId . ': ' . (string)($result['error'] ?? ''), null, 'failed', false);
        reply(['error' => $result['error'] ?? 'Retry failed.'], 409);
    }
    record_admin_event($pdo, $actorId, 'membership_event_retry', null, 'Event #' . $eventId . ' retried', null, (string)($result['action'] ?? 'processed'));
    reply(['ok' => true, 'result' => $result['action'] ?? 'processed']);
}

if ($action === 'reconcile') {
    $result = subs_reconcile($pdo, 'admin#' . $actorId);
    record_admin_event($pdo, $actorId, 'membership_reconcile', null, 'Reconciliation run #' . $result['run_id'], null, json_encode($result['summary'], JSON_UNESCAPED_SLASHES));
    reply(['ok' => true, 'run_id' => $result['run_id'], 'checked' => $result['checked'], 'mismatches' => $result['mismatches'], 'summary' => $result['summary']]);
}

if ($action === 'alert_ack') {
    $alertId = (int)($body['alert_id'] ?? 0);
    $pdo->prepare("UPDATE platform_alerts SET status='acknowledged', acknowledged_by=?, acknowledged_at=UTC_TIMESTAMP() WHERE id=? AND status='open'")
        ->execute([$actorId, $alertId]);
    record_admin_event($pdo, $actorId, 'membership_alert_ack', null, 'Alert #' . $alertId, 'open', 'acknowledged');
    reply(['ok' => true]);
}

reply(['error' => 'Unknown membership admin action.'], 404);
