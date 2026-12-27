<?php
declare(strict_types=1);

/*
 * EchoReader Version 2 smoke tests.
 * Run on the host: php ~/v2_test.php
 * Creates temporary test accounts, checks the membership, allowance and billing
 * logic, then removes everything it created. It does not change live payments.
 */

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME'] = '/api/subscriptions.php';
$_SERVER['SERVER_NAME'] = 'app.echoreadermobile.co.za';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$apiDir = getenv('ECHO_API_DIR');
if (!$apiDir) { fwrite(STDERR, "Set ECHO_API_DIR to the api folder.
"); exit(2); }
require rtrim($apiDir, '/\\') . '/bootstrap.php';

$pass = 0; $fail = 0; $failures = [];
function check(string $name, bool $ok, string $detail = ''): void
{
    global $pass, $fail, $failures;
    if ($ok) { $pass++; echo "PASS  $name\n"; }
    else { $fail++; $failures[] = $name . ($detail !== '' ? ' — ' . $detail : ''); echo "FAIL  $name" . ($detail !== '' ? " — $detail" : '') . "\n"; }
}

$marker = 'v2test-' . bin2hex(random_bytes(4));
$createdUsers = [];
$createdEventIds = [];

// ---------------------------------------------------------------- schema
$tables = $pdo->query("SHOW TABLES")->fetchAll(PDO::FETCH_COLUMN);
foreach (['subscription_plans', 'memberships', 'subscription_usage', 'usage_reservations', 'payment_products', 'payment_events', 'payment_transactions', 'payment_refunds', 'subscription_events', 'platform_alerts', 'reconciliation_runs'] as $table) {
    check("table $table exists", in_array($table, $tables, true));
}
$plans = subs_plans($pdo);
check('three tiers in catalogue', isset($plans['free'], $plans['plus'], $plans['pro_plus']));
check('plan names standardised', ($plans['free']['display_name'] ?? '') === 'EchoReader Free' && ($plans['plus']['display_name'] ?? '') === 'EchoReader Plus' && ($plans['pro_plus']['display_name'] ?? '') === 'EchoReader Pro Plus');
check('proposed prices $5.99 and $8.99 in USD', (int)$plans['plus']['price_cents'] === 599 && (int)$plans['pro_plus']['price_cents'] === 899 && $plans['plus']['currency'] === 'USD' && $plans['pro_plus']['currency'] === 'USD');
check('paid prices not approved yet', !$plans['plus']['price_approved'] && !$plans['pro_plus']['price_approved']);
check('plans have permissions', in_array('platform.pro_plus', $plans['pro_plus']['permissions'], true) && !in_array('platform.pro_plus', $plans['free']['permissions'], true));
$perm = $pdo->query("SELECT permission_key FROM permissions WHERE permission_key IN ('memberships.view','memberships.manage')")->fetchAll(PDO::FETCH_COLUMN);
check('membership permissions seeded', count($perm) === 2);
$adminGrant = $pdo->query("SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id WHERE r.role_key='admin' AND rp.permission_key='memberships.manage'")->fetchColumn();
check('admin role can manage memberships', (int)$adminGrant === 1);

$budgetBefore = $pdo->query("SELECT setting_value FROM ai_settings WHERE setting_key='monthly_budget_usd'")->fetchColumn();
if ($budgetBefore === false) { $budgetBefore = '5.00'; }

function make_user(PDO $pdo, string $marker, string $tag, array $extra = []): int
{
    global $createdUsers;
    $email = $marker . '-' . $tag . '@example.invalid';
    $insert = $pdo->prepare("INSERT INTO users (name,username,email,password_hash,role,account_status,email_verified_at,echo_plus) VALUES (?,?,?,?,'user','active',UTC_TIMESTAMP(),?)");
    $insert->execute(['V2 Test ' . $tag, $marker . $tag, $email, password_hash('Test-pass-12345', PASSWORD_DEFAULT), (int)($extra['echo_plus'] ?? 0)]);
    $id = (int)$pdo->lastInsertId();
    $createdUsers[] = $id;
    return $id;
}

function event(PDO $pdo, string $provider, array $data, bool $signatureValid = true): array
{
    global $createdEventIds;
    $eventId = $data['event_id'];
    $stored = subs_store_event($pdo, $provider, $eventId, $data['event_type'], json_encode($data), $signatureValid, $data);
    $createdEventIds[] = $eventId;
    if ($stored['duplicate']) return ['duplicate' => true, 'id' => $stored['id']];
    if (empty($signatureValid)) {
        $pdo->prepare("UPDATE payment_events SET status='rejected' WHERE id=?")->execute([$stored['id']]);
        return ['ok' => false, 'error' => 'signature', 'id' => $stored['id']];
    }
    $result = subs_process_stored_event($pdo, $stored['id']);
    return array_merge(['id' => $stored['id']], $result);
}

try {
    // ------------------------------------------------------------ accounts and legacy migration
    $admin = make_user($pdo, $marker, 'admin');
    $alice = make_user($pdo, $marker, 'alice');
    $bob = make_user($pdo, $marker, 'bob');
    $legacy = make_user($pdo, $marker, 'legacy', ['echo_plus' => 1]);

    check('new account starts on Free', subs_user_plan_key($pdo, $alice) === 'free');
    check('free narration allowance is 15,000', subs_usage_snapshot($pdo, $alice, 'tts')['limit'] === 15000);
    check('free AI allowance is 0', subs_usage_snapshot($pdo, $alice, 'ai')['limit'] === 0);
    check('no membership manage permission for normal account', !user_has_permission($alice, 'memberships.manage'));

    subs_migrate_legacy_memberships($pdo);
    $legRow = $pdo->prepare("SELECT plan_key,source,status FROM memberships WHERE user_id=? AND source='legacy'");
    $legRow->execute([$legacy]);
    $legacyMembership = $legRow->fetch();
    check('existing Echo Plus access preserved by migration', $legacyMembership && $legacyMembership['plan_key'] === 'plus' && $legacyMembership['status'] === 'active');
    check('legacy account keeps Plus entitlement', subs_user_plan_key($pdo, $legacy) === 'plus');

    // ------------------------------------------------------------ admin grants
    $grant = subs_grant_admin($pdo, $admin, $alice, 'plus', 30, 'Smoke test grant for unit checks');
    check('admin grant succeeds', !empty($grant['ok']), $grant['error'] ?? '');
    check('granted account is Plus', subs_user_plan_key($pdo, $alice) === 'plus');
    check('grant is time limited', strtotime((string)$pdo->query("SELECT grant_expires_at FROM memberships WHERE id=" . (int)$grant['membership_id'])->fetchColumn() . ' UTC') > time());
    $audit = $pdo->prepare("SELECT COUNT(*) FROM admin_audit WHERE admin_id=? AND action='membership_grant' AND target_user_id=?");
    $audit->execute([$admin, $alice]);
    check('grant written to admin audit log', (int)$audit->fetchColumn() === 1);

    $badGrant = subs_grant_admin($pdo, $admin, $alice, 'plus', 0, 'short');
    check('grant rejects zero days', empty($badGrant['ok']));
    $badReason = subs_grant_admin($pdo, $admin, $alice, 'plus', 5, 'x');
    check('grant rejects a short reason', empty($badReason['ok']));

    // ------------------------------------------------------------ allowances and reservations
    $res1 = subs_usage_reserve($pdo, $alice, 'tts', 60000, 0.1, 'test-1');
    check('first reservation fits the Plus allowance', !empty($res1['ok']), $res1['reason'] ?? '');
    $res2 = subs_usage_reserve($pdo, $alice, 'tts', 50000, 0.1, 'test-2');
    check('second simultaneous reservation over limit is refused', empty($res2['ok']) && ($res2['reason'] ?? '') === 'allowance');
    check('reserved units are visible', subs_usage_snapshot($pdo, $alice, 'tts')['reserved'] === 60000);
    subs_usage_release($pdo, (int)$res1['reservation_id']);
    check('released reservation restores the allowance', subs_usage_snapshot($pdo, $alice, 'tts')['remaining'] === 100000);
    $res3 = subs_usage_reserve($pdo, $alice, 'tts', 60000, 0.12, 'test-3');
    check('reserve again after release', !empty($res3['ok']));
    subs_usage_commit($pdo, (int)$res3['reservation_id'], 60000, 0.25);
    $snap = subs_usage_snapshot($pdo, $alice, 'tts');
    check('commit counts real usage and cost', $snap['used'] === 60000 && $snap['remaining'] === 40000 && abs($snap['cost_usd'] - 0.25) < 0.0001);
    check('committed reservation cannot be settled again', subs_usage_commit($pdo, (int)$res3['reservation_id'], 1000, 0.01) === false);
    $res4 = subs_usage_reserve($pdo, $alice, 'tts', 40001, 0.05, 'test-4');
    check('reservation over remaining allowance is refused', empty($res4['ok']));

    // Account isolation
    $bobRes = subs_usage_reserve($pdo, $bob, 'tts', 15000, 0.01, 'bob-1');
    check('other account uses its own allowance', !empty($bobRes['ok']) && subs_usage_snapshot($pdo, $alice, 'tts')['used'] === 60000);
    check('bob has no AI allowance on Free', subs_usage_reserve($pdo, $bob, 'ai', 10, 0.001, 'bob-ai')['reason'] === 'allowance');

    // Budget ceiling
    $pdo->prepare("UPDATE ai_settings SET setting_value='0.000001' WHERE setting_key='monthly_budget_usd'")->execute();
    $budgetTry = subs_usage_reserve($pdo, $bob, 'tts', 100, 0.5, 'budget-1');
    check('shared application spending ceiling blocks new reservations', empty($budgetTry['ok']) && ($budgetTry['reason'] ?? '') === 'budget');
    $pdo->prepare("UPDATE ai_settings SET setting_value=? WHERE setting_key='monthly_budget_usd'")->execute([$budgetBefore]);

    // Pro Plus allowance
    $grantPro = subs_grant_admin($pdo, $admin, $bob, 'pro_plus', 30, 'Smoke test Pro Plus grant');
    check('Pro Plus grant works', !empty($grantPro['ok']) && subs_user_plan_key($pdo, $bob) === 'pro_plus');
    check('Pro Plus allowance is 250,000 narration and 120,000 AI', subs_usage_snapshot($pdo, $bob, 'tts')['limit'] === 250000 && subs_usage_snapshot($pdo, $bob, 'ai')['limit'] === 120000);
    $aiRes = subs_usage_reserve($pdo, $bob, 'ai', 1500, 0.001, 'chat');
    check('Ask Echo allowance reserves tokens', !empty($aiRes['ok']));
    subs_usage_commit($pdo, (int)$aiRes['reservation_id'], 1200, 0.0009);
    check('AI usage counts tokens separately from narration', subs_usage_snapshot($pdo, $bob, 'ai')['used'] === 1200 && subs_usage_snapshot($pdo, $bob, 'ai')['remaining'] === 118800 && subs_usage_snapshot($pdo, $bob, 'tts')['used'] === 0 && subs_usage_snapshot($pdo, $bob, 'tts')['reserved'] === 15000);

    // Expired admin grant stops access
    $pdo->prepare("UPDATE memberships SET grant_expires_at=UTC_TIMESTAMP() - INTERVAL 1 DAY WHERE id=?")->execute([(int)$grant['membership_id']]);
    check('expired admin grant removes Plus', subs_user_plan_key($pdo, $alice) === 'free');
    $pdo->prepare("UPDATE memberships SET grant_expires_at=UTC_TIMESTAMP() + INTERVAL 1 DAY WHERE id=?")->execute([(int)$grant['membership_id']]);

    // ------------------------------------------------------------ payment events (mock)
    $pdo->prepare("INSERT INTO payment_products (provider,product_id,plan_key,billing_period,price_cents,currency,active) VALUES ('mock','mock_plus','plus','monthly',599,'USD',1),('mock','mock_pro','pro_plus','monthly',899,'USD',1),('web','web_pro','pro_plus','monthly',899,'USD',1)")
        ->execute();

    // Free user gets a provider subscription
    $carol = make_user($pdo, $marker, 'carol');
    $base = [
        'provider' => 'mock', 'user_id' => $carol, 'product_id' => 'mock_plus', 'amount_cents' => 599, 'currency' => 'USD',
        'subscription_ref' => 'sub_' . $marker . '_1', 'transaction_id' => 'txn_' . $marker . '_1',
        'event_time' => gmdate('Y-m-d H:i:s', time() - 600),
        'period_start' => gmdate('Y-m-d H:i:s', time() - 600), 'period_end' => gmdate('Y-m-d H:i:s', time() + 29 * 86400),
    ];
    $e1 = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-1', 'event_type' => 'activated']));
    check('payment event activates membership', !empty($e1['ok']) && subs_user_plan_key($pdo, $carol) === 'plus', $e1['error'] ?? '');
    $memCount = $pdo->prepare('SELECT COUNT(*) FROM memberships WHERE user_id=?');
    $memCount->execute([$carol]);
    check('one membership row after activation', (int)$memCount->fetchColumn() === 1);
    $txnCount = $pdo->prepare('SELECT COUNT(*) FROM payment_transactions WHERE provider=? AND provider_transaction_id=?');
    $txnCount->execute(['mock', 'txn_' . $marker . '_1']);
    check('one transaction recorded', (int)$txnCount->fetchColumn() === 1);

    // Duplicate delivery
    $dup = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-1', 'event_type' => 'activated']));
    check('duplicate event is ignored', !empty($dup['duplicate']));
    $memCount->execute([$carol]);
    check('duplicate event does not create another membership', (int)$memCount->fetchColumn() === 1);

    // Renewal extends the period
    $e2 = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-2', 'event_type' => 'renewed', 'event_time' => gmdate('Y-m-d H:i:s'), 'period_end' => gmdate('Y-m-d H:i:s', time() + 59 * 86400)]));
    $periodEnd = $pdo->prepare('SELECT current_period_end FROM memberships WHERE user_id=?');
    $periodEnd->execute([$carol]);
    check('renewal extends the paid-through date', !empty($e2['ok']) && strtotime((string)$periodEnd->fetchColumn() . ' UTC') > time() + 58 * 86400);

    // Out-of-order older activation must not shorten access
    $e3 = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-3', 'event_type' => 'activated', 'event_time' => gmdate('Y-m-d H:i:s', time() - 3600), 'period_end' => gmdate('Y-m-d H:i:s', time() + 5 * 86400)]));
    $periodEnd->execute([$carol]);
    check('older out-of-order event is ignored', !empty($e3['ok']) && ($e3['action'] ?? '') === 'ignored_stale' && strtotime((string)$periodEnd->fetchColumn() . ' UTC') > time() + 58 * 86400);

    // Cancellation keeps access until the paid-through date
    $e4 = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-4', 'event_type' => 'canceled', 'event_time' => gmdate('Y-m-d H:i:s'), 'period_end' => gmdate('Y-m-d H:i:s', time() + 59 * 86400), 'cancel_at_period_end' => true]));
    check('cancelled subscription stays active until paid-through date', !empty($e4['ok']) && subs_user_plan_key($pdo, $carol) === 'plus');
    $statusRow = $pdo->prepare('SELECT status,cancel_at_period_end FROM memberships WHERE user_id=?');
    $statusRow->execute([$carol]);
    $sr = $statusRow->fetch();
    check('cancel flag recorded', $sr && $sr['status'] === 'canceled' && (int)$sr['cancel_at_period_end'] === 1);

    // Refund removes access
    $e5 = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-evt-5', 'event_type' => 'refund', 'event_time' => gmdate('Y-m-d H:i:s'), 'refund_id' => 'ref_' . $marker, 'amount_cents' => 9900]));
    $statusRow->execute([$carol]);
    $sr = $statusRow->fetch();
    $refCount = $pdo->prepare('SELECT COUNT(*) FROM payment_refunds WHERE provider_refund_id=?');
    $refCount->execute(['ref_' . $marker]);
    check('refund removes access and is recorded', !empty($e5['ok']) && $sr['status'] === 'refunded' && subs_user_plan_key($pdo, $carol) === 'free' && (int)$refCount->fetchColumn() === 1);

    // Failed payment then grace and expired
    $dave = make_user($pdo, $marker, 'dave');
    $daveBase = array_merge($base, ['user_id' => $dave, 'subscription_ref' => 'sub_' . $marker . '_dave', 'transaction_id' => 'txn_' . $marker . '_dave']);
    event($pdo, 'mock', array_merge($daveBase, ['event_id' => $marker . '-dave-1', 'event_type' => 'activated']));
    $eFail = event($pdo, 'mock', array_merge($daveBase, ['event_id' => $marker . '-dave-2', 'event_type' => 'payment_failed', 'event_time' => gmdate('Y-m-d H:i:s'), 'grace_until' => gmdate('Y-m-d H:i:s', time() + 2 * 86400)]));
    check('failed payment enters grace period with access kept', !empty($eFail['ok']) && subs_user_plan_key($pdo, $dave) === 'plus');
    $eExp = event($pdo, 'mock', array_merge($daveBase, ['event_id' => $marker . '-dave-3', 'event_type' => 'expired', 'event_time' => gmdate('Y-m-d H:i:s', time() + 10), 'period_end' => gmdate('Y-m-d H:i:s', time() - 60)]));
    check('expired subscription removes access', !empty($eExp['ok']) && subs_user_plan_key($pdo, $dave) === 'free');

    // Unknown account and unknown product fail safely
    $eUnknown = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-unknown-user', 'event_type' => 'activated', 'user_id' => 999999999]));
    check('event for unknown account fails and grants nothing', empty($eUnknown['ok']));
    $eProd = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-unknown-prod', 'event_type' => 'activated', 'user_id' => $dave, 'product_id' => 'not-a-product']));
    check('event for unknown product fails', empty($eProd['ok']));
    $eSig = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-bad-sig', 'event_type' => 'activated', 'user_id' => $dave]), false);
    check('event without valid signature is refused', empty($eSig['ok']) && subs_user_plan_key($pdo, $dave) === 'free');

    // Web amount mismatch
    $eAmount = event($pdo, 'web', [
        'event_id' => $marker . '-web-amount', 'event_type' => 'activated', 'event_time' => gmdate('Y-m-d H:i:s'),
        'user_id' => $dave, 'product_id' => 'web_pro', 'amount_cents' => 100, 'currency' => 'USD',
        'subscription_ref' => 'sub_' . $marker . '_webamount', 'transaction_id' => 'txn_' . $marker . '_webamount',
        'period_end' => gmdate('Y-m-d H:i:s', time() + 30 * 86400),
    ]);
    check('web payment with wrong amount is refused', empty($eAmount['ok']));

    // Two platforms: duplicate subscriptions each keep their own status
    $eve = make_user($pdo, $marker, 'eve');
    $eveMock = array_merge($base, ['user_id' => $eve, 'subscription_ref' => 'sub_' . $marker . '_eve_mock', 'transaction_id' => 'txn_' . $marker . '_eve_mock']);
    $m1 = event($pdo, 'mock', array_merge($eveMock, ['event_id' => $marker . '-eve-mock', 'event_type' => 'activated']));
    $eveWeb = [
        'provider' => 'web', 'event_id' => $marker . '-eve-web', 'event_type' => 'activated', 'event_time' => gmdate('Y-m-d H:i:s'),
        'user_id' => $eve, 'product_id' => 'web_pro', 'amount_cents' => 899, 'currency' => 'USD',
        'subscription_ref' => 'sub_' . $marker . '_eve_web', 'transaction_id' => 'txn_' . $marker . '_eve_web',
        'period_start' => gmdate('Y-m-d H:i:s'), 'period_end' => gmdate('Y-m-d H:i:s', time() + 30 * 86400),
    ];
    $m2 = event($pdo, 'web', $eveWeb);
    check('second subscription on another platform is recorded', !empty($m1['ok']) && !empty($m2['ok']) && subs_user_plan_key($pdo, $eve) === 'pro_plus');
    $dupeAlert = $pdo->prepare("SELECT COUNT(*) FROM platform_alerts WHERE alert_key=? AND status='open'");
    $dupeAlert->execute(['duplicate_subscription_' . $eve]);
    check('duplicate subscription raises an admin alert', (int)$dupeAlert->fetchColumn() >= 1);

    // Refund only the web subscription; the mock subscription stays valid
    $eRefundWeb = event($pdo, 'web', array_merge($eveWeb, ['event_id' => $marker . '-eve-web-refund', 'event_type' => 'refund', 'event_time' => gmdate('Y-m-d H:i:s', time() + 5), 'refund_id' => 'ref_' . $marker . '_web', 'amount_cents' => 899]));
    check('refund on one platform keeps the other verified subscription', !empty($eRefundWeb['ok']) && subs_user_plan_key($pdo, $eve) === 'plus');

    // Token reuse: a subscription owned by Eve cannot be applied to Dave
    $eReuse = event($pdo, 'mock', array_merge($eveMock, ['event_id' => $marker . '-reuse', 'event_type' => 'renewed', 'user_id' => $dave, 'event_time' => gmdate('Y-m-d H:i:s', time() + 60)]));
    check('subscription token reuse for another account is refused', empty($eReuse['ok']));

    // App account token binding (Apple style)
    $token = subs_ensure_account_token($pdo, $eve);
    check('account has a stable purchase account token', strlen($token) === 36 && $token === subs_ensure_account_token($pdo, $eve));
    $frank = make_user($pdo, $marker, 'frank');
    $frankToken = subs_ensure_account_token($pdo, $frank);
    $eToken = event($pdo, 'mock', array_merge($base, ['event_id' => $marker . '-token', 'event_type' => 'activated', 'user_id' => 0, 'app_account_token' => $frankToken, 'product_id' => 'mock_plus', 'subscription_ref' => 'sub_' . $marker . '_frank', 'transaction_id' => 'txn_' . $marker . '_frank']));
    check('purchase resolves the account from its account token', !empty($eToken['ok']) && subs_user_plan_key($pdo, $frank) === 'plus');

    // ------------------------------------------------------------ Google Play mapping and restore checks
    $gp = billing_provider('google_play');
    $gina = make_user($pdo, $marker, 'gina');
    $ginaToken = subs_ensure_account_token($pdo, $gina);
    $gpProduct = 'gp_test_' . $marker;
    $pdo->prepare("INSERT INTO payment_products (provider,product_id,plan_key,billing_period,price_cents,currency,active) VALUES ('google_play',?,'plus','monthly',599,'USD',1)")->execute([$gpProduct]);
    $gpPayload = static function (string $state, bool $autoRenew, string $accountToken, string $expiry, string $productId): array {
        return [
            'subscriptionState' => $state,
            'latestOrderId' => 'GPA.1234-5678-9012',
            'externalAccountIdentifiers' => ['obfuscatedExternalAccountId' => $accountToken, 'obfuscatedExternalProfileId' => 'prof-1'],
            'lineItems' => [[
                'productId' => $productId,
                'expiryTime' => $expiry,
                'startTime' => gmdate('c', time() - 3600),
                'autoRenewingPlan' => ['autoRenewEnabled' => $autoRenew],
                'price' => ['currencyCode' => 'USD', 'units' => '5', 'nanos' => 990000000],
            ]],
        ];
    };
    $future = gmdate('c', time() + 20 * 86400);
    $restoreActive = $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_ACTIVE', true, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, $ginaToken);
    check('Google Play active subscription restores as restored', ($restoreActive['event_type'] ?? '') === 'restored');
    check('Google Play active subscription keeps auto-renew on', (int)$restoreActive['cancel_at_period_end'] === 0);
    check('Google Play event carries product, account token and amount', $restoreActive['product_id'] === $gpProduct && $restoreActive['app_account_token'] === $ginaToken && (int)$restoreActive['amount_cents'] === 599 && $restoreActive['currency'] === 'USD');
    $restoreNoRenew = $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_ACTIVE', false, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, $ginaToken);
    check('Google Play subscription with auto-renew off shows cancel flag', (int)$restoreNoRenew['cancel_at_period_end'] === 1);
    $restoreCanceled = $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_CANCELED', false, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, $ginaToken);
    check('Google Play cancelled subscription stays valid until expiry', $restoreCanceled['event_type'] === 'canceled' && (int)$restoreCanceled['cancel_at_period_end'] === 1);
    $restoreGrace = $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_IN_GRACE_PERIOD', true, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, $ginaToken);
    check('Google Play grace period maps to grace', $restoreGrace['event_type'] === 'grace' && !empty($restoreGrace['grace_until']));
    $gpMismatch = false;
    try { $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_ACTIVE', true, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, subs_ensure_account_token($pdo, $bob)); } catch (Throwable $e) { $gpMismatch = true; }
    check('Google Play restore refuses a purchase from another account', $gpMismatch);
    $gpNoAccount = false;
    try { $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_ACTIVE', true, '', $future, $gpProduct), 'gp-token-' . $marker, $ginaToken); } catch (Throwable $e) { $gpNoAccount = true; }
    check('Google Play restore refuses a purchase with no account link', $gpNoAccount);
    $gpExpired = false;
    try { $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_EXPIRED', false, $ginaToken, gmdate('c', time() - 60), $gpProduct), 'gp-token-' . $marker, $ginaToken); } catch (Throwable $e) { $gpExpired = $e->getMessage() === 'This Google Play subscription is not active.'; }
    check('Google Play restore refuses an expired subscription', $gpExpired);
    $gpUnknown = false;
    try { $gp->restoreEvent($gpPayload('SUBSCRIPTION_STATE_SOMETHING_NEW', true, $ginaToken, $future, $gpProduct), 'gp-token-' . $marker, $ginaToken); } catch (Throwable $e) { $gpUnknown = true; }
    check('Google Play restore refuses an unknown state', $gpUnknown);
    $restoreActive['user_id'] = $gina;
    $eRestore = event($pdo, 'google_play', array_merge($restoreActive, ['event_id' => $marker . '-gp-restore']));
    check('Google Play restore event activates the plan', !empty($eRestore['ok']) && subs_user_plan_key($pdo, $gina) === 'plus', $eRestore['error'] ?? '');
    $gpMembership = $pdo->prepare("SELECT status,cancel_at_period_end,provider_subscription_id FROM memberships WHERE user_id=? AND provider='google_play'");
    $gpMembership->execute([$gina]);
    $gm = $gpMembership->fetch();
    check('restored Google Play membership is active and renewing', $gm && $gm['status'] === 'active' && (int)$gm['cancel_at_period_end'] === 0 && $gm['provider_subscription_id'] === 'gp-token-' . $marker);
    $eRestoreDup = event($pdo, 'google_play', array_merge($restoreActive, ['event_id' => $marker . '-gp-restore']));
    check('repeated Google Play restore is idempotent', !empty($eRestoreDup['duplicate']));

    // Reconciliation runs without errors
    $recon = subs_reconcile($pdo, 'test');
    check('reconciliation completes and records a run', !empty($recon['ok']));

    // Signature verification for mock provider (HMAC)
    $payments = ['mode' => 'test', 'mock' => ['enabled' => true, 'secret' => 'unit-secret']];
    $raw = json_encode(['event_id' => 'x1', 'event_type' => 'activated', 'user_id' => $alice]);
    $provider = billing_provider('mock');
    $bad = false;
    try { $provider->verifyAndNormalize(['X-Echo-Signature' => 'sha256=bad'], $raw, $payments); } catch (Throwable $e) { $bad = true; }
    check('mock provider rejects a bad signature', $bad);
    $events = $provider->verifyAndNormalize(['X-Echo-Signature' => 'sha256=' . hash_hmac('sha256', $raw, 'unit-secret')], $raw, $payments);
    check('mock provider accepts a good signature', count($events) === 1 && $events[0]['event_id'] === 'x1');
} catch (Throwable $error) {
    check('test suite ran without an unexpected exception', false, $error->getMessage() . ' @ ' . $error->getFile() . ':' . $error->getLine());
} finally {
    // ------------------------------------------------------------ cleanup
    try {
        $pdo->prepare("UPDATE ai_settings SET setting_value=? WHERE setting_key='monthly_budget_usd'")->execute([$budgetBefore]);
        if ($createdUsers) {
            $in = implode(',', array_map('intval', $createdUsers));
            $pdo->exec("DELETE FROM admin_audit WHERE admin_id IN ($in) OR target_user_id IN ($in)");
            $pdo->exec("DELETE FROM platform_alerts WHERE " . implode(' OR ', array_map(static fn($id) => "message LIKE '%#$id%' OR alert_key LIKE '%_$id'", $createdUsers)) . " OR alert_key LIKE 'reconciliation_%'");
            $pdo->exec("DELETE FROM payment_refunds WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM payment_transactions WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM subscription_events WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM usage_reservations WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM subscription_usage WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM memberships WHERE user_id IN ($in)");
            $pdo->exec("DELETE FROM payment_events WHERE " . implode(' OR ', array_map(static fn($id) => "user_id=$id", $createdUsers)) . " OR event_id LIKE '{$marker}%'");
            $pdo->exec("DELETE FROM users WHERE id IN ($in)");
        }
        $pdo->exec("DELETE FROM payment_events WHERE event_id LIKE '{$marker}%' OR event_id LIKE 'rejected:%' AND payload_json='{}'");
        $pdo->exec("DELETE FROM payment_products WHERE provider='mock'");
        $pdo->exec("DELETE FROM payment_products WHERE provider='web' AND product_id='web_pro'");
        $pdo->exec("DELETE FROM payment_products WHERE provider='google_play' AND product_id LIKE 'gp_test_%'");
        $pdo->exec("DELETE FROM reconciliation_runs WHERE ran_by='test'");
    } catch (Throwable $cleanupError) {
        echo 'CLEANUP WARNING: ' . $cleanupError->getMessage() . "\n";
    }
}

echo "\nRESULT: $pass passed, $fail failed\n";
if ($fail) { foreach ($failures as $f) echo " - $f\n"; }
exit($fail ? 1 : 0);
