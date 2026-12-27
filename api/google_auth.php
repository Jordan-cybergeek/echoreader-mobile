<?php
declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/google_oauth.php';
require_once __DIR__ . '/google_accounts.php';

header('Referrer-Policy: no-referrer');

function google_query_string(string $key): ?string
{
    if (!array_key_exists($key, $_GET) || !is_string($_GET[$key])) {
        return null;
    }
    return $_GET[$key];
}

function google_safe_app_url(array $config): ?string
{
    $url = $config['google_app_url'] ?? null;
    if (!is_string($url) || google_oauth_origin(trim($url)) === null) {
        return null;
    }
    return trim($url);
}

function google_app_redirect(array $config, string $error = '', bool $linked = false): never
{
    $appUrl = google_safe_app_url($config);
    if ($appUrl === null) {
        header_remove('Content-Type');
        http_response_code(503);
        echo 'Google sign-in is unavailable. Check the private OAuth configuration.';
        exit;
    }
    $location = $appUrl;
    if ($error !== '') {
        $location .= '?' . http_build_query(['google_error' => $error], '', '&', PHP_QUERY_RFC3986);
    } elseif ($linked) {
        $location .= '?google_linked=1#you';
    }
    header_remove('Content-Type');
    header('Location: ' . $location, true, 303);
    exit;
}

/** @return array<string,mixed> */
function google_http_json(string $url, array $headers = [], ?string $postBody = null): array
{
    $allowed = [
        'https://oauth2.googleapis.com/token',
        'https://openidconnect.googleapis.com/v1/userinfo',
    ];
    if (!in_array($url, $allowed, true) || !function_exists('curl_init')) {
        throw new GoogleOAuthException('failed');
    }

    $handle = curl_init($url);
    if ($handle === false) {
        throw new GoogleOAuthException('failed');
    }
    $body = '';
    $options = [
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_USERAGENT => 'EchoReader-OAuth/1.0',
        CURLOPT_WRITEFUNCTION => static function ($unused, string $chunk) use (&$body): int {
            if (strlen($body) + strlen($chunk) > 1024 * 1024) {
                return 0;
            }
            $body .= $chunk;
            return strlen($chunk);
        },
    ];
    if (defined('CURLOPT_PROTOCOLS') && defined('CURLPROTO_HTTPS')) {
        $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS;
    }
    if ($postBody !== null) {
        $options[CURLOPT_POST] = true;
        $options[CURLOPT_POSTFIELDS] = $postBody;
    }
    curl_setopt_array($handle, $options);
    $ok = curl_exec($handle);
    $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);

    if ($ok !== true || $status < 200 || $status >= 300 || $body === '') {
        throw new GoogleOAuthException('failed');
    }
    try {
        $data = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        throw new GoogleOAuthException('failed');
    }
    if (!is_array($data)) {
        throw new GoogleOAuthException('failed');
    }
    return $data;
}

function google_public_error(string $reason): string
{
    return in_array($reason, [
        'not_configured', 'cancelled', 'failed', 'account_link_required',
        'email_mismatch', 'account_unavailable',
    ], true) ? $reason : 'failed';
}

$rawAction = google_query_string('action');
if (array_key_exists('action', $_GET) && $rawAction === null) {
    reply(['error' => 'Unknown Google sign-in action.'], 404);
}
$action = $rawAction ?? '';
if ($action === '') {
    $action = array_key_exists('code', $_GET) || array_key_exists('error', $_GET) || array_key_exists('state', $_GET)
        ? 'callback' : 'start';
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    reply(['error' => 'Method not allowed.'], 405);
}
if (!in_array($action, ['start', 'callback', 'link', 'status'], true)) {
    reply(['error' => 'Unknown Google sign-in action.'], 404);
}

try {
    $settings = google_oauth_configuration($config);
} catch (GoogleOAuthException $error) {
    if ($action === 'status') {
        reply(['available' => false], 503);
    }
    google_app_redirect($config, 'not_configured');
}

if ($action === 'status') {
    reply(['available' => true]);
}

try {
    if ($action === 'start' || $action === 'link') {
        $linkUserId = $action === 'link' ? require_user_id() : null;
        $transaction = google_oauth_begin($_SESSION, time(), $linkUserId);
        $authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query([
            'client_id' => $settings['client_id'],
            'redirect_uri' => $settings['redirect_uri'],
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'state' => $transaction['state'],
            'code_challenge' => $transaction['code_challenge'],
            'code_challenge_method' => 'S256',
            'prompt' => 'select_account',
        ], '', '&', PHP_QUERY_RFC3986);
        header_remove('Content-Type');
        header('Location: ' . $authorizationUrl, true, 302);
        exit;
    }

    $transaction = google_oauth_consume($_SESSION, $_GET, time());
    if ($transaction['mode'] === 'link' && require_user_id() !== (int)$transaction['user_id']) {
        throw new GoogleOAuthException('failed');
    }
    $identity = google_oauth_exchange($settings, $transaction, 'google_http_json');
    $linkUserId = $transaction['mode'] === 'link' ? (int)$transaction['user_id'] : null;
    $account = google_account_resolve($pdo, $identity, $config, $linkUserId);
    google_account_start_session($pdo, $account);
    google_app_redirect($config, '', $linkUserId !== null);
} catch (GoogleOAuthException $error) {
    $reason = google_public_error($error->reason);
    error_log('Echo Reader Google OAuth rejected: ' . $reason);
    google_app_redirect($config, $reason);
} catch (Throwable $error) {
    error_log('Echo Reader Google OAuth failed: ' . get_class($error));
    google_app_redirect($config, 'failed');
}
