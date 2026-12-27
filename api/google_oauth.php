<?php
declare(strict_types=1);

/** Pure Google OAuth helpers. This file opens no sessions or database connections. */
final class GoogleOAuthException extends RuntimeException
{
    public function __construct(public readonly string $reason, string $message = 'Google sign-in could not be completed.')
    {
        parent::__construct($message);
    }
}

function google_oauth_origin(string $url): ?string
{
    if ($url === '' || strlen($url) > 2048 || preg_match('/[\x00-\x20\x7f]/', $url)) {
        return null;
    }
    $parts = parse_url($url);
    if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])
        || isset($parts['user']) || isset($parts['pass'])
        || array_key_exists('query', $parts) || array_key_exists('fragment', $parts)) {
        return null;
    }
    $scheme = strtolower($parts['scheme']);
    $host = strtolower($parts['host']);
    $loopback = in_array(trim($host, '[]'), ['localhost', '127.0.0.1', '::1'], true);
    if ($scheme !== 'https' && !($scheme === 'http' && $loopback)) {
        return null;
    }
    $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);
    return $scheme . '://' . $host . ':' . $port;
}

function google_oauth_configuration(array $config): array
{
    $settings = [];
    foreach (['client_id', 'client_secret', 'redirect_uri', 'app_url'] as $key) {
        $raw = $config['google_' . $key] ?? null;
        if (!is_string($raw) || trim($raw) === '' || preg_match('/^(?:your[-_ ]|replace[-_ ]?|change[-_ ]?me|<)/i', trim($raw))) {
            throw new GoogleOAuthException('not_configured', 'Google sign-in has not been configured.');
        }
        $settings[$key] = trim($raw);
    }
    if (strlen($settings['client_id']) > 512
        || !preg_match('/\A[A-Za-z0-9_-]+\.apps\.googleusercontent\.com\z/D', $settings['client_id'])
        || strlen($settings['client_secret']) > 4096
        || preg_match('/[\x00-\x20\x7f]/', $settings['client_secret'])) {
        throw new GoogleOAuthException('not_configured', 'Google sign-in configuration is invalid.');
    }
    $origin = google_oauth_origin($settings['redirect_uri']);
    if ($origin === null || $origin !== google_oauth_origin($settings['app_url'])
        || !preg_match('~(?:^|/)api/google_auth\.php\z~D', (string)parse_url($settings['redirect_uri'], PHP_URL_PATH))) {
        throw new GoogleOAuthException('not_configured', 'The Google callback and reader must use the same origin.');
    }
    return $settings;
}

function google_oauth_session_user(array $session): int
{
    $value = $session['user_id'] ?? 0;
    if (is_int($value) && $value >= 0) {
        return $value;
    }
    if (is_string($value) && preg_match('/\A(?:0|[1-9][0-9]*)\z/D', $value)
        && strlen($value) <= strlen((string)PHP_INT_MAX)
        && (strlen($value) < strlen((string)PHP_INT_MAX) || strcmp($value, (string)PHP_INT_MAX) <= 0)) {
        return (int)$value;
    }
    throw new GoogleOAuthException('failed');
}

function google_oauth_begin(array &$session, int $now, ?int $linkUserId = null): array
{
    $userId = google_oauth_session_user($session);
    if ($now < 0 || ($linkUserId !== null && ($linkUserId < 1 || $linkUserId !== $userId))) {
        throw new GoogleOAuthException('failed');
    }
    $verifier = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
    $transaction = [
        'state' => bin2hex(random_bytes(32)),
        'code_verifier' => $verifier,
        'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        'created_at' => $now,
        'mode' => $linkUserId === null ? 'signin' : 'link',
        'user_id' => $userId,
    ];
    $session['google_oauth_transaction'] = $transaction;
    return $transaction;
}

function google_oauth_consume(array &$session, array $query, int $now): array
{
    $transaction = $session['google_oauth_transaction'] ?? null;
    // Every callback consumes its transaction, including invalid, cancelled and expired requests.
    unset($session['google_oauth_transaction']);
    $state = $query['state'] ?? null;
    if (!is_array($transaction) || !is_string($state) || strlen($state) !== 64
        || !isset($transaction['state']) || !is_string($transaction['state'])
        || !preg_match('/\A[a-f0-9]{64}\z/D', $transaction['state'])
        || !hash_equals($transaction['state'], $state)
        || !isset($transaction['created_at']) || !is_int($transaction['created_at'])
        || $transaction['created_at'] < $now - 600 || $transaction['created_at'] > $now
        || !isset($transaction['code_verifier']) || !is_string($transaction['code_verifier'])
        || !preg_match('/\A[A-Za-z0-9._~-]{43,128}\z/D', $transaction['code_verifier'])
        || !isset($transaction['user_id']) || !is_int($transaction['user_id'])
        || $transaction['user_id'] !== google_oauth_session_user($session)
        || !in_array($transaction['mode'] ?? null, ['signin', 'link'], true)
        || ($transaction['mode'] === 'link' && $transaction['user_id'] < 1)) {
        throw new GoogleOAuthException('failed');
    }
    if (array_key_exists('error', $query)) {
        if (!is_string($query['error']) || $query['error'] === '' || strlen($query['error']) > 255) {
            throw new GoogleOAuthException('failed');
        }
        throw new GoogleOAuthException('cancelled');
    }
    $code = $query['code'] ?? null;
    if (!is_string($code) || $code === '' || strlen($code) > 4096 || preg_match('/[\x00-\x20\x7f]/', $code)) {
        throw new GoogleOAuthException('failed');
    }
    return $transaction + ['code' => $code];
}

function google_oauth_identity(array $userinfo): array
{
    $subject = $userinfo['sub'] ?? null;
    $email = $userinfo['email'] ?? null;
    $verified = $userinfo['email_verified'] ?? null;
    if (!is_string($subject) || !preg_match('/\A[\x21-\x7e]{1,255}\z/D', $subject)
        || !is_string($email) || strlen($email) > 254 || trim($email) !== $email
        || !filter_var($email, FILTER_VALIDATE_EMAIL) || !in_array($verified, [true, 'true'], true)) {
        throw new GoogleOAuthException('failed', 'Google did not provide a verified identity.');
    }
    $name = $userinfo['name'] ?? '';
    if (!is_string($name) || strlen($name) > 4096 || !preg_match('//u', $name)) {
        throw new GoogleOAuthException('failed');
    }
    $name = trim((string)preg_replace('/[\x00-\x1f\x7f]/u', '', $name));
    if ($name === '') {
        $name = (string)strstr($email, '@', true);
    }
    // Count Unicode characters even when the optional mbstring extension is unavailable.
    preg_match_all('/./us', $name, $characters);
    $name = implode('', array_slice($characters[0], 0, 80));
    return ['sub' => $subject, 'email' => strtolower($email), 'name' => $name];
}

function google_oauth_exchange(array $settings, array $transaction, callable $http): array
{
    try {
        $code = $transaction['code'] ?? null;
        $verifier = $transaction['code_verifier'] ?? null;
        if (!is_string($code) || $code === '' || strlen($code) > 4096
            || !is_string($verifier) || !preg_match('/\A[A-Za-z0-9._~-]{43,128}\z/D', $verifier)) {
            throw new GoogleOAuthException('failed');
        }
        $token = $http(
            'https://oauth2.googleapis.com/token',
            ['Content-Type: application/x-www-form-urlencoded', 'Accept: application/json'],
            http_build_query([
                'code' => $code,
                'client_id' => $settings['client_id'],
                'client_secret' => $settings['client_secret'],
                'redirect_uri' => $settings['redirect_uri'],
                'grant_type' => 'authorization_code',
                'code_verifier' => $verifier,
            ], '', '&', PHP_QUERY_RFC3986)
        );
        $accessToken = is_array($token) ? ($token['access_token'] ?? null) : null;
        if (!is_string($accessToken) || $accessToken === '' || strlen($accessToken) > 8192
            || !preg_match('#\A[A-Za-z0-9._~+/=-]+\z#D', $accessToken)
            || !is_string($token['token_type'] ?? null) || strcasecmp($token['token_type'], 'Bearer') !== 0) {
            throw new GoogleOAuthException('failed');
        }
        // This uses Google's HTTPS userinfo response for the server-exchanged access token.
        // No unverified ID-token/JWT payload is read, trusted or stored by this flow.
        $userinfo = $http('https://openidconnect.googleapis.com/v1/userinfo', [
            'Authorization: Bearer ' . $accessToken,
            'Accept: application/json',
        ], null);
        if (!is_array($userinfo)) {
            throw new GoogleOAuthException('failed');
        }
        return google_oauth_identity($userinfo);
    } catch (GoogleOAuthException $error) {
        throw $error;
    } catch (Throwable $error) {
        // Do not copy transport messages or token contents into an outward-facing exception.
        throw new GoogleOAuthException('failed');
    }
}
