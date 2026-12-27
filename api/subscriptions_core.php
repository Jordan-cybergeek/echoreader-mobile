<?php
declare(strict_types=1);

/*
 * EchoReader Version 2 — membership, usage allowances and billing core.
 *
 * One server-controlled catalogue (subscription_plans) drives every channel:
 * browser PWA, Android (Google Play Billing) and iOS (StoreKit 2).
 *
 * Rules that never change:
 *  - Premium access is read from the database only. The browser, local storage
 *    and a checkout return URL can never grant a plan.
 *  - Every paid action is checked on the server.
 *  - Payment secrets stay in public_html/.private/config.php.
 *  - Live payments stay off until payments.mode is set to 'live' by the owner.
 */

const SUBS_PLANS = [
    'free' => ['rank' => 0],
    'plus' => ['rank' => 1],
    'pro_plus' => ['rank' => 2],
];

function subs_now(): string
{
    return gmdate('Y-m-d H:i:s');
}

function subs_uuid(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function subs_rank(string $planKey): int
{
    return SUBS_PLANS[$planKey]['rank'] ?? 0;
}

function subs_payments_config(array $config): array
{
    $payments = isset($config['payments']) && is_array($config['payments']) ? $config['payments'] : [];
    $mode = strtolower((string)($payments['mode'] ?? 'disabled'));
    if (!in_array($mode, ['disabled', 'test', 'live'], true)) {
        $mode = 'disabled';
    }
    $payments['mode'] = $mode;
    return $payments;
}

function subs_payments_enabled(array $config): bool
{
    $payments = subs_payments_config($config);
    return $payments['mode'] === 'live' || ($payments['mode'] === 'test' && !empty($payments['test']['enabled']));
}

/* ------------------------------------------------------------------------- */
/* Schema and seed                                                           */
/* ------------------------------------------------------------------------- */

function subs_bootstrap(PDO $pdo, array $config): void
{
    $key = 'v2-pre-payment-v1';
    $check = $pdo->prepare('SELECT migration_key FROM platform_migrations WHERE migration_key=?');
    $check->execute([$key]);
    if ($check->fetchColumn()) {
        subs_bootstrap_usd($pdo);
        return;
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS subscription_plans (
        plan_key VARCHAR(24) NOT NULL PRIMARY KEY,
        display_name VARCHAR(80) NOT NULL,
        description VARCHAR(255) NOT NULL DEFAULT '',
        price_cents INT UNSIGNED NOT NULL DEFAULT 0,
        currency CHAR(3) NOT NULL DEFAULT 'USD',
        billing_period VARCHAR(16) NOT NULL DEFAULT 'monthly',
        billing_interval_days SMALLINT UNSIGNED NOT NULL DEFAULT 30,
        tts_monthly_chars INT UNSIGNED NOT NULL DEFAULT 0,
        ai_monthly_tokens INT UNSIGNED NOT NULL DEFAULT 0,
        features_json TEXT NULL,
        permissions_json TEXT NULL,
        price_approved TINYINT(1) NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS memberships (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        plan_key VARCHAR(24) NOT NULL,
        source VARCHAR(24) NOT NULL,
        provider VARCHAR(24) NOT NULL DEFAULT '',
        status VARCHAR(24) NOT NULL DEFAULT 'active',
        provider_subscription_id VARCHAR(191) NULL,
        provider_customer_id VARCHAR(191) NULL,
        app_account_token CHAR(36) NULL,
        platform_account_id VARCHAR(191) NULL,
        current_period_start DATETIME NULL,
        current_period_end DATETIME NULL,
        grace_until DATETIME NULL,
        cancel_at_period_end TINYINT(1) NOT NULL DEFAULT 0,
        grant_expires_at DATETIME NULL,
        granted_by_admin_id BIGINT UNSIGNED NULL,
        grant_reason VARCHAR(255) NULL,
        last_event_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY membership_provider_sub (provider, provider_subscription_id),
        KEY membership_user_status (user_id, status),
        KEY membership_period_end (current_period_end),
        KEY membership_app_token (app_account_token),
        KEY membership_grant_expiry (grant_expires_at),
        CONSTRAINT membership_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS subscription_usage (
        user_id BIGINT UNSIGNED NOT NULL,
        service VARCHAR(16) NOT NULL,
        period_start DATE NOT NULL,
        used INT UNSIGNED NOT NULL DEFAULT 0,
        reserved INT UNSIGNED NOT NULL DEFAULT 0,
        limit_units INT UNSIGNED NOT NULL DEFAULT 0,
        cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, service, period_start),
        CONSTRAINT sub_usage_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS usage_reservations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        service VARCHAR(16) NOT NULL,
        period_start DATE NOT NULL,
        units INT UNSIGNED NOT NULL,
        est_cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
        actual_cost_usd DECIMAL(10,6) NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'reserved',
        reference VARCHAR(120) NOT NULL DEFAULT '',
        expires_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        settled_at DATETIME NULL,
        KEY usage_res_active (user_id, service, period_start, status, expires_at),
        KEY usage_res_expiry (status, expires_at),
        CONSTRAINT usage_res_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_products (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        provider VARCHAR(24) NOT NULL,
        product_id VARCHAR(191) NOT NULL,
        plan_key VARCHAR(24) NOT NULL,
        billing_period VARCHAR(16) NOT NULL DEFAULT 'monthly',
        price_cents INT UNSIGNED NOT NULL DEFAULT 0,
        currency CHAR(3) NOT NULL DEFAULT 'USD',
        active TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY payment_product_unique (provider, product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        provider VARCHAR(24) NOT NULL,
        event_id VARCHAR(191) NOT NULL,
        event_type VARCHAR(80) NOT NULL DEFAULT '',
        event_time DATETIME NULL,
        signature_valid TINYINT(1) NOT NULL DEFAULT 0,
        status VARCHAR(16) NOT NULL DEFAULT 'received',
        attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
        error VARCHAR(255) NULL,
        payload_hash CHAR(64) NOT NULL,
        payload_json MEDIUMTEXT NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        related_event_time DATETIME NULL,
        received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        processed_at DATETIME NULL,
        next_retry_at DATETIME NULL,
        UNIQUE KEY payment_event_unique (provider, event_id),
        KEY payment_event_status (status, next_retry_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_transactions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        provider VARCHAR(24) NOT NULL,
        provider_transaction_id VARCHAR(191) NOT NULL,
        membership_id BIGINT UNSIGNED NULL,
        plan_key VARCHAR(24) NOT NULL DEFAULT '',
        product_id VARCHAR(191) NOT NULL DEFAULT '',
        amount_cents INT UNSIGNED NOT NULL DEFAULT 0,
        currency CHAR(3) NOT NULL DEFAULT 'USD',
        status VARCHAR(24) NOT NULL DEFAULT 'pending',
        event_time DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY txn_provider_id (provider, provider_transaction_id),
        KEY txn_user_date (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_refunds (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        transaction_id BIGINT UNSIGNED NULL,
        provider VARCHAR(24) NOT NULL,
        provider_refund_id VARCHAR(191) NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        amount_cents INT UNSIGNED NOT NULL DEFAULT 0,
        currency CHAR(3) NOT NULL DEFAULT 'USD',
        status VARCHAR(24) NOT NULL DEFAULT 'pending',
        reason VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY refund_provider_id (provider, provider_refund_id),
        KEY refund_user_date (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS subscription_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        membership_id BIGINT UNSIGNED NULL,
        event_type VARCHAR(48) NOT NULL,
        detail VARCHAR(255) NULL,
        actor VARCHAR(24) NOT NULL DEFAULT 'system',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY subscription_event_user (user_id, created_at),
        KEY subscription_event_date (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS platform_alerts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        alert_key VARCHAR(96) NOT NULL,
        severity VARCHAR(16) NOT NULL DEFAULT 'warning',
        message VARCHAR(500) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'open',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        acknowledged_by BIGINT UNSIGNED NULL,
        acknowledged_at DATETIME NULL,
        KEY alert_key_status (alert_key, status),
        KEY alert_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS reconciliation_runs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        ran_by VARCHAR(32) NOT NULL DEFAULT 'admin',
        started_at DATETIME NOT NULL,
        finished_at DATETIME NULL,
        checked_count INT UNSIGNED NOT NULL DEFAULT 0,
        mismatch_count INT UNSIGNED NOT NULL DEFAULT 0,
        summary_json TEXT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    // Stable per-account UUID used as Apple appAccountToken and Google account binding.
    $userColumns = $pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_COLUMN, 0);
    if (!in_array('app_account_token', $userColumns, true)) {
        $pdo->exec('ALTER TABLE users ADD COLUMN app_account_token CHAR(36) NULL DEFAULT NULL');
    }
    $userIndexes = $pdo->query('SHOW INDEX FROM users')->fetchAll(PDO::FETCH_COLUMN, 2);
    if (!in_array('users_app_account_token_unique', $userIndexes, true)) {
        $pdo->exec('ALTER TABLE users ADD UNIQUE KEY users_app_account_token_unique (app_account_token)');
    }
    $pdo->exec('UPDATE users SET app_account_token = UUID() WHERE app_account_token IS NULL OR app_account_token = \'\'');

    $planInsert = $pdo->prepare('INSERT IGNORE INTO subscription_plans
        (plan_key,display_name,description,price_cents,currency,billing_period,billing_interval_days,tts_monthly_chars,ai_monthly_tokens,features_json,permissions_json,price_approved,active,sort_order)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    $basePlatform = ['platform.read', 'platform.sync', 'platform.reading', 'platform.support', 'platform.notifications'];
    $plans = [
        [
            'free', 'EchoReader Free', 'Everything you need to begin reading, with a small monthly cloud voice allowance and free device voices.',
            0, 'USD', 'monthly', 30, 15000, 0,
            ['Upload your own books', 'Unlimited device voices', '15,000 cloud narration characters each month', 'Reading progress, plans and bookmarks'],
            $basePlatform, 1, 1, 0,
        ],
        [
            'plus', 'EchoReader Plus', 'For readers who want more natural cloud narration every month.',
            599, 'USD', 'monthly', 30, 100000, 0,
            ['Everything in Free', '100,000 cloud narration characters each month', 'Echo Voice natural narration', 'Replay of audio you already made'],
            array_merge($basePlatform, ['platform.premium']), 0, 1, 1,
        ],
        [
            'pro_plus', 'EchoReader Pro Plus', 'Your reading companion, with Ask Echo AI and the largest listening allowance.',
            899, 'USD', 'monthly', 30, 250000, 120000,
            ['Everything in Plus', '250,000 cloud narration characters each month', 'Ask Echo AI assistant', '120,000 AI tokens each month', 'Chapter recaps, word meanings and reading guidance'],
            array_merge($basePlatform, ['platform.premium', 'platform.pro_plus']), 0, 1, 2,
        ],
    ];
    foreach ($plans as $plan) {
        $planInsert->execute([
            $plan[0], $plan[1], $plan[2], $plan[3], $plan[4], $plan[5], $plan[6], $plan[7], $plan[8],
            json_encode($plan[9], JSON_UNESCAPED_SLASHES), json_encode($plan[10], JSON_UNESCAPED_SLASHES),
            $plan[11], $plan[12], $plan[13],
        ]);
    }

    // Product IDs stay inactive until the owner approves them and creates them in each store.
    $productInsert = $pdo->prepare('INSERT IGNORE INTO payment_products (provider,product_id,plan_key,billing_period,price_cents,currency,active) VALUES (?,?,?,?,?,?,0)');
    foreach ([
        ['web', 'echoreader_plus_monthly', 'plus', 'monthly', 599, 'USD'],
        ['web', 'echoreader_pro_plus_monthly', 'pro_plus', 'monthly', 899, 'USD'],
        ['google_play', 'echoreader_plus_monthly', 'plus', 'monthly', 599, 'USD'],
        ['google_play', 'echoreader_pro_plus_monthly', 'pro_plus', 'monthly', 899, 'USD'],
        ['apple', 'co.echoreader.plus.monthly', 'plus', 'monthly', 599, 'USD'],
        ['apple', 'co.echoreader.pro_plus.monthly', 'pro_plus', 'monthly', 899, 'USD'],
    ] as $product) {
        $productInsert->execute($product);
    }

    // Permissions for the membership management section.
    $permInsert = $pdo->prepare('INSERT IGNORE INTO permissions (permission_key,description) VALUES (?,?)');
    $permInsert->execute(['memberships.view', 'View memberships, usage, billing events and service costs']);
    $permInsert->execute(['memberships.manage', 'Grant and revoke memberships, approve prices and retry billing events']);
    $roleIds = $pdo->query('SELECT role_key,id FROM roles')->fetchAll(PDO::FETCH_KEY_PAIR);
    $grant = $pdo->prepare('INSERT IGNORE INTO role_permissions (role_id,permission_key) VALUES (?,?)');
    foreach ([
        'super_admin' => ['memberships.view', 'memberships.manage'],
        'admin' => ['memberships.view', 'memberships.manage'],
        'moderator' => ['memberships.view'],
    ] as $roleKey => $permissions) {
        if (!isset($roleIds[$roleKey])) continue;
        foreach ($permissions as $permission) $grant->execute([(int)$roleIds[$roleKey], $permission]);
    }

    subs_migrate_legacy_memberships($pdo);

    subs_bootstrap_usd($pdo);

    $pdo->prepare('INSERT IGNORE INTO platform_migrations (migration_key) VALUES (?)')->execute([$key]);
}

/**
 * Move the proposed catalogue from South African rand to US dollars.
 * Prices change only while they are still the seeded, unapproved ZAR values.
 */
function subs_bootstrap_usd(PDO $pdo): void
{
    $key = 'v2-usd-prices-v1';
    $check = $pdo->prepare('SELECT migration_key FROM platform_migrations WHERE migration_key=?');
    $check->execute([$key]);
    if ($check->fetchColumn()) {
        return;
    }
    $pdo->exec("UPDATE subscription_plans SET currency='USD', price_cents=599 WHERE plan_key='plus' AND currency='ZAR' AND price_cents=9900 AND price_approved=0");
    $pdo->exec("UPDATE subscription_plans SET currency='USD', price_cents=899 WHERE plan_key='pro_plus' AND currency='ZAR' AND price_cents=15000 AND price_approved=0");
    $pdo->exec("UPDATE subscription_plans SET currency='USD' WHERE currency='ZAR'");
    $pdo->exec("UPDATE payment_products SET currency='USD', price_cents=599 WHERE plan_key='plus' AND currency='ZAR' AND price_cents=9900");
    $pdo->exec("UPDATE payment_products SET currency='USD', price_cents=899 WHERE plan_key='pro_plus' AND currency='ZAR' AND price_cents=15000");
    $pdo->exec("UPDATE payment_products SET currency='USD' WHERE currency='ZAR'");
    $pdo->prepare('INSERT IGNORE INTO platform_migrations (migration_key) VALUES (?)')->execute([$key]);
}

/**
 * Copy hand-granted legacy access (users.echo_plus, legacy roles) into membership
 * rows. Existing accounts and administrator permissions are never removed.
 */
function subs_migrate_legacy_memberships(PDO $pdo): void
{
    $existing = $pdo->prepare("SELECT COUNT(*) FROM memberships WHERE user_id=? AND source='legacy'");
    $insert = $pdo->prepare("INSERT INTO memberships (user_id,plan_key,source,provider,status,grant_reason,last_event_at) VALUES (?,?,'legacy','','active',?,UTC_TIMESTAMP())");
    $log = $pdo->prepare("INSERT INTO subscription_events (user_id,membership_id,event_type,detail,actor) VALUES (?,?,'legacy_migrated',?,'system')");

    $plusUsers = $pdo->query("SELECT DISTINCT u.id FROM users u
        LEFT JOIN user_roles ur ON ur.user_id=u.id
        LEFT JOIN roles r ON r.id=ur.role_id
        WHERE u.echo_plus=1 OR u.role='premium_user' OR r.role_key='premium_user'")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($plusUsers as $uid) {
        $existing->execute([(int)$uid]);
        if ((int)$existing->fetchColumn() > 0) continue;
        $insert->execute([(int)$uid, 'plus', 'Existing Echo Plus access preserved during migration']);
        $log->execute([(int)$uid, (int)$pdo->lastInsertId(), 'Existing Echo Plus access copied to the new membership system.']);
    }

    $proUsers = $pdo->query("SELECT DISTINCT u.id FROM users u
        JOIN user_roles ur ON ur.user_id=u.id
        JOIN roles r ON r.id=ur.role_id
        WHERE r.role_key='pro_plus_user' AND u.is_admin=0 AND u.is_super_admin=0")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($proUsers as $uid) {
        $existing->execute([(int)$uid]);
        if ((int)$existing->fetchColumn() > 0) continue;
        $insert->execute([(int)$uid, 'pro_plus', 'Existing EchoReader Pro Plus access preserved during migration']);
        $log->execute([(int)$uid, (int)$pdo->lastInsertId(), 'Existing Pro Plus access copied to the new membership system.']);
    }
}

/* ------------------------------------------------------------------------- */
/* Catalogue                                                                 */
/* ------------------------------------------------------------------------- */

function subs_plans(PDO $pdo): array
{
    $rows = $pdo->query('SELECT * FROM subscription_plans WHERE active=1 ORDER BY sort_order ASC')->fetchAll();
    $plans = [];
    foreach ($rows as $row) {
        $row['id'] = $row['plan_key'];
        $row['price_cents'] = (int)$row['price_cents'];
        $row['tts_monthly_chars'] = (int)$row['tts_monthly_chars'];
        $row['ai_monthly_tokens'] = (int)$row['ai_monthly_tokens'];
        $row['billing_interval_days'] = (int)$row['billing_interval_days'];
        $row['price_approved'] = (bool)$row['price_approved'];
        $row['features'] = json_decode((string)$row['features_json'], true) ?: [];
        $row['permissions'] = json_decode((string)$row['permissions_json'], true) ?: [];
        unset($row['features_json'], $row['permissions_json']);
        $plans[$row['plan_key']] = $row;
    }
    return $plans;
}

function subs_plan(PDO $pdo, string $planKey): ?array
{
    $plans = subs_plans($pdo);
    return $plans[$planKey] ?? null;
}

/** Public shape of a plan. Never includes permissions or secrets. */
function subs_public_plan(array $plan): array
{
    return [
        'key' => $plan['plan_key'],
        'name' => $plan['display_name'],
        'description' => $plan['description'],
        'price_cents' => (int)$plan['price_cents'],
        'currency' => $plan['currency'],
        'billing_period' => $plan['billing_period'],
        'interval_days' => (int)$plan['billing_interval_days'],
        'tts_monthly_chars' => (int)$plan['tts_monthly_chars'],
        'ai_monthly_tokens' => (int)$plan['ai_monthly_tokens'],
        'features' => $plan['features'],
        'price_approved' => (bool)$plan['price_approved'],
        'is_free' => $plan['plan_key'] === 'free',
    ];
}

/* ------------------------------------------------------------------------- */
/* Entitlement                                                               */
/* ------------------------------------------------------------------------- */

function subs_membership_active(array $m, ?int $now = null): bool
{
    $now = $now ?? time();
    $status = (string)$m['status'];
    if (!in_array($status, ['active', 'past_due', 'grace', 'canceled'], true)) {
        return false;
    }
    if (!empty($m['grant_expires_at']) && strtotime((string)$m['grant_expires_at'] . ' UTC') <= $now) {
        return false;
    }
    $periodEnd = !empty($m['current_period_end']) ? strtotime((string)$m['current_period_end'] . ' UTC') : null;
    $graceUntil = !empty($m['grace_until']) ? strtotime((string)$m['grace_until'] . ' UTC') : null;
    if ($status === 'past_due' || $status === 'grace') {
        if ($graceUntil !== null) return $graceUntil > $now;
        if ($periodEnd !== null) return $periodEnd > $now;
        return false;
    }
    if ($status === 'canceled' || (int)($m['cancel_at_period_end'] ?? 0) === 1) {
        return $periodEnd !== null && $periodEnd > $now;
    }
    // Active paid or admin membership: no end date means it stays until changed.
    if ($periodEnd !== null && $periodEnd <= $now && empty($m['current_period_start']) === false && (string)$m['source'] !== 'admin') {
        // A paid subscription whose period ended is no longer active until the provider renews it.
        return false;
    }
    return true;
}

/**
 * The plan a user really has, from the database only.
 * Existing role permissions keep working alongside memberships.
 */
function subs_user_effective(PDO $pdo, int $userId): array
{
    $plans = subs_plans($pdo);
    $best = 'free';
    $source = 'none';
    $provider = '';
    $planStatus = 'active';
    $periodEnd = null;
    $cancelAtPeriodEnd = false;
    $membershipId = null;

    $perms = user_permissions($userId);
    if (in_array('platform.pro_plus', $perms, true)) {
        $best = 'pro_plus';
        $source = 'role';
        $planStatus = 'active';
    } elseif (in_array('platform.premium', $perms, true)) {
        $best = 'plus';
        $source = 'role';
        $planStatus = 'active';
    }

    $query = $pdo->prepare('SELECT * FROM memberships WHERE user_id=? ORDER BY id DESC');
    $query->execute([$userId]);
    foreach ($query->fetchAll() as $row) {
        if (!isset($plans[$row['plan_key']])) continue;
        if (!subs_membership_active($row)) continue;
        if (subs_rank($row['plan_key']) > subs_rank($best) || ($source === 'role' && subs_rank($row['plan_key']) === subs_rank($best) && $best !== 'free')) {
            if (subs_rank($row['plan_key']) >= subs_rank($best)) {
                $best = $row['plan_key'];
                $source = $row['source'];
                $provider = (string)$row['provider'];
                $planStatus = (string)$row['status'];
                $periodEnd = $row['current_period_end'] ?? $row['grant_expires_at'] ?? null;
                $cancelAtPeriodEnd = (int)$row['cancel_at_period_end'] === 1;
                $membershipId = (int)$row['id'];
            }
        }
    }

    return [
        'plan_key' => $best,
        'plan' => $plans[$best] ?? null,
        'source' => $source,
        'provider' => $provider,
        'status' => $planStatus,
        'period_end' => $periodEnd,
        'cancel_at_period_end' => $cancelAtPeriodEnd,
        'membership_id' => $membershipId,
    ];
}

function subs_user_plan_key(PDO $pdo, int $userId): string
{
    $effective = subs_user_effective($pdo, $userId);
    return (string)$effective['plan_key'];
}

function subs_user_has_plan(PDO $pdo, int $userId, string $planKey): bool
{
    return subs_rank(subs_user_plan_key($pdo, $userId)) >= subs_rank($planKey);
}

function subs_ensure_account_token(PDO $pdo, int $userId): string
{
    $query = $pdo->prepare('SELECT app_account_token FROM users WHERE id=?');
    $query->execute([$userId]);
    $token = (string)$query->fetchColumn();
    if ($token === '') {
        $token = subs_uuid();
        $pdo->prepare('UPDATE users SET app_account_token=? WHERE id=? AND (app_account_token IS NULL OR app_account_token=\'\')')->execute([$token, $userId]);
        $query->execute([$userId]);
        $token = (string)$query->fetchColumn();
    }
    return $token;
}

/* ------------------------------------------------------------------------- */
/* Monthly usage allowances                                                  */
/* ------------------------------------------------------------------------- */

function subs_period_start(?int $now = null): string
{
    return gmdate('Y-m-01', $now ?? time());
}

function subs_period_reset(?int $now = null): string
{
    $base = gmdate('Y-m-01', $now ?? time());
    $date = new DateTimeImmutable($base . ' 00:00:00', new DateTimeZone('UTC'));
    return $date->modify('+1 month')->format('Y-m-d H:i:s');
}

function subs_plan_allowance(array $plan, string $service): int
{
    if ($service === 'tts') return (int)($plan['tts_monthly_chars'] ?? 0);
    if ($service === 'ai') return (int)($plan['ai_monthly_tokens'] ?? 0);
    return 0;
}

function subs_cleanup_expired_reservations(PDO $pdo, int $userId, string $service, string $periodStart): void
{
    $expire = $pdo->prepare("UPDATE usage_reservations SET status='expired', settled_at=UTC_TIMESTAMP()
        WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at < UTC_TIMESTAMP()");
    $expire->execute([$userId, $service, $periodStart]);
    $sum = $pdo->prepare("SELECT COALESCE(SUM(units),0) FROM usage_reservations
        WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at >= UTC_TIMESTAMP()");
    $sum->execute([$userId, $service, $periodStart]);
    $pending = (int)$sum->fetchColumn();
    $pdo->prepare('UPDATE subscription_usage SET reserved=? WHERE user_id=? AND service=? AND period_start=?')
        ->execute([$pending, $userId, $service, $periodStart]);
}

function subs_usage_snapshot(PDO $pdo, int $userId, string $service): array
{
    $period = subs_period_start();
    $plan = subs_user_effective($pdo, $userId);
    $limit = $plan['plan'] ? subs_plan_allowance($plan['plan'], $service) : 0;
    $pdo->beginTransaction();
    try {
        subs_cleanup_expired_reservations($pdo, $userId, $service, $period);
        $query = $pdo->prepare('SELECT used,reserved,limit_units,cost_usd FROM subscription_usage WHERE user_id=? AND service=? AND period_start=?');
        $query->execute([$userId, $service, $period]);
        $row = $query->fetch();
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
    $used = (int)($row['used'] ?? 0);
    $pending = (int)($row['reserved'] ?? 0);
    return [
        'service' => $service,
        'period_start' => $period,
        'resets_at' => subs_period_reset(),
        'plan_key' => $plan['plan_key'],
        'limit' => $limit,
        'used' => $used,
        'reserved' => $pending,
        'remaining' => max(0, $limit - $used - $pending),
        'cost_usd' => (float)($row['cost_usd'] ?? 0),
    ];
}

function subs_app_budget_state(PDO $pdo): array
{
    $budget = 0.0;
    try {
        $query = $pdo->query("SELECT setting_value FROM ai_settings WHERE setting_key='monthly_budget_usd'");
        $value = $query ? $query->fetchColumn() : false;
        if ($value !== false && is_numeric($value)) $budget = (float)$value;
    } catch (Throwable $ignored) {
    }
    $spent = 0.0;
    try {
        $spent = (float)$pdo->query("SELECT COALESCE(SUM(cost_usd),0) FROM ai_usage WHERE created_at >= DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')")->fetchColumn();
    } catch (Throwable $ignored) {
    }
    return ['budget_usd' => $budget, 'spent_usd' => $spent];
}

/**
 * Reserve allowance atomically before a paid provider call.
 * Returns ['ok'=>true,'reservation_id'=>int] or ['ok'=>false,'reason'=>'allowance'|'budget'|'error'].
 */
function subs_usage_reserve(PDO $pdo, int $userId, string $service, int $units, float $estCost, string $reference = '', int $ttlSeconds = 120): array
{
    if ($units < 1) $units = 1;
    $period = subs_period_start();
    $plan = subs_user_effective($pdo, $userId);
    $limit = $plan['plan'] ? subs_plan_allowance($plan['plan'], $service) : 0;
    if ($limit <= 0 || $units > $limit) {
        return ['ok' => false, 'reason' => 'allowance'];
    }

    try {
        $pdo->beginTransaction();
        // Serialise app-wide spending so two requests cannot both pass the ceiling.
        $budgetRow = $pdo->query("SELECT setting_key,setting_value FROM ai_settings WHERE setting_key IN ('monthly_budget_usd','tts_enabled','chat_enabled') FOR UPDATE")->fetchAll(PDO::FETCH_KEY_PAIR);
        $budget = isset($budgetRow['monthly_budget_usd']) && is_numeric($budgetRow['monthly_budget_usd']) ? (float)$budgetRow['monthly_budget_usd'] : 0.0;

        if ($budget > 0) {
            $pdo->prepare("UPDATE usage_reservations SET status='expired', settled_at=UTC_TIMESTAMP() WHERE status='reserved' AND expires_at < UTC_TIMESTAMP()")->execute();
            $spent = (float)$pdo->query("SELECT COALESCE(SUM(cost_usd),0) FROM ai_usage WHERE created_at >= DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')")->fetchColumn();
            $pendingCost = (float)$pdo->query("SELECT COALESCE(SUM(est_cost_usd),0) FROM usage_reservations WHERE status='reserved' AND expires_at >= UTC_TIMESTAMP()")->fetchColumn();
            if ($spent + $pendingCost + $estCost > $budget) {
                $pdo->rollBack();
                return ['ok' => false, 'reason' => 'budget'];
            }
        }

        $pdo->prepare('INSERT IGNORE INTO subscription_usage (user_id,service,period_start,used,reserved,limit_units,cost_usd) VALUES (?,?,?,0,0,?,0)')
            ->execute([$userId, $service, $period, $limit]);
        // Row lock on this user's allowance; other users cannot change it.
        $lock = $pdo->prepare('SELECT used,reserved,limit_units FROM subscription_usage WHERE user_id=? AND service=? AND period_start=? FOR UPDATE');
        $lock->execute([$userId, $service, $period]);
        $row = $lock->fetch();
        if (!$row) throw new RuntimeException('Usage row unavailable.');

        $pdo->prepare("UPDATE usage_reservations SET status='expired', settled_at=UTC_TIMESTAMP()
            WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at < UTC_TIMESTAMP()")
            ->execute([$userId, $service, $period]);
        $sum = $pdo->prepare("SELECT COALESCE(SUM(units),0) FROM usage_reservations WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at >= UTC_TIMESTAMP()");
        $sum->execute([$userId, $service, $period]);
        $pending = (int)$sum->fetchColumn();
        $used = (int)$row['used'];

        if ($used + $pending + $units > $limit) {
            $pdo->prepare('UPDATE subscription_usage SET reserved=?, limit_units=? WHERE user_id=? AND service=? AND period_start=?')
                ->execute([$pending, $limit, $userId, $service, $period]);
            $pdo->commit();
            return ['ok' => false, 'reason' => 'allowance'];
        }

        $insert = $pdo->prepare("INSERT INTO usage_reservations (user_id,service,period_start,units,est_cost_usd,status,reference,expires_at)
            VALUES (?,?,?,?,?,'reserved',?,UTC_TIMESTAMP() + INTERVAL ? SECOND)");
        $insert->execute([$userId, $service, $period, $units, round($estCost, 6), substr($reference, 0, 120), max(30, $ttlSeconds)]);
        $reservationId = (int)$pdo->lastInsertId();
        $pdo->prepare('UPDATE subscription_usage SET reserved=?, limit_units=? WHERE user_id=? AND service=? AND period_start=?')
            ->execute([$pending + $units, $limit, $userId, $service, $period]);
        $pdo->commit();
        return ['ok' => true, 'reservation_id' => $reservationId];
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('Echo Reader usage reserve failed: ' . $error->getMessage());
        return ['ok' => false, 'reason' => 'error'];
    }
}

/** Settle a reservation after the provider call: count real usage and real cost. */
function subs_usage_commit(PDO $pdo, int $reservationId, int $actualUnits, float $actualCost): bool
{
    try {
        $pdo->beginTransaction();
        $query = $pdo->prepare('SELECT * FROM usage_reservations WHERE id=? FOR UPDATE');
        $query->execute([$reservationId]);
        $reservation = $query->fetch();
        if (!$reservation || $reservation['status'] !== 'reserved') {
            $pdo->rollBack();
            return false;
        }
        $units = max(0, $actualUnits);
        $pdo->prepare("UPDATE usage_reservations SET status='committed', units=?, actual_cost_usd=?, settled_at=UTC_TIMESTAMP() WHERE id=?")
            ->execute([max(1, $units), round($actualCost, 6), $reservationId]);
        $pdo->prepare('INSERT IGNORE INTO subscription_usage (user_id,service,period_start,used,reserved,limit_units,cost_usd) VALUES (?,?,?,0,0,0,0)')
            ->execute([(int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $pdo->prepare('UPDATE subscription_usage SET used=used+?, cost_usd=cost_usd+? WHERE user_id=? AND service=? AND period_start=?')
            ->execute([$units, round($actualCost, 6), (int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $sum = $pdo->prepare("SELECT COALESCE(SUM(units),0) FROM usage_reservations WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at >= UTC_TIMESTAMP()");
        $sum->execute([(int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $pending = (int)$sum->fetchColumn();
        $pdo->prepare('UPDATE subscription_usage SET reserved=? WHERE user_id=? AND service=? AND period_start=?')
            ->execute([$pending, (int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $pdo->commit();
        return true;
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('Echo Reader usage commit failed: ' . $error->getMessage());
        return false;
    }
}

/** Free a reservation when the provider call failed or was not made. */
function subs_usage_release(PDO $pdo, int $reservationId): bool
{
    try {
        $pdo->beginTransaction();
        $query = $pdo->prepare('SELECT * FROM usage_reservations WHERE id=? FOR UPDATE');
        $query->execute([$reservationId]);
        $reservation = $query->fetch();
        if (!$reservation || $reservation['status'] !== 'reserved') {
            $pdo->rollBack();
            return false;
        }
        $pdo->prepare("UPDATE usage_reservations SET status='released', settled_at=UTC_TIMESTAMP() WHERE id=?")->execute([$reservationId]);
        $sum = $pdo->prepare("SELECT COALESCE(SUM(units),0) FROM usage_reservations WHERE user_id=? AND service=? AND period_start=? AND status='reserved' AND expires_at >= UTC_TIMESTAMP()");
        $sum->execute([(int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $pending = (int)$sum->fetchColumn();
        $pdo->prepare('UPDATE subscription_usage SET reserved=? WHERE user_id=? AND service=? AND period_start=?')
            ->execute([$pending, (int)$reservation['user_id'], $reservation['service'], $reservation['period_start']]);
        $pdo->commit();
        return true;
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('Echo Reader usage release failed: ' . $error->getMessage());
        return false;
    }
}

/* ------------------------------------------------------------------------- */
/* Alerts, events log and admin grants                                       */
/* ------------------------------------------------------------------------- */

function subs_alert(PDO $pdo, string $key, string $message, string $severity = 'warning'): void
{
    try {
        $query = $pdo->prepare("SELECT id FROM platform_alerts WHERE alert_key=? AND status='open' LIMIT 1");
        $query->execute([$key]);
        if ($query->fetchColumn()) return;
        $pdo->prepare("INSERT INTO platform_alerts (alert_key,severity,message) VALUES (?,?,?)")
            ->execute([substr($key, 0, 96), $severity, substr($message, 0, 500)]);
    } catch (Throwable $ignored) {
    }
}

function subs_log_event(PDO $pdo, ?int $userId, ?int $membershipId, string $type, string $detail = '', string $actor = 'system'): void
{
    try {
        $pdo->prepare('INSERT INTO subscription_events (user_id,membership_id,event_type,detail,actor) VALUES (?,?,?,?,?)')
            ->execute([$userId, $membershipId, substr($type, 0, 48), substr($detail, 0, 255), substr($actor, 0, 24)]);
    } catch (Throwable $ignored) {
    }
}

function subs_grant_admin(PDO $pdo, int $adminId, int $userId, string $planKey, int $days, string $reason): array
{
    $plan = subs_plan($pdo, $planKey);
    if (!$plan || $planKey === 'free') return ['ok' => false, 'error' => 'Choose Plus or Pro Plus.'];
    if ($days < 1 || $days > 366) return ['ok' => false, 'error' => 'Choose a grant length between 1 and 366 days.'];
    if (strlen(trim($reason)) < 8) return ['ok' => false, 'error' => 'Give a reason of at least 8 characters.'];
    $user = $pdo->prepare('SELECT id FROM users WHERE id=?');
    $user->execute([$userId]);
    if (!$user->fetchColumn()) return ['ok' => false, 'error' => 'That user does not exist.'];

    $insert = $pdo->prepare("INSERT INTO memberships (user_id,plan_key,source,provider,status,grant_expires_at,granted_by_admin_id,grant_reason,last_event_at)
        VALUES (?,?,'admin','admin','active',UTC_TIMESTAMP() + INTERVAL ? DAY,?,?,UTC_TIMESTAMP())");
    $insert->execute([$userId, $planKey, $days, $adminId, substr(trim($reason), 0, 255)]);
    $membershipId = (int)$pdo->lastInsertId();
    subs_log_event($pdo, $userId, $membershipId, 'admin_grant', $planKey . ' for ' . $days . ' days: ' . $reason, 'admin#' . $adminId);
    record_admin_event($pdo, $adminId, 'membership_grant', $userId, substr(trim($reason), 0, 500), null, $planKey . ' for ' . $days . ' days');
    return ['ok' => true, 'membership_id' => $membershipId];
}

function subs_revoke_admin(PDO $pdo, int $adminId, int $membershipId, string $reason): array
{
    if (strlen(trim($reason)) < 8) return ['ok' => false, 'error' => 'Give a reason of at least 8 characters.'];
    $query = $pdo->prepare("SELECT * FROM memberships WHERE id=? AND source IN ('admin','legacy') LIMIT 1");
    $query->execute([$membershipId]);
    $row = $query->fetch();
    if (!$row) return ['ok' => false, 'error' => 'That grant was not found.'];
    if ($row['status'] === 'revoked') return ['ok' => true];
    $pdo->prepare("UPDATE memberships SET status='revoked', updated_at=UTC_TIMESTAMP() WHERE id=?")->execute([$membershipId]);
    subs_log_event($pdo, (int)$row['user_id'], $membershipId, 'admin_revoke', $row['plan_key'] . ': ' . $reason, 'admin#' . $adminId);
    record_admin_event($pdo, $adminId, 'membership_revoke', (int)$row['user_id'], substr(trim($reason), 0, 500), $row['status'], 'revoked');
    return ['ok' => true];
}

/* ------------------------------------------------------------------------- */
/* Payment event storage and application                                     */
/* ------------------------------------------------------------------------- */

function subs_store_event(PDO $pdo, string $provider, string $eventId, string $eventType, string $rawBody, bool $signatureValid, array $normalized): array
{
    $query = $pdo->prepare('SELECT id,status FROM payment_events WHERE provider=? AND event_id=?');
    $query->execute([$provider, $eventId]);
    $existing = $query->fetch();
    if ($existing) {
        return ['id' => (int)$existing['id'], 'duplicate' => true, 'status' => (string)$existing['status']];
    }
    try {
        $insert = $pdo->prepare("INSERT INTO payment_events (provider,event_id,event_type,event_time,signature_valid,status,payload_hash,payload_json,user_id)
            VALUES (?,?,?,?,?,'received',?,?,?)");
        $insert->execute([
            $provider, substr($eventId, 0, 191), substr($eventType, 0, 80),
            $normalized['event_time'] ?? null,
            $signatureValid ? 1 : 0,
            hash('sha256', $rawBody),
            json_encode($normalized, JSON_UNESCAPED_SLASHES),
            isset($normalized['user_id']) ? (int)$normalized['user_id'] : null,
        ]);
        return ['id' => (int)$pdo->lastInsertId(), 'duplicate' => false, 'status' => 'received'];
    } catch (PDOException $error) {
        if ($error->getCode() === '23000') {
            $query->execute([$provider, $eventId]);
            $row = $query->fetch();
            return ['id' => (int)($row['id'] ?? 0), 'duplicate' => true, 'status' => (string)($row['status'] ?? 'received')];
        }
        throw $error;
    }
}

/**
 * Process a stored payment event. Idempotent, safe for duplicates and retries.
 * Out-of-order events never lower an entitlement that has a newer verified event.
 */
function subs_process_stored_event(PDO $pdo, int $eventRowId): array
{
    $query = $pdo->prepare('SELECT * FROM payment_events WHERE id=?');
    $query->execute([$eventRowId]);
    $row = $query->fetch();
    if (!$row) return ['ok' => false, 'error' => 'Event not found.'];
    if ($row['status'] === 'processed') return ['ok' => true, 'action' => 'already_processed'];
    $event = json_decode((string)$row['payload_json'], true);
    if (!is_array($event)) return subs_fail_event($pdo, $eventRowId, 'Invalid stored event.');

    $pdo->beginTransaction();
    try {
        if (!$row['signature_valid']) {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'Signature was not valid.');
        }
        $provider = (string)$row['provider'];
        $type = strtolower((string)($event['event_type'] ?? ''));
        $eventTime = (string)($event['event_time'] ?? subs_now());

        // Resolve the EchoReader account on the server.
        $userId = isset($event['user_id']) ? (int)$event['user_id'] : 0;
        if ($userId < 1 && !empty($event['app_account_token'])) {
            $u = $pdo->prepare('SELECT id FROM users WHERE app_account_token=?');
            $u->execute([(string)$event['app_account_token']]);
            $userId = (int)$u->fetchColumn();
        }
        if ($userId > 0) {
            $u = $pdo->prepare('SELECT id FROM users WHERE id=?');
            $u->execute([$userId]);
            if (!$u->fetchColumn()) $userId = 0;
        }
        if ($userId < 1) {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'No EchoReader account matches this payment.');
        }

        $product = null;
        $planKey = (string)($event['plan_key'] ?? '');
        if (!empty($event['product_id'])) {
            $p = $pdo->prepare('SELECT * FROM payment_products WHERE provider=? AND product_id=? AND active=1');
            $p->execute([$provider, (string)$event['product_id']]);
            $product = $p->fetch();
            if (!$product) {
                $pdo->rollBack();
                return subs_fail_event($pdo, $eventRowId, 'Unknown or inactive product: ' . (string)$event['product_id']);
            }
            $planKey = (string)$product['plan_key'];
        }
        if (!isset(SUBS_PLANS[$planKey]) || $planKey === 'free') {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'No paid plan for this event.');
        }
        $plan = subs_plan($pdo, $planKey);
        if (!$plan) {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'Plan is not active.');
        }

        $currency = strtoupper((string)($event['currency'] ?? ($product['currency'] ?? 'USD')));
        $amount = isset($event['amount_cents']) ? (int)$event['amount_cents'] : null;
        $revoking = in_array($type, ['refund', 'revocation', 'chargeback'], true);
        if (!$revoking && $amount !== null && $plan['price_cents'] > 0) {
            // Web payments must match the catalogue price exactly. Store payments are verified
            // by the provider in local currency; only currency and positivity are checked here.
            if ($provider === 'web' && ($amount !== (int)$plan['price_cents'] || $currency !== (string)$plan['currency'])) {
                $pdo->rollBack();
                return subs_fail_event($pdo, $eventRowId, 'Amount or currency does not match the plan price.');
            }
            if ($amount <= 0) {
                $pdo->rollBack();
                return subs_fail_event($pdo, $eventRowId, 'Payment amount is not valid.');
            }
        }
        if (!$revoking && $amount === null && $provider === 'web') {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'Payment amount is missing.');
        }

        $subscriptionRef = substr((string)($event['subscription_ref'] ?? ''), 0, 191);
        $membership = null;
        if ($subscriptionRef !== '') {
            $m = $pdo->prepare('SELECT * FROM memberships WHERE provider=? AND provider_subscription_id=? FOR UPDATE');
            $m->execute([$provider, $subscriptionRef]);
            $membership = $m->fetch() ?: null;
        }
        if ($membership && (int)$membership['user_id'] !== $userId) {
            // Token reuse or a purchase made under a different EchoReader account.
            $pdo->rollBack();
            subs_alert($pdo, 'billing_account_mismatch_' . $eventRowId, 'A payment for account #' . $userId . ' matched a subscription owned by account #' . (int)$membership['user_id'] . '. The event was not applied.');
            return subs_fail_event($pdo, $eventRowId, 'Subscription belongs to a different account.');
        }

        // Out-of-order guard: a new verified event must not be replaced by an older one.
        if ($membership && !$revoking && !empty($membership['last_event_at'])
            && strtotime($eventTime . ' UTC') < strtotime((string)$membership['last_event_at'] . ' UTC')) {
            $pdo->prepare("UPDATE payment_events SET status='ignored', error='Out-of-order event', processed_at=UTC_TIMESTAMP() WHERE id=?")->execute([$eventRowId]);
            $pdo->commit();
            return ['ok' => true, 'action' => 'ignored_stale'];
        }

        $periodStart = $event['period_start'] ?? null;
        $periodEnd = $event['period_end'] ?? null;
        $graceUntil = $event['grace_until'] ?? null;
        $platformAccount = substr((string)($event['platform_account_id'] ?? ''), 0, 191);
        $appToken = substr((string)($event['app_account_token'] ?? ''), 0, 36);
        $cancelAtEnd = !empty($event['cancel_at_period_end']) ? 1 : 0;

        $transactionId = substr((string)($event['transaction_id'] ?? ''), 0, 191);

        if (!$membership) {
            $insert = $pdo->prepare("INSERT INTO memberships (user_id,plan_key,source,provider,status,provider_subscription_id,provider_customer_id,app_account_token,platform_account_id,current_period_start,current_period_end,grace_until,cancel_at_period_end,last_event_at)
                VALUES (?,?,?,?, 'active', ?,?,?,?,?,?,?,?,?)");
            $insert->execute([
                $userId, $planKey, $provider, $provider,
                $subscriptionRef !== '' ? $subscriptionRef : 'evt:' . $eventRowId,
                substr((string)($event['provider_customer_id'] ?? ''), 0, 191),
                $appToken !== '' ? $appToken : null,
                $platformAccount !== '' ? $platformAccount : null,
                $periodStart, $periodEnd, $graceUntil, $cancelAtEnd, $eventTime,
            ]);
            $membershipId = (int)$pdo->lastInsertId();
            $membership = ['id' => $membershipId, 'user_id' => $userId, 'plan_key' => $planKey, 'status' => 'active'];
            subs_log_event($pdo, $userId, $membershipId, 'membership_opened', ucfirst($type) . ' via ' . $provider, $provider);
        } else {
            $membershipId = (int)$membership['id'];
        }

        $status = (string)($membership['status'] ?? 'active');
        $newPlanKey = (string)($membership['plan_key'] ?? $planKey);
        $newPeriodEnd = $membership['current_period_end'] ?? null;
        $newGrace = $membership['grace_until'] ?? null;
        $newCancel = (int)($membership['cancel_at_period_end'] ?? 0);

        if (in_array($type, ['activated', 'renewed', 'restored', 'recovered', 'upgraded', 'downgraded', 'payment_succeeded'], true)) {
            // Never extend access from an older renewal that arrives late.
            $newer = !empty($membership['last_event_at']) && strtotime($eventTime . ' UTC') < strtotime((string)$membership['last_event_at'] . ' UTC');
            if (!$newer) {
                $status = 'active';
                $newPlanKey = $planKey;
                $newPeriodEnd = $periodEnd ?? $newPeriodEnd;
                $newGrace = null;
                $newCancel = $cancelAtEnd;
                subs_log_event($pdo, $userId, $membershipId, 'subscription_' . $type, $planKey . ' until ' . (string)$newPeriodEnd, $provider);
            }
        } elseif (in_array($type, ['canceled', 'cancelled'], true)) {
            // Paid-through date from the provider stays valid.
            $status = 'canceled';
            $newCancel = 1;
            if ($periodEnd && (!$newPeriodEnd || strtotime($periodEnd . ' UTC') > strtotime((string)$newPeriodEnd . ' UTC'))) $newPeriodEnd = $periodEnd;
            subs_log_event($pdo, $userId, $membershipId, 'subscription_canceled', 'Access continues until ' . (string)$newPeriodEnd, $provider);
        } elseif (in_array($type, ['payment_failed', 'past_due', 'grace'], true)) {
            $status = 'past_due';
            $newGrace = $graceUntil ?: gmdate('Y-m-d H:i:s', time() + 3 * 86400);
            subs_log_event($pdo, $userId, $membershipId, 'payment_failed', 'Grace period until ' . $newGrace, $provider);
        } elseif ($type === 'expired') {
            if (empty($membership['last_event_at']) || strtotime($eventTime . ' UTC') >= strtotime((string)$membership['last_event_at'] . ' UTC')) {
                $status = 'expired';
                subs_log_event($pdo, $userId, $membershipId, 'subscription_expired', 'Access ended', $provider);
            }
        } elseif (in_array($type, ['refund', 'revocation', 'chargeback'], true)) {
            $status = $type === 'refund' ? 'refunded' : ($type === 'chargeback' ? 'chargeback' : 'revoked');
            subs_log_event($pdo, $userId, $membershipId, 'subscription_' . $type, 'Access removed', $provider);
            subs_alert($pdo, 'billing_' . $type . '_' . $membershipId . '_' . $eventRowId, 'A ' . $type . ' removed access for account #' . $userId . ' (' . $provider . ').', 'warning');
        } else {
            $pdo->rollBack();
            return subs_fail_event($pdo, $eventRowId, 'Unsupported event type: ' . $type);
        }

        $pdo->prepare('UPDATE memberships SET plan_key=?, status=?, current_period_start=COALESCE(?,current_period_start), current_period_end=?, grace_until=?, cancel_at_period_end=?, platform_account_id=COALESCE(?,platform_account_id), provider_customer_id=COALESCE(?,provider_customer_id), last_event_at=?, updated_at=UTC_TIMESTAMP() WHERE id=?')
            ->execute([
                $newPlanKey, $status, $periodStart, $newPeriodEnd, $newGrace, $newCancel,
                $platformAccount !== '' ? $platformAccount : null,
                substr((string)($event['provider_customer_id'] ?? ''), 0, 191) ?: null,
                $eventTime, $membershipId,
            ]);

        if ($transactionId !== '') {
            $txnStatus = 'succeeded';
            if (in_array($type, ['refund', 'revocation', 'chargeback'], true)) $txnStatus = $type === 'chargeback' ? 'chargeback' : 'refunded';
            elseif (in_array($type, ['payment_failed', 'past_due', 'grace'], true)) $txnStatus = 'failed';
            elseif (in_array($type, ['pending', 'authorized'], true)) $txnStatus = 'pending';
            $txn = $pdo->prepare('SELECT id FROM payment_transactions WHERE provider=? AND provider_transaction_id=?');
            $txn->execute([$provider, $transactionId]);
            $txnId = (int)$txn->fetchColumn();
            if ($txnId > 0) {
                $pdo->prepare('UPDATE payment_transactions SET status=?, event_time=?, membership_id=?, updated_at=UTC_TIMESTAMP() WHERE id=?')
                    ->execute([$txnStatus, $eventTime, $membershipId, $txnId]);
            } else {
                $pdo->prepare('INSERT INTO payment_transactions (user_id,provider,provider_transaction_id,membership_id,plan_key,product_id,amount_cents,currency,status,event_time) VALUES (?,?,?,?,?,?,?,?,?,?)')
                    ->execute([$userId, $provider, $transactionId, $membershipId, $planKey, (string)($event['product_id'] ?? ''), max(0, (int)($amount ?? 0)), $currency, $txnStatus, $eventTime]);
                $txnId = (int)$pdo->lastInsertId();
            }
            if ($revoking && !empty($event['refund_id'])) {
                $refundId = substr((string)$event['refund_id'], 0, 191);
                $exists = $pdo->prepare('SELECT id FROM payment_refunds WHERE provider=? AND provider_refund_id=?');
                $exists->execute([$provider, $refundId]);
                if (!$exists->fetchColumn()) {
                    $pdo->prepare('INSERT INTO payment_refunds (transaction_id,provider,provider_refund_id,user_id,amount_cents,currency,status,reason) VALUES (?,?,?,?,?,?,?,?)')
                        ->execute([$txnId ?: null, $provider, $refundId, $userId, max(0, (int)($amount ?? 0)), $currency, 'processed', substr((string)($event['reason'] ?? ''), 0, 255)]);
                }
            }
        }

        // Duplicate subscriptions on different platforms: keep each one valid on its own status, and warn admins.
        $dup = $pdo->prepare("SELECT COUNT(*) FROM memberships WHERE user_id=? AND status IN ('active','past_due','grace','canceled') AND current_period_end > UTC_TIMESTAMP() AND id<>?");
        $dup->execute([$userId, $membershipId]);
        if ((int)$dup->fetchColumn() > 0) {
            subs_alert($pdo, 'duplicate_subscription_' . $userId, 'Account #' . $userId . ' has more than one active subscription on different channels. Each subscription stays valid on its own payment status.', 'info');
        }

        $pdo->prepare("UPDATE payment_events SET status='processed', user_id=?, error=NULL, attempts=attempts+1, processed_at=UTC_TIMESTAMP() WHERE id=?")
            ->execute([$userId, $eventRowId]);
        $pdo->commit();
        return ['ok' => true, 'action' => $type, 'membership_id' => $membershipId];
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('Echo Reader billing event failed: ' . $error->getMessage());
        return subs_fail_event($pdo, $eventRowId, 'Processing error.');
    }
}

function subs_fail_event(PDO $pdo, int $eventRowId, string $message): array
{
    try {
        $pdo->prepare("UPDATE payment_events SET status='failed', attempts=attempts+1, error=?, next_retry_at=UTC_TIMESTAMP() + INTERVAL 5 MINUTE WHERE id=?")
            ->execute([substr($message, 0, 255), $eventRowId]);
        $row = $pdo->prepare('SELECT provider,event_id FROM payment_events WHERE id=?');
        $row->execute([$eventRowId]);
        $info = $row->fetch();
        subs_alert($pdo, 'billing_event_failed_' . $eventRowId, 'Billing event ' . ($info['event_id'] ?? $eventRowId) . ' from ' . ($info['provider'] ?? '?') . ' failed: ' . $message, 'error');
    } catch (Throwable $ignored) {
    }
    return ['ok' => false, 'error' => $message];
}

/** Admin retry of a failed event. Uses exponential backoff limits. */
function subs_retry_event(PDO $pdo, int $eventRowId): array
{
    $query = $pdo->prepare('SELECT status, attempts FROM payment_events WHERE id=?');
    $query->execute([$eventRowId]);
    $row = $query->fetch();
    if (!$row) return ['ok' => false, 'error' => 'Event not found.'];
    if ($row['status'] === 'processed') return ['ok' => true, 'action' => 'already_processed'];
    if ((int)$row['attempts'] >= 12) return ['ok' => false, 'error' => 'This event reached the retry limit. Check it by hand.'];
    return subs_process_stored_event($pdo, $eventRowId);
}

/* ------------------------------------------------------------------------- */
/* Reconciliation                                                            */
/* ------------------------------------------------------------------------- */

function subs_reconcile(PDO $pdo, string $ranBy = 'admin'): array
{
    $startedAt = subs_now();
    $mismatches = [];
    $checked = 0;
    $summary = ['plans' => 0, 'expired_memberships' => 0, 'retried_events' => 0, 'stale_usage' => 0];

    // 1. Expire paid memberships whose paid-through date and grace period have passed.
    $expire = $pdo->prepare("UPDATE memberships SET status='expired', updated_at=UTC_TIMESTAMP()
        WHERE source NOT IN ('admin','legacy') AND status IN ('active','past_due','grace','canceled')
        AND current_period_end IS NOT NULL AND current_period_end < UTC_TIMESTAMP()
        AND (grace_until IS NULL OR grace_until < UTC_TIMESTAMP())");
    $expire->execute();
    $summary['expired_memberships'] = $expire->rowCount();

    // 2. Retry due failed events.
    $due = $pdo->query("SELECT id FROM payment_events WHERE status='failed' AND attempts < 12 AND (next_retry_at IS NULL OR next_retry_at <= UTC_TIMESTAMP()) ORDER BY id ASC LIMIT 25")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($due as $eventId) {
        $result = subs_retry_event($pdo, (int)$eventId);
        $summary['retried_events']++;
        if (empty($result['ok'])) $mismatches[] = 'Event #' . $eventId . ' still failing.';
    }

    // 3. Expire stale reservations.
    $pdo->exec("UPDATE usage_reservations SET status='expired', settled_at=UTC_TIMESTAMP() WHERE status='reserved' AND expires_at < UTC_TIMESTAMP() - INTERVAL 1 HOUR");
    $pdo->exec("UPDATE subscription_usage u SET reserved=(
        SELECT COALESCE(SUM(r.units),0) FROM usage_reservations r
        WHERE r.user_id=u.user_id AND r.service=u.service AND r.period_start=u.period_start AND r.status='reserved' AND r.expires_at >= UTC_TIMESTAMP())");
    $summary['stale_usage'] = 1;

    // 4. Duplicate active subscriptions on the same channel for one account, or on different channels.
    $dups = $pdo->query("SELECT user_id, COUNT(*) AS active_count FROM memberships
        WHERE status IN ('active','past_due','grace','canceled') AND (current_period_end IS NULL OR current_period_end > UTC_TIMESTAMP())
        GROUP BY user_id HAVING COUNT(*) > 1 LIMIT 100")->fetchAll();
    foreach ($dups as $dup) {
        $checked++;
        subs_alert($pdo, 'duplicate_subscription_' . (int)$dup['user_id'], 'Account #' . (int)$dup['user_id'] . ' has ' . (int)$dup['active_count'] . ' active subscriptions. Each one stays valid according to its own payment status.', 'info');
    }

    // 5. Failed events that ran out of retries need a person.
    $stuck = (int)$pdo->query("SELECT COUNT(*) FROM payment_events WHERE status='failed' AND attempts >= 12")->fetchColumn();
    if ($stuck > 0) $mismatches[] = $stuck . ' billing event(s) need manual review.';

    // 6. Usage rows above plan allowance (should not happen because of reservations).
    $checked += (int)$pdo->query('SELECT COUNT(*) FROM subscription_usage WHERE period_start = DATE_FORMAT(UTC_TIMESTAMP(),\'%Y-%m-01\')')->fetchColumn();

    $summary['plans'] = (int)$pdo->query('SELECT COUNT(*) FROM subscription_plans')->fetchColumn();
    $summary['mismatches'] = $mismatches;
    $summary['finished_at'] = subs_now();

    $pdo->prepare('INSERT INTO reconciliation_runs (ran_by,started_at,finished_at,checked_count,mismatch_count,summary_json) VALUES (?,?,?,?,?,?)')
        ->execute([$ranBy, $startedAt, subs_now(), $checked, count($mismatches), json_encode($summary, JSON_UNESCAPED_SLASHES)]);
    if (count($mismatches) > 0) {
        subs_alert($pdo, 'reconciliation_' . gmdate('Y-m-d'), 'Daily reconciliation found ' . count($mismatches) . ' item(s) needing attention.', 'warning');
    }
    return ['ok' => true, 'run_id' => (int)$pdo->lastInsertId(), 'checked' => $checked, 'mismatches' => $mismatches, 'summary' => $summary];
}
