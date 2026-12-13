<?php
declare(strict_types=1);

require_once __DIR__ . '/mailer.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');

function reply(array $data, int $status = 200): void
{
    $script=basename((string)($_SERVER['SCRIPT_NAME']??''));
    $actorId=(int)($_SESSION['user_id']??0);
    if($status>=400&&$actorId>0&&isset($GLOBALS['pdo'])&&in_array($script,['account_admin.php','admin_features.php','admin.php'],true)){
        try{if(user_has_permission($actorId,'dashboard.view')){$pdo=$GLOBALS['pdo'];$action=preg_replace('/[^a-z0-9_-]/i','',(string)($_GET['action']??'unknown'));$nameQ=$pdo->prepare('SELECT name FROM users WHERE id=?');$nameQ->execute([$actorId]);$name=$nameQ->fetchColumn();$log=$pdo->prepare('INSERT INTO admin_audit (admin_id,actor_name,action,details,ip_hash,reason,success) VALUES (?,?,?,?,?,?,0)');$log->execute([$actorId,is_string($name)?$name:'Administrator','failed_'.$action,substr((string)($data['error']??'Request rejected'),0,255),hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')),'Rejected administrative action; HTTP '.$status]);}}catch(Throwable $ignored){}
    }
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function request_body(): array
{
    $length = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($length > 12 * 1024 * 1024) {
        reply(['error' => 'Request is too large.'], 413);
    }

    $raw = file_get_contents('php://input');
    $value = json_decode($raw === false ? '' : $raw, true);
    if (!is_array($value)) {
        reply(['error' => 'Invalid request.'], 400);
    }
    return $value;
}

function require_same_origin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') {
        return;
    }

    $originHost = strtolower((string)parse_url($origin, PHP_URL_HOST));
    $requestHost = strtolower(preg_replace('/:\\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
    if ($originHost === '' || !hash_equals($requestHost, $originHost)) {
        reply(['error' => 'Request origin was not accepted.'], 403);
    }
}

function account_base_url(array $config = []): string
{
    $configured = trim((string)($config['base_url'] ?? ''));
    if ($configured !== '') {
        if (strlen($configured) > 2048 || preg_match('/[\x00-\x20\x7f]/', $configured)) {
            return '';
        }
        $parts = parse_url($configured);
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])
            || isset($parts['user']) || isset($parts['pass'])
            || array_key_exists('query', $parts) || array_key_exists('fragment', $parts)) {
            return '';
        }
        $scheme = strtolower((string)$parts['scheme']);
        $host = strtolower((string)$parts['host']);
        $loopback = in_array(trim($host, '[]'), ['localhost', '127.0.0.1', '::1'], true);
        if ($scheme !== 'https' && !($scheme === 'http' && $loopback)) {
            return '';
        }
        $hostForUrl = str_contains($host, ':') && !str_starts_with($host, '[') ? '[' . $host . ']' : $host;
        $port = isset($parts['port']) ? ':' . (int)$parts['port'] : '';
        $path = rtrim((string)($parts['path'] ?? ''), '/');
        return $scheme . '://' . $hostForUrl . $port . $path;
    }

    $host = strtolower(trim((string)($_SERVER['SERVER_NAME'] ?? '')));
    if ($host === '' || !preg_match('/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$/i', $host)) {
        return '';
    }
    return 'https://' . $host;
}

function user_permissions(int $userId): array
{
    global $pdo;
    $query=$pdo->prepare('SELECT DISTINCT rp.permission_key FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id WHERE ur.user_id=?');
    $query->execute([$userId]);
    return array_values($query->fetchAll(PDO::FETCH_COLUMN,0));
}

function user_has_permission(int $userId, string $permission): bool
{
    return in_array($permission,user_permissions($userId),true);
}

function user_is_super_admin(int $userId): bool
{
    global $pdo;
    $query=$pdo->prepare('SELECT is_super_admin FROM users WHERE id=?');$query->execute([$userId]);
    return (bool)$query->fetchColumn();
}

function require_permission(string $permission): int
{
    $userId=require_user_id();
    if (!user_has_permission($userId,$permission)) reply(['error'=>'You do not have permission to perform this action.','required_permission'=>$permission],403);
    return $userId;
}

function record_admin_event(PDO $pdo,int $adminId,string $action,?int $targetId,string $reason='',?string $previous=null,?string $next=null,bool $success=true): void
{
    $actor=$pdo->prepare('SELECT name FROM users WHERE id=?');$actor->execute([$adminId]);$name=$actor->fetchColumn();
    $insert=$pdo->prepare('INSERT INTO admin_audit (admin_id,actor_name,action,target_user_id,details,ip_hash,previous_value,new_value,reason,success) VALUES (?,?,?,?,?,?,?,?,?,?)');
    $insert->execute([$adminId,is_string($name)?$name:'Administrator',$action,$targetId,substr($reason,0,255),hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')),$previous,$next,$reason,$success?1:0]);
}

function require_user_id(): int
{
    global $pdo;
    $id = (int)($_SESSION['user_id'] ?? 0);
    if ($id < 1) {
        reply(['error' => 'Please log in to continue.'], 401);
    }
    if (!empty($_SESSION['password_reset_only'])) {
        $allowed = basename((string)($_SERVER['SCRIPT_NAME'] ?? '')) === 'recovery.php'
            && (string)($_GET['action'] ?? '') === 'complete_forced_reset';
        if (!$allowed) {
            reply(['error' => 'Reset your password before continuing.'], 403);
        }
    }
    if (!empty($_SESSION['impersonation'])) {
        $script=basename((string)($_SERVER['SCRIPT_NAME']??''));
        $action=(string)($_GET['action']??'');
        $readOnlyAllowed=($script==='admin_features.php'&&in_array($action,['impersonate_view','impersonate_end'],true))
            ||($script==='auth.php'&&$action==='logout');
        if(!$readOnlyAllowed)reply(['error'=>'Administrative impersonation is read-only. End it before taking this action.'],423);
    }
    $query = $pdo->prepare('SELECT account_status, session_version FROM users WHERE id = ?');
    $query->execute([$id]);
    $account = $query->fetch();
    if (!$account || $account['account_status'] !== 'active') {
        $_SESSION = [];
        reply(['error' => 'This account is not available.'], 403);
    }
    $version = (int)$account['session_version'];
    if (!isset($_SESSION['session_version'])) {
        // Keep existing sessions valid once; subsequent requests are version checked.
        $_SESSION['session_version'] = $version;
    } elseif ((int)$_SESSION['session_version'] !== $version) {
        $_SESSION = [];
        reply(['error' => 'Your session has ended. Please log in again.'], 401);
    }
    $sessionHash = hash('sha256', session_id());
    $sessionCheck = $pdo->prepare('SELECT revoked_at FROM user_sessions WHERE session_hash = ?');
    $sessionCheck->execute([$sessionHash]);
    $existingSession = $sessionCheck->fetch();
    if ($existingSession && $existingSession['revoked_at'] !== null) {
        $_SESSION = [];
        reply(['error' => 'Your session has ended. Please log in again.'], 401);
    }
    $ipHash = hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
    $userAgent = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    $session = $pdo->prepare("INSERT INTO user_sessions (session_hash,user_id,user_agent,ip_hash,started_at,last_seen_at)
        VALUES (?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())
        ON DUPLICATE KEY UPDATE last_seen_at=UTC_TIMESTAMP(),user_agent=VALUES(user_agent),ip_hash=VALUES(ip_hash)");
    $session->execute([$sessionHash,$id,$userAgent,$ipHash]);
    return $id;
}

$isHttps = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
session_name('echo_reader_session');
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();

try {
    $configuredPath = getenv('ECHOREADER_CONFIG_FILE');
    $configPath = is_string($configuredPath) && trim($configuredPath) !== ''
        ? trim($configuredPath) : dirname(__DIR__) . '/.private/config.php';
    if (!is_file($configPath)) {
        throw new RuntimeException('Private database configuration is missing.');
    }
    $config = require $configPath;
    if (!is_array($config)) {
        throw new RuntimeException('Private database configuration must return an array.');
    }
    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $config['host'], $config['name']);
    $pdo = new PDO($dsn, $config['user'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");

    $pdo->exec("CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        email VARCHAR(254) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY users_email_unique (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $userColumns = $pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_COLUMN, 0);
    $userMigrations = [
        'is_admin' => 'ALTER TABLE users ADD COLUMN is_admin TINYINT(1) NOT NULL DEFAULT 0',
        'echo_plus' => 'ALTER TABLE users ADD COLUMN echo_plus TINYINT(1) NOT NULL DEFAULT 0',
        'last_active_at' => 'ALTER TABLE users ADD COLUMN last_active_at DATETIME NULL DEFAULT NULL',
        'login_count' => 'ALTER TABLE users ADD COLUMN login_count INT UNSIGNED NOT NULL DEFAULT 0',
    ];
    foreach ($userMigrations as $column => $sql) {
        if (!in_array($column, $userColumns, true)) {
            $pdo->exec($sql);
        }
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_data (
        user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        state_json MEDIUMTEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT user_data_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS login_attempts (
        attempt_key CHAR(64) NOT NULL PRIMARY KEY,
        failures TINYINT UNSIGNED NOT NULL DEFAULT 0,
        window_started_at DATETIME NOT NULL,
        blocked_until DATETIME NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_activity (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        event_type VARCHAR(32) NOT NULL,
        book_title VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY activity_user_date (user_id, created_at),
        CONSTRAINT activity_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS request_metrics (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        route VARCHAR(80) NOT NULL,
        status_code SMALLINT UNSIGNED NOT NULL,
        duration_ms INT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY request_date (created_at),
        KEY request_status_date (status_code, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        sender_id BIGINT UNSIGNED NOT NULL,
        sender_is_admin TINYINT(1) NOT NULL DEFAULT 0,
        message_body TEXT NOT NULL,
        read_by_user_at DATETIME NULL DEFAULT NULL,
        read_by_admin_at DATETIME NULL DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY messages_thread (user_id, id),
        KEY messages_unread_admin (sender_is_admin, read_by_admin_at),
        CONSTRAINT messages_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT messages_sender_fk FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_audit (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        admin_id BIGINT UNSIGNED NOT NULL,
        action VARCHAR(80) NOT NULL,
        target_user_id BIGINT UNSIGNED NULL,
        details VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY admin_audit_date (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $userColumns = $pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_COLUMN, 0);
    $usernameColumnAdded = !in_array('username', $userColumns, true);
    $roleColumnAdded = !in_array('role', $userColumns, true);
    $emailVerificationColumnAdded = !in_array('email_verified_at', $userColumns, true);
    $userMigrations = [
        'username' => 'ALTER TABLE users ADD COLUMN username VARCHAR(40) NULL',
        'role' => "ALTER TABLE users ADD COLUMN role VARCHAR(24) NOT NULL DEFAULT 'user'",
        'account_status' => "ALTER TABLE users ADD COLUMN account_status VARCHAR(24) NOT NULL DEFAULT 'active'",
        'email_verified_at' => 'ALTER TABLE users ADD COLUMN email_verified_at DATETIME NULL DEFAULT NULL',
        'pending_email' => 'ALTER TABLE users ADD COLUMN pending_email VARCHAR(254) NULL DEFAULT NULL',
        'force_password_reset' => 'ALTER TABLE users ADD COLUMN force_password_reset TINYINT(1) NOT NULL DEFAULT 0',
        'session_version' => 'ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 1',
        'is_super_admin' => 'ALTER TABLE users ADD COLUMN is_super_admin TINYINT(1) NOT NULL DEFAULT 0',
        'google_subject' => 'ALTER TABLE users ADD COLUMN google_subject VARCHAR(255) NULL DEFAULT NULL',
        'terms_accepted_at' => 'ALTER TABLE users ADD COLUMN terms_accepted_at DATETIME NULL DEFAULT NULL',
        'terms_version' => 'ALTER TABLE users ADD COLUMN terms_version VARCHAR(20) NULL DEFAULT NULL',
        'privacy_acknowledged_at' => 'ALTER TABLE users ADD COLUMN privacy_acknowledged_at DATETIME NULL DEFAULT NULL',
        'privacy_version' => 'ALTER TABLE users ADD COLUMN privacy_version VARCHAR(20) NULL DEFAULT NULL',
    ];
    foreach ($userMigrations as $column => $sql) {
        if (!in_array($column, $userColumns, true)) {
            $pdo->exec($sql);
        }
    }
    if ($emailVerificationColumnAdded) {
        // Existing accounts predate verification links; preserve their current access.
        $pdo->exec('UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL');
    }
    if ($usernameColumnAdded) {
        $pdo->exec("UPDATE users SET username = CONCAT('reader', id) WHERE username IS NULL OR username = ''");
    }
    if ($roleColumnAdded) {
        $pdo->exec("UPDATE users SET role = IF(is_admin = 1, 'admin', 'user')");
    }
    $userIndexes = $pdo->query('SHOW INDEX FROM users')->fetchAll(PDO::FETCH_COLUMN, 2);
    if (!in_array('users_username_unique', $userIndexes, true)) {
        $pdo->exec('ALTER TABLE users ADD UNIQUE KEY users_username_unique (username)');
    }
    if (!in_array('users_google_subject_unique', $userIndexes, true)) {
        $pdo->exec('ALTER TABLE users ADD UNIQUE KEY users_google_subject_unique (google_subject)');
    }
    $loginColumns = $pdo->query('SHOW COLUMNS FROM login_attempts')->fetchAll(PDO::FETCH_COLUMN, 0);
    if (!in_array('email_hash', $loginColumns, true)) {
        $pdo->exec('ALTER TABLE login_attempts ADD COLUMN email_hash CHAR(64) NULL DEFAULT NULL');
        $pdo->exec('ALTER TABLE login_attempts ADD KEY login_attempts_email_hash (email_hash)');
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_sessions (
        session_hash CHAR(64) NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        user_agent VARCHAR(255) NULL,
        ip_hash CHAR(64) NULL,
        started_at DATETIME NOT NULL,
        last_seen_at DATETIME NOT NULL,
        revoked_at DATETIME NULL,
        KEY sessions_user_active (user_id, revoked_at, last_seen_at),
        CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS login_history (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        email_hash CHAR(64) NOT NULL,
        succeeded TINYINT(1) NOT NULL,
        ip_hash CHAR(64) NULL,
        user_agent VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY login_history_user_date (user_id, created_at),
        KEY login_history_date (created_at),
        CONSTRAINT login_history_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        revoked_at DATETIME NULL,
        created_by_admin_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY reset_user_active (user_id, used_at, revoked_at, expires_at),
        CONSTRAINT reset_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS email_verification_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL UNIQUE,
        purpose VARCHAR(16) NOT NULL,
        target_email VARCHAR(254) NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_by_admin_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY verify_user_active (user_id, purpose, used_at, expires_at),
        CONSTRAINT verification_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS email_history (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        old_email VARCHAR(254) NOT NULL,
        new_email VARCHAR(254) NOT NULL,
        changed_by_admin_id BIGINT UNSIGNED NULL,
        reason VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY email_history_user_date (user_id, created_at),
        CONSTRAINT email_history_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS email_delivery (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        email VARCHAR(254) NOT NULL,
        message_type VARCHAR(40) NOT NULL,
        status VARCHAR(32) NOT NULL,
        provider VARCHAR(40) NOT NULL DEFAULT 'php_mail',
        provider_reference VARCHAR(120) NULL,
        failure_detail VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY email_delivery_user_date (user_id, created_at),
        CONSTRAINT email_delivery_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_notes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        admin_id BIGINT UNSIGNED NULL,
        note TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY notes_user_date (user_id, created_at),
        CONSTRAINT notes_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT notes_admin_fk FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS recovery_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        requested_email VARCHAR(254) NOT NULL,
        contact_email VARCHAR(254) NOT NULL,
        description TEXT NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'pending',
        identity_method VARCHAR(120) NULL,
        resolution_reason VARCHAR(500) NULL,
        reviewed_by_admin_id BIGINT UNSIGNED NULL,
        reviewed_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY recovery_status_date (status, created_at),
        KEY recovery_user_date (user_id, created_at),
        CONSTRAINT recovery_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS roles (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        role_key VARCHAR(48) NOT NULL UNIQUE,
        display_name VARCHAR(80) NOT NULL,
        built_in TINYINT(1) NOT NULL DEFAULT 0,
        created_by_admin_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS permissions (
        permission_key VARCHAR(80) NOT NULL PRIMARY KEY,
        description VARCHAR(180) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS role_permissions (
        role_id BIGINT UNSIGNED NOT NULL,
        permission_key VARCHAR(80) NOT NULL,
        granted_by_admin_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (role_id, permission_key),
        CONSTRAINT role_permissions_role_fk FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
        CONSTRAINT role_permissions_permission_fk FOREIGN KEY (permission_key) REFERENCES permissions(permission_key) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_roles (
        user_id BIGINT UNSIGNED NOT NULL,
        role_id BIGINT UNSIGNED NOT NULL,
        assigned_by_user_id BIGINT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, role_id),
        KEY user_roles_role (role_id, user_id),
        CONSTRAINT user_roles_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT user_roles_role_fk FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS permission_history (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        actor_user_id BIGINT UNSIGNED NULL,
        target_user_id BIGINT UNSIGNED NULL,
        role_id BIGINT UNSIGNED NULL,
        permission_key VARCHAR(80) NULL,
        action VARCHAR(40) NOT NULL,
        reason VARCHAR(500) NOT NULL,
        previous_value TEXT NULL,
        new_value TEXT NULL,
        ip_hash CHAR(64) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY permission_history_date (created_at),
        KEY permission_history_target (target_user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $auditColumns = $pdo->query('SHOW COLUMNS FROM admin_audit')->fetchAll(PDO::FETCH_COLUMN, 0);
    foreach ([
        'actor_name' => 'ALTER TABLE admin_audit ADD COLUMN actor_name VARCHAR(80) NULL',
        'ip_hash' => 'ALTER TABLE admin_audit ADD COLUMN ip_hash CHAR(64) NULL',
        'previous_value' => 'ALTER TABLE admin_audit ADD COLUMN previous_value TEXT NULL',
        'new_value' => 'ALTER TABLE admin_audit ADD COLUMN new_value TEXT NULL',
        'reason' => 'ALTER TABLE admin_audit ADD COLUMN reason VARCHAR(500) NULL',
        'success' => 'ALTER TABLE admin_audit ADD COLUMN success TINYINT(1) NOT NULL DEFAULT 1',
    ] as $column => $sql) {
        if (!in_array($column, $auditColumns, true)) $pdo->exec($sql);
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS support_tickets (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        created_by_user_id BIGINT UNSIGNED NOT NULL,
        subject VARCHAR(180) NOT NULL,
        category VARCHAR(40) NOT NULL DEFAULT 'general',
        status VARCHAR(24) NOT NULL DEFAULT 'open',
        priority VARCHAR(16) NOT NULL DEFAULT 'normal',
        assigned_admin_id BIGINT UNSIGNED NULL,
        escalated_at DATETIME NULL,
        first_response_at DATETIME NULL,
        resolved_at DATETIME NULL,
        closed_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY support_ticket_status (status, priority, updated_at),
        KEY support_ticket_user (user_id, created_at),
        CONSTRAINT support_ticket_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        ticket_id BIGINT UNSIGNED NOT NULL,
        sender_id BIGINT UNSIGNED NOT NULL,
        message_body TEXT NOT NULL,
        is_admin TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY ticket_messages_thread (ticket_id, id),
        CONSTRAINT ticket_message_ticket_fk FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT ticket_message_sender_fk FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS support_ticket_notes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        ticket_id BIGINT UNSIGNED NOT NULL,
        admin_id BIGINT UNSIGNED NOT NULL,
        note TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY ticket_notes_thread (ticket_id, id),
        CONSTRAINT ticket_note_ticket_fk FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
        CONSTRAINT ticket_note_admin_fk FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS platform_notifications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(160) NOT NULL,
        message TEXT NOT NULL,
        notification_type VARCHAR(32) NOT NULL,
        audience_description VARCHAR(255) NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'sent',
        created_by_admin_id BIGINT UNSIGNED NOT NULL,
        scheduled_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        recipient_count INT UNSIGNED NOT NULL DEFAULT 0,
        KEY platform_notifications_date (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_notifications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        notification_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        delivery_status VARCHAR(24) NOT NULL DEFAULT 'delivered',
        delivered_at DATETIME NULL,
        read_at DATETIME NULL,
        UNIQUE KEY user_notification_unique (notification_id, user_id),
        KEY user_notifications_user_date (user_id, delivered_at),
        CONSTRAINT user_notification_notice_fk FOREIGN KEY (notification_id) REFERENCES platform_notifications(id) ON DELETE CASCADE,
        CONSTRAINT user_notification_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_warnings (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        admin_id BIGINT UNSIGNED NOT NULL,
        warning_message VARCHAR(1000) NOT NULL,
        reason VARCHAR(500) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY user_warnings_user_date (user_id,created_at),
        CONSTRAINT user_warnings_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT user_warnings_admin_fk FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS admin_impersonations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        admin_id BIGINT UNSIGNED NOT NULL,
        target_user_id BIGINT UNSIGNED NOT NULL,
        reason VARCHAR(500) NOT NULL,
        ip_hash CHAR(64) NULL,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ended_at DATETIME NULL,
        KEY impersonation_admin_date (admin_id, started_at),
        KEY impersonation_target_date (target_user_id, started_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS platform_migrations (
        migration_key VARCHAR(80) NOT NULL PRIMARY KEY,
        completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ai_settings (
        setting_key VARCHAR(48) NOT NULL PRIMARY KEY,
        setting_value VARCHAR(255) NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ai_usage (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        service VARCHAR(16) NOT NULL,
        provider VARCHAR(32) NOT NULL,
        model VARCHAR(80) NOT NULL DEFAULT '',
        voice VARCHAR(80) NOT NULL DEFAULT '',
        characters INT UNSIGNED NOT NULL DEFAULT 0,
        input_tokens INT UNSIGNED NOT NULL DEFAULT 0,
        output_tokens INT UNSIGNED NOT NULL DEFAULT 0,
        cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
        status VARCHAR(16) NOT NULL DEFAULT 'ok',
        error_code VARCHAR(40) NOT NULL DEFAULT '',
        duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY ai_usage_user_date (user_id, created_at),
        KEY ai_usage_date (created_at),
        KEY ai_usage_service_date (service, created_at),
        CONSTRAINT ai_usage_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ai_audio_cache (
        audio_hash CHAR(64) NOT NULL PRIMARY KEY,
        voice VARCHAR(80) NOT NULL,
        characters INT UNSIGNED NOT NULL DEFAULT 0,
        bytes INT UNSIGNED NOT NULL DEFAULT 0,
        hits INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $aiDefaults = [
        'tts_enabled' => '1',
        'chat_enabled' => '1',
        'monthly_budget_usd' => '5.00',
        'tts_daily_chars' => '8000',
        'chat_daily_tokens' => '40000',
        'tts_voice' => 'en-US-Chirp3-HD-Charon',
        'tts_rate_per_million' => '30',
        'chat_model' => 'google/gemini-3.5-flash-lite',
        'chat_input_rate_per_million' => '0.30',
        'chat_output_rate_per_million' => '2.50',
    ];
    $aiDefaultInsert = $pdo->prepare('INSERT IGNORE INTO ai_settings (setting_key,setting_value) VALUES (?,?)');
    foreach ($aiDefaults as $aiKey => $aiValue) $aiDefaultInsert->execute([$aiKey,$aiValue]);
    $roles = [
        'super_admin' => 'Super Admin', 'admin' => 'Admin', 'moderator' => 'Moderator',
        'premium_user' => 'Premium User', 'pro_plus_user' => 'EchoReader Pro Plus',
        'standard_user' => 'Standard User', 'restricted_user' => 'Restricted User',
    ];
    $roleInsert = $pdo->prepare('INSERT IGNORE INTO roles (role_key,display_name,built_in) VALUES (?,?,1)');
    foreach ($roles as $key => $label) $roleInsert->execute([$key,$label]);
    $permissionCatalog = [
        'dashboard.view'=>'Access administrative dashboard','users.view'=>'View user directory and profiles','users.create'=>'Create user accounts',
        'users.edit'=>'Edit ordinary user profile fields','users.email'=>'Manage verified email changes','users.recovery'=>'Manage account recovery',
        'users.status'=>'Change ordinary user account status','users.delete'=>'Permanently delete ordinary user accounts','users.sessions'=>'Revoke user sessions',
        'users.notes'=>'Add private user notes','users.bulk'=>'Use bulk user actions','support.view'=>'View support tickets','support.create'=>'Create tickets for users',
        'support.respond'=>'Respond to support tickets','support.assign'=>'Assign tickets','support.manage'=>'Manage ticket status, category and priority',
        'support.notes'=>'Add private support notes','notifications.send'=>'Send in-app notifications','analytics.view'=>'View analytics and reports',
        'analytics.export'=>'Export analytics reports','security.view'=>'View security events and audit history','security.sessions'=>'Revoke sessions from security centre','email.delivery.view'=>'View account email delivery records',
        'security.impersonate'=>'Start read-only user troubleshooting sessions','roles.view'=>'View roles and permission histories',
        'roles.manage'=>'Create roles and manage permissions','roles.assign'=>'Assign roles to ordinary users','reports.moderate'=>'Review user reports',
        'content.moderate'=>'Moderate platform content','users.warn'=>'Issue user warnings','users.restrict'=>'Restrict ordinary users',
        'platform.read'=>'Open permitted platform pages','platform.sync'=>'Read and sync saved platform data','platform.reading'=>'Use reading activity features',
        'platform.support'=>'Contact support','platform.notifications'=>'Receive in-app notifications','platform.premium'=>'Use premium platform features',
        'platform.pro_plus'=>'Use the Ask Echo assistant included with EchoReader Pro Plus',
        'ai.usage'=>'View AI voice and assistant usage and spend','ai.manage'=>'Change AI settings, voices and budgets',
    ];
    $permissionInsert = $pdo->prepare('INSERT IGNORE INTO permissions (permission_key,description) VALUES (?,?)');
    foreach ($permissionCatalog as $key => $description) $permissionInsert->execute([$key,$description]);
    $configuredAdminEmail = strtolower(trim((string)($config['admin_email'] ?? '')));
    if ($configuredAdminEmail !== '') {
        $promote = $pdo->prepare("UPDATE users SET is_admin=1,is_super_admin=1,role='super_admin' WHERE LOWER(email)=? AND email_verified_at IS NOT NULL");
        $promote->execute([$configuredAdminEmail]);
        $rootUser=$pdo->prepare('SELECT id FROM users WHERE LOWER(email)=? AND email_verified_at IS NOT NULL');$rootUser->execute([$configuredAdminEmail]);$rootId=(int)$rootUser->fetchColumn();
        if($rootId>0){$pdo->prepare("DELETE ur FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? AND r.role_key<>'super_admin'")->execute([$rootId]);$rootRole=$pdo->prepare("INSERT IGNORE INTO user_roles (user_id,role_id) SELECT ?,id FROM roles WHERE role_key='super_admin'");$rootRole->execute([$rootId]);}
    }
    $pdo->exec("UPDATE users SET role=CASE WHEN is_super_admin=1 THEN 'super_admin' WHEN is_admin=1 THEN 'admin' WHEN echo_plus=1 THEN 'premium_user' ELSE 'standard_user' END
        WHERE NOT EXISTS (SELECT 1 FROM user_roles existing WHERE existing.user_id=users.id)");
    $pdo->exec("INSERT IGNORE INTO user_roles (user_id,role_id)
        SELECT u.id,r.id FROM users u JOIN roles r ON r.role_key=CASE WHEN u.is_super_admin=1 THEN 'super_admin' WHEN u.is_admin=1 THEN 'admin' WHEN u.echo_plus=1 THEN 'premium_user' ELSE 'standard_user' END
        WHERE NOT EXISTS (SELECT 1 FROM user_roles existing WHERE existing.user_id=u.id)");
    $migrationKey = 'rbac-support-notifications-v1';
    $checkSeed = $pdo->prepare('SELECT migration_key FROM platform_migrations WHERE migration_key=?');
    $checkSeed->execute([$migrationKey]);
    if (!$checkSeed->fetchColumn()) {
        $roleIds = $pdo->query('SELECT role_key,id FROM roles')->fetchAll(PDO::FETCH_KEY_PAIR);
        $allPermissions = array_keys($permissionCatalog);
        $adminPermissions = array_values(array_filter($allPermissions, static fn(string $p): bool => !in_array($p,['roles.manage','roles.assign','security.impersonate','platform.pro_plus'],true)));
        $moderatorPermissions = ['dashboard.view','support.view','support.respond','support.manage','support.notes','reports.moderate','content.moderate','users.warn','users.restrict'];
        $basePlatform=['platform.read','platform.sync','platform.reading','platform.support','platform.notifications'];
        $grants = ['super_admin'=>$allPermissions,'admin'=>$adminPermissions,'moderator'=>$moderatorPermissions,'premium_user'=>array_merge($basePlatform,['platform.premium']),'pro_plus_user'=>array_merge($basePlatform,['platform.premium','platform.pro_plus']),'standard_user'=>$basePlatform,'restricted_user'=>['platform.read','platform.notifications']];
        $grant = $pdo->prepare('INSERT IGNORE INTO role_permissions (role_id,permission_key) VALUES (?,?)');
        foreach ($grants as $roleKey=>$permissions) foreach ($permissions as $permission) $grant->execute([(int)$roleIds[$roleKey],$permission]);
        $pdo->prepare('INSERT INTO platform_migrations (migration_key) VALUES (?)')->execute([$migrationKey]);
    }
    $aiSeedKey = 'ai-usage-v1';
    $checkAiSeed = $pdo->prepare('SELECT migration_key FROM platform_migrations WHERE migration_key=?');
    $checkAiSeed->execute([$aiSeedKey]);
    if (!$checkAiSeed->fetchColumn()) {
        $aiRoleIds = $pdo->query('SELECT role_key,id FROM roles')->fetchAll(PDO::FETCH_KEY_PAIR);
        $aiGrant = $pdo->prepare('INSERT IGNORE INTO role_permissions (role_id,permission_key) VALUES (?,?)');
        $aiGrants = [
            'super_admin' => ['ai.usage','ai.manage'],
            'admin' => ['ai.usage','ai.manage'],
            'moderator' => ['ai.usage'],
        ];
        foreach ($aiGrants as $aiRoleKey => $aiPermissions) {
            if (!isset($aiRoleIds[$aiRoleKey])) continue;
            foreach ($aiPermissions as $aiPermission) $aiGrant->execute([(int)$aiRoleIds[$aiRoleKey],$aiPermission]);
        }
        $pdo->prepare('INSERT INTO platform_migrations (migration_key) VALUES (?)')->execute([$aiSeedKey]);
    }

    // A separate entitlement keeps existing Plus accounts out of the Pro Plus assistant.
    // This migration adds a role and grants; it never upgrades existing paid users.
    $proPlusSeedKey = 'ask-echo-pro-plus-v1';
    $checkProPlusSeed = $pdo->prepare('SELECT migration_key FROM platform_migrations WHERE migration_key=?');
    $checkProPlusSeed->execute([$proPlusSeedKey]);
    if (!$checkProPlusSeed->fetchColumn()) {
        $proPlusRoleIds = $pdo->query('SELECT role_key,id FROM roles')->fetchAll(PDO::FETCH_KEY_PAIR);
        $proPlusGrant = $pdo->prepare('INSERT IGNORE INTO role_permissions (role_id,permission_key) VALUES (?,?)');
        $proPlusPermissions = ['platform.read','platform.sync','platform.reading','platform.support','platform.notifications','platform.premium','platform.pro_plus'];
        foreach ($proPlusPermissions as $permission) {
            $proPlusGrant->execute([(int)$proPlusRoleIds['pro_plus_user'], $permission]);
        }
        // Super Admins can test the paid assistant; regular Admins are not upgraded.
        $proPlusGrant->execute([(int)$proPlusRoleIds['super_admin'], 'platform.pro_plus']);
        $pdo->prepare('INSERT IGNORE INTO platform_migrations (migration_key) VALUES (?)')->execute([$proPlusSeedKey]);
    }

    $activeUserId = (int)($_SESSION['user_id'] ?? 0);
    if ($activeUserId > 0) {
        $pdo->prepare('UPDATE users SET last_active_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$activeUserId]);
    }
    if (random_int(1, 500) === 1) {
        $pdo->exec('DELETE FROM request_metrics WHERE created_at < UTC_TIMESTAMP() - INTERVAL 180 DAY');
        $pdo->exec('DELETE FROM user_activity WHERE created_at < UTC_TIMESTAMP() - INTERVAL 365 DAY');
        // Administrative account history is retained independently of user account deletion.
    }
    $startedAt = (float)($_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true));
    register_shutdown_function(static function () use ($pdo, $startedAt, $activeUserId): void {
        $status = http_response_code() ?: 200;
        $lastError = error_get_last();
        if ($lastError && in_array($lastError['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
            $status = 500;
        }
        $route = substr(basename((string)($_SERVER['SCRIPT_NAME'] ?? 'api')), 0, 48);
        $action = preg_replace('/[^a-z0-9_-]/i', '', (string)($_GET['action'] ?? ''));
        if ($action !== '') {
            $route .= '.' . substr($action, 0, 24);
        }
        $duration = (int)min(4294967295, max(0, (microtime(true) - $startedAt) * 1000));
        try {
            $insert = $pdo->prepare('INSERT INTO request_metrics (route, status_code, duration_ms, user_id) VALUES (?, ?, ?, ?)');
            $insert->execute([$route, $status, $duration, $activeUserId > 0 ? $activeUserId : null]);
        } catch (Throwable $ignored) {
        }
    });
} catch (Throwable $error) {
    error_log('Echo Reader account service: ' . $error->getMessage());
    reply(['error' => 'Account services are temporarily unavailable. Please try again later.'], 503);
}
