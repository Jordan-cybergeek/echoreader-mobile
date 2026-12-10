<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

function google_local_or_https_url(string $url): bool
{
    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['fragment'])
        || isset($parts['query'])) {
        return false;
    }

    $scheme = strtolower((string)$parts['scheme']);
    $host = strtolower((string)$parts['host']);
    $isLocal = in_array($host, ['localhost', '127.0.0.1', '::1'], true);
    if ($scheme !== 'https' && !($scheme === 'http' && $isLocal)) {
        return false;
    }
    return true;
}

function google_callback_url(string $url): bool
{
    $path = (string)(parse_url($url, PHP_URL_PATH) ?? '');
    return preg_match('~(?:^|/)api/google_auth\.php$~D', $path) === 1;
}

function google_app_redirect(array $config, string $error = ''): never
{
    $appUrl = trim((string)($config['google_app_url'] ?? ''));
    if (!google_local_or_https_url($appUrl)) {
        header_remove('Content-Type');
        http_response_code(503);
        echo 'Google sign-in is unavailable. Check the private OAuth configuration.';
        exit;
    }

    $location = $appUrl;
    if ($error !== '') {
        $location .= '?' . http_build_query(['google_error' => $error], '', '&', PHP_QUERY_RFC3986);
    }
    header('Location: ' . $location, true, 303);
    exit;
}

function google_http_json(string $url, array $headers = [], ?string $postBody = null): array
{
    if (!function_exists('curl_init')) {
        throw new RuntimeException('The PHP cURL extension is required for Google sign-in.');
    }

    $handle = curl_init($url);
    if ($handle === false) {
        throw new RuntimeException('Could not initialize the Google sign-in request.');
    }
    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => $headers,
    ];
    if ($postBody !== null) {
        $options[CURLOPT_POST] = true;
        $options[CURLOPT_POSTFIELDS] = $postBody;
    }
    curl_setopt_array($handle, $options);
    $response = curl_exec($handle);
    $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $curlError = curl_error($handle);
    curl_close($handle);

    if (!is_string($response)) {
        throw new RuntimeException('Google sign-in request failed: ' . $curlError);
    }
    if ($status < 200 || $status >= 300) {
        throw new RuntimeException('Google sign-in endpoint returned HTTP ' . $status . '.');
    }
    $data = json_decode($response, true);
    if (!is_array($data)) {
        throw new RuntimeException('Google sign-in returned an invalid response.');
    }
    return $data;
}

function google_username(string $email): string
{
    $localPart = strtolower((string)strstr($email, '@', true));
    $stem = preg_replace('/[^a-z0-9_]/', '', $localPart) ?: 'reader';
    $stem = substr($stem, 0, 29);
    if (strlen($stem) < 3) {
        $stem = 'reader';
    }
    return $stem . '_' . bin2hex(random_bytes(4));
}

function google_sign_in_user(PDO $pdo, array $identity, array $config): void
{
    $subject = (string)$identity['sub'];
    $email = strtolower(trim((string)$identity['email']));
    $name = trim((string)($identity['name'] ?? ''));
    if ($name === '') {
        $name = (string)strstr($email, '@', true);
    }
    if (function_exists('mb_substr')) {
        $name = mb_substr($name, 0, 80, 'UTF-8');
    } else {
        $name = substr($name, 0, 80);
    }

    $pdo->beginTransaction();
    try {
        $bySubject = $pdo->prepare('SELECT id,google_subject,account_status FROM users WHERE google_subject=? FOR UPDATE');
        $bySubject->execute([$subject]);
        $user = $bySubject->fetch();
        if (!$user) {
            $byEmail = $pdo->prepare('SELECT id,google_subject,account_status FROM users WHERE email=? FOR UPDATE');
            $byEmail->execute([$email]);
            $user = $byEmail->fetch();
        }

        if ($user) {
            if ($user['account_status'] !== 'active') {
                throw new RuntimeException('This Echo Reader account is unavailable.');
            }
            if ($user['google_subject'] !== null && !hash_equals((string)$user['google_subject'], $subject)) {
                throw new RuntimeException('This email is already linked to a different Google account.');
            }
            $userId = (int)$user['id'];
            $link = $pdo->prepare('UPDATE users SET google_subject=?,email_verified_at=COALESCE(email_verified_at,UTC_TIMESTAMP()) WHERE id=?');
            $link->execute([$subject, $userId]);
        } else {
            $adminEmail = strtolower(trim((string)($config['admin_email'] ?? '')));
            $isAdmin = $adminEmail !== '' && hash_equals($adminEmail, $email);
            $role = $isAdmin ? 'super_admin' : 'standard_user';
            $passwordHash = password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT);
            $insert = $pdo->prepare(
                "INSERT INTO users (name,username,email,password_hash,is_admin,is_super_admin,role,account_status,email_verified_at,google_subject,login_count)
                 VALUES (?,?,?,?,?,?,?,'active',UTC_TIMESTAMP(),?,0)"
            );
            $insert->execute([
                $name,
                google_username($email),
                $email,
                $passwordHash,
                $isAdmin ? 1 : 0,
                $isAdmin ? 1 : 0,
                $role,
                $subject,
            ]);
            $userId = (int)$pdo->lastInsertId();
            $roleQuery = $pdo->prepare('SELECT id FROM roles WHERE role_key=?');
            $roleQuery->execute([$role]);
            $roleId = (int)$roleQuery->fetchColumn();
            if ($roleId < 1) {
                throw new RuntimeException('The default account role is not available.');
            }
            $assign = $pdo->prepare('INSERT INTO user_roles (user_id,role_id) VALUES (?,?)');
            $assign->execute([$userId, $roleId]);
        }

        $query = $pdo->prepare('SELECT id,name,username,email,is_admin,is_super_admin,role,echo_plus,account_status,force_password_reset,session_version FROM users WHERE id=?');
        $query->execute([$userId]);
        $account = $query->fetch();
        if (!$account || $account['account_status'] !== 'active') {
            throw new RuntimeException('This Echo Reader account is unavailable.');
        }

        $pdo->prepare('UPDATE users SET login_count=login_count+1,last_active_at=UTC_TIMESTAMP() WHERE id=?')->execute([$userId]);
        $pdo->prepare('INSERT INTO login_history (user_id,email_hash,succeeded,ip_hash,user_agent) VALUES (?,?,1,?,?)')
            ->execute([
                $userId,
                hash('sha256', $email),
                hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown')),
                substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
            ]);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    if (!session_regenerate_id(true)) {
        throw new RuntimeException('Could not renew the sign-in session.');
    }
    $_SESSION['user_id'] = $userId;
    $_SESSION['session_version'] = (int)$account['session_version'];
    if ((int)$account['force_password_reset'] === 1) {
        $_SESSION['password_reset_only'] = 1;
    } else {
        unset($_SESSION['password_reset_only']);
    }

    $sessionHash = hash('sha256', session_id());
    $session = $pdo->prepare(
        'INSERT INTO user_sessions (session_hash,user_id,user_agent,ip_hash,started_at,last_seen_at)
         VALUES (?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),user_agent=VALUES(user_agent),ip_hash=VALUES(ip_hash),revoked_at=NULL,last_seen_at=UTC_TIMESTAMP()'
    );
    $session->execute([
        $sessionHash,
        $userId,
        substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
        hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown')),
    ]);

}

$action = (string)($_GET['action'] ?? '');
if ($action === '') {
    $action = isset($_GET['code']) || isset($_GET['error']) || isset($_GET['state']) ? 'callback' : 'start';
}
if (!in_array($action, ['start', 'callback'], true)) {
    reply(['error' => 'Unknown Google sign-in action.'], 404);
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    reply(['error' => 'Method not allowed.'], 405);
}

$clientId = trim((string)($config['google_client_id'] ?? ''));
$clientSecret = trim((string)($config['google_client_secret'] ?? ''));
$redirectUri = trim((string)($config['google_redirect_uri'] ?? ''));
$appUrl = trim((string)($config['google_app_url'] ?? ''));
if ($clientId === '' || $clientSecret === ''
    || !google_local_or_https_url($redirectUri)
    || !google_callback_url($redirectUri)
    || !google_local_or_https_url($appUrl)) {
    google_app_redirect($config, 'not_configured');
}

if ($action === 'start') {
    $state = bin2hex(random_bytes(32));
    $verifier = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
    $_SESSION['google_oauth_state'] = $state;
    $_SESSION['google_oauth_verifier'] = $verifier;
    $_SESSION['google_oauth_created_at'] = time();

    $authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query([
        'client_id' => $clientId,
        'redirect_uri' => $redirectUri,
        'response_type' => 'code',
        'scope' => 'openid email profile',
        'state' => $state,
        'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        'code_challenge_method' => 'S256',
        'prompt' => 'select_account',
    ], '', '&', PHP_QUERY_RFC3986);
    header('Location: ' . $authorizationUrl, true, 302);
    exit;
}

$state = (string)($_GET['state'] ?? '');
$storedState = (string)($_SESSION['google_oauth_state'] ?? '');
$verifier = (string)($_SESSION['google_oauth_verifier'] ?? '');
$startedAt = (int)($_SESSION['google_oauth_created_at'] ?? 0);
unset($_SESSION['google_oauth_state'], $_SESSION['google_oauth_verifier'], $_SESSION['google_oauth_created_at']);
if ($state === '' || $storedState === '' || !hash_equals($storedState, $state)
    || $verifier === '' || $startedAt < time() - 600 || $startedAt > time()) {
    google_app_redirect($config, 'failed');
}
if (!empty($_GET['error'])) {
    google_app_redirect($config, 'cancelled');
}

$code = trim((string)($_GET['code'] ?? ''));
if ($code === '') {
    google_app_redirect($config, 'failed');
}

try {
    $token = google_http_json(
        'https://oauth2.googleapis.com/token',
        ['Content-Type: application/x-www-form-urlencoded', 'Accept: application/json'],
        http_build_query([
            'code' => $code,
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'redirect_uri' => $redirectUri,
            'grant_type' => 'authorization_code',
            'code_verifier' => $verifier,
        ], '', '&', PHP_QUERY_RFC3986)
    );
    $accessToken = (string)($token['access_token'] ?? '');
    if ($accessToken === '' || strcasecmp((string)($token['token_type'] ?? ''), 'Bearer') !== 0) {
        throw new RuntimeException('Google did not return a usable access token.');
    }

    $identity = google_http_json(
        'https://openidconnect.googleapis.com/v1/userinfo',
        ['Authorization: Bearer ' . $accessToken, 'Accept: application/json']
    );
    $email = strtolower(trim((string)($identity['email'] ?? '')));
    $subject = trim((string)($identity['sub'] ?? ''));
    $emailVerified = filter_var($identity['email_verified'] ?? false, FILTER_VALIDATE_BOOLEAN);
    if ($subject === '' || strlen($subject) > 255 || !filter_var($email, FILTER_VALIDATE_EMAIL)
        || strlen($email) > 254 || !$emailVerified) {
        throw new RuntimeException('Google did not provide a verified account email.');
    }

    google_sign_in_user($pdo, ['sub' => $subject, 'email' => $email, 'name' => (string)($identity['name'] ?? '')], $config);
    google_app_redirect($config);
} catch (Throwable $error) {
    error_log('Echo Reader Google sign-in failed: ' . $error->getMessage());
    google_app_redirect($config, 'failed');
}
