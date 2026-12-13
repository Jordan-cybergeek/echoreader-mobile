<?php
declare(strict_types=1);

require dirname(__DIR__) . '/api/google_oauth.php';

$checks = 0;
function check(bool $condition, string $message): void
{
    global $checks;
    $checks++;
    if (!$condition) throw new RuntimeException('Test failed: ' . $message);
}
function rejects(callable $action, string $message, ?string $reason = null): void
{
    try { $action(); }
    catch (Throwable $error) {
        check($reason === null || ($error instanceof GoogleOAuthException && $error->reason === $reason), $message . ' has the correct public error');
        return;
    }
    throw new RuntimeException('Test failed: ' . $message . ' was accepted');
}
function configuration(array $changes = []): array
{
    return array_replace([
        'google_client_id' => 'test-client.apps.googleusercontent.com',
        'google_client_secret' => 'test-only-secret-never-used-for-network',
        'google_redirect_uri' => 'http://127.0.0.1:5180/api/google_auth.php',
        'google_app_url' => 'http://127.0.0.1:5180/',
    ], $changes);
}
function signedInSession(int $userId = 0): array
{
    return $userId > 0 ? ['user_id' => $userId, 'other_data' => 'preserved'] : ['other_data' => 'preserved'];
}
function checkBadCallback(array $queryChange, string $message, int $elapsed = 30, ?callable $modify = null, string $reason = 'failed'): void
{
    $session = signedInSession();
    $transaction = google_oauth_begin($session, 10000);
    if ($modify !== null) $modify($session);
    $query = array_replace(['state' => $transaction['state'], 'code' => 'test-code'], $queryChange);
    rejects(function () use (&$session, $query, $elapsed) { google_oauth_consume($session, $query, 10000 + $elapsed); }, $message, $reason);
    check(!isset($session['google_oauth_transaction']), $message . ' consumes the attempted transaction');
    check($session['other_data'] === 'preserved', $message . ' preserves unrelated session data');
}

$settings = google_oauth_configuration(configuration());
check($settings['client_id'] === 'test-client.apps.googleusercontent.com', 'configuration maps the public client ID');
check($settings['redirect_uri'] === 'http://127.0.0.1:5180/api/google_auth.php', 'loopback development callback is accepted');
check($settings['app_url'] === 'http://127.0.0.1:5180/', 'configuration retains the same-origin app URL');
$production = google_oauth_configuration(configuration([
    'google_redirect_uri' => 'https://reader.example.test/api/google_auth.php',
    'google_app_url' => 'https://reader.example.test/',
]));
check(str_starts_with($production['redirect_uri'], 'https://'), 'production HTTPS configuration is accepted');
foreach ([
    ['google_client_id' => ''], ['google_client_secret' => ''],
    ['google_client_id' => 'your-client-id.apps.googleusercontent.com'],
    ['google_client_secret' => 'YOUR_CLIENT_SECRET'],
    ['google_redirect_uri' => 'http://reader.example.test/api/google_auth.php'],
    ['google_redirect_uri' => 'http://127.0.0.1:5180/not-the-callback.php'],
    ['google_redirect_uri' => 'http://127.0.0.1:5180/api/google_auth.php?next=elsewhere'],
    ['google_app_url' => 'http://127.0.0.1:5181/'],
    ['google_app_url' => 'http://localhost:5180/'],
    ['google_app_url' => 'https://127.0.0.1:5180/'],
    ['google_app_url' => 'https://user:password@reader.example.test/'],
    ['google_app_url' => "http://127.0.0.1:5180/\r\nX-Unsafe: true"],
    ['google_client_id' => ['not', 'a string']],
] as $i => $changes) {
    rejects(fn() => google_oauth_configuration(configuration($changes)), 'unsafe/missing configuration #' . $i);
}

$session = signedInSession();
$begin = google_oauth_begin($session, 10000);
check(isset($session['google_oauth_transaction']), 'OAuth transaction is stored on the server session');
check($begin['mode'] === 'signin' && $begin['user_id'] === 0 && $begin['created_at'] === 10000, 'sign-in transaction context is recorded');
check(is_string($begin['state']) && strlen($begin['state']) >= 32, 'state has sufficient random length');
check(preg_match('/^[A-Za-z0-9_-]{43,128}$/D', $begin['code_verifier']) === 1, 'PKCE verifier has the allowed alphabet and length');
$expectedChallenge = rtrim(strtr(base64_encode(hash('sha256', $begin['code_verifier'], true)), '+/', '-_'), '=');
check(hash_equals($expectedChallenge, $begin['code_challenge']), 'PKCE challenge is derived with SHA-256');
$other = [];
$second = google_oauth_begin($other, 10000);
check($begin['state'] !== $second['state'] && $begin['code_verifier'] !== $second['code_verifier'], 'each attempt uses independent state and PKCE randomness');
$consumed = google_oauth_consume($session, ['state' => $begin['state'], 'code' => 'test-authorization-code'], 10030);
check($consumed['code'] === 'test-authorization-code' && $consumed['code_verifier'] === $begin['code_verifier'], 'valid callback yields the code and original verifier');
check(!isset($session['google_oauth_transaction']) && $session['other_data'] === 'preserved', 'valid callback is single-use without clearing unrelated session data');
rejects(function () use (&$session, $begin) { google_oauth_consume($session, ['state' => $begin['state'], 'code' => 'same-code-again'], 10031); }, 'callback replay', 'failed');

checkBadCallback(['state' => 'incorrect-state'], 'wrong state');
checkBadCallback(['state' => ['invalid']], 'array-valued state');
checkBadCallback(['code' => ''], 'missing authorization code');
checkBadCallback(['code' => ['invalid']], 'array-valued authorization code');
checkBadCallback([], 'expired transaction', 601);
checkBadCallback([], 'future transaction', -1);
checkBadCallback([], 'changed initiating account', 30, function (&$value) { $value['user_id'] = 99; });
checkBadCallback([], 'missing verifier', 30, function (&$value) { unset($value['google_oauth_transaction']['code_verifier']); });
checkBadCallback(['error' => 'access_denied'], 'Google consent cancellation', 30, null, 'cancelled');
checkBadCallback(['state' => 'incorrect-state', 'error' => 'access_denied'], 'cancellation with incorrect state', 30, null, 'failed');

$linkSession = signedInSession(17);
$link = google_oauth_begin($linkSession, 20000, 17);
check($link['mode'] === 'link' && $link['user_id'] === 17, 'explicit linking is bound to the authenticated account');
$linked = google_oauth_consume($linkSession, ['state' => $link['state'], 'code' => 'link-code'], 20010);
check($linked['mode'] === 'link' && $linked['user_id'] === 17, 'link mode survives the valid callback');
$unauthed = signedInSession();
rejects(function () use (&$unauthed) { google_oauth_begin($unauthed, 10000, 17); }, 'linking without a signed-in account');
$wrongAccount = signedInSession(17);
rejects(function () use (&$wrongAccount) { google_oauth_begin($wrongAccount, 10000, 18); }, 'linking to a different account');

$claims = ['sub' => 'google-test-subject', 'email' => 'Reader@Example.test', 'email_verified' => true, 'name' => 'Test Reader'];
$identity = google_oauth_identity($claims);
check($identity['sub'] === 'google-test-subject' && $identity['email'] === 'reader@example.test', 'verified identity has a normalized email and stable Google subject');
check($identity['name'] === 'Test Reader', 'display name is available without trusting it as account identity');
check(google_oauth_identity(array_replace($claims, ['email_verified' => 'true']))['sub'] === 'google-test-subject', 'Google string true email verification is accepted');
foreach ([false, 'false', 1, '1', 'yes', [], null] as $value) {
    rejects(fn() => google_oauth_identity(array_replace($claims, ['email_verified' => $value])), 'unverified or ambiguous verification claim');
}
foreach ([['sub' => ''], ['sub' => str_repeat('x', 256)], ['sub' => []], ['email' => []], ['email' => 'invalid-email'], ['name' => []]] as $changes) {
    rejects(fn() => google_oauth_identity(array_replace($claims, $changes)), 'malformed identity claim');
}

$httpCalls = [];
$http = function (string $url, array $headers = [], ?string $postBody = null) use (&$httpCalls, $claims): array {
    $httpCalls[] = [$url, $headers, $postBody];
    if (count($httpCalls) === 1) {
        check($url === 'https://oauth2.googleapis.com/token', 'code exchange calls only the fixed Google token endpoint');
        parse_str((string)$postBody, $body);
        check($body['code'] === 'test-authorization-code' && $body['code_verifier'] !== '', 'authorization code and original PKCE verifier are exchanged');
        check($body['grant_type'] === 'authorization_code' && $body['redirect_uri'] === 'http://127.0.0.1:5180/api/google_auth.php', 'exchange binds the grant type and configured callback');
        check($body['client_id'] === 'test-client.apps.googleusercontent.com' && $body['client_secret'] === 'test-only-secret-never-used-for-network', 'client credentials are sent in the server-side token request');
        return ['access_token' => 'test-access-token', 'token_type' => 'Bearer'];
    }
    check($url === 'https://openidconnect.googleapis.com/v1/userinfo', 'identity is fetched from the fixed Google userinfo endpoint');
    check(in_array('Authorization: Bearer test-access-token', $headers, true) && $postBody === null, 'Google identity request uses the returned bearer token');
    return $claims;
};
$result = google_oauth_exchange($settings, $consumed, $http);
check($result['sub'] === 'google-test-subject' && count($httpCalls) === 2, 'successful server-side provider round-trip yields the verified Google identity');
foreach ([[], ['access_token' => '', 'token_type' => 'Bearer'], ['access_token' => [], 'token_type' => 'Bearer'], ['access_token' => 'test', 'token_type' => 'Other']] as $badToken) {
    $count = 0;
    rejects(function () use ($settings, $consumed, $badToken, &$count) {
        google_oauth_exchange($settings, $consumed, function () use ($badToken, &$count) { $count++; return $badToken; });
    }, 'unusable token response');
    check($count === 1, 'unusable token cannot trigger a userinfo call');
}
$count = 0;
rejects(function () use ($settings, $consumed, $claims, &$count) {
    google_oauth_exchange($settings, $consumed, function () use ($claims, &$count) {
        $count++;
        return $count === 1 ? ['access_token' => 'test-token', 'token_type' => 'Bearer'] : array_replace($claims, ['email_verified' => false]);
    });
}, 'unverified provider identity');
rejects(fn() => google_oauth_exchange($settings, $consumed, fn() => throw new RuntimeException('simulated provider failure')), 'provider network failure');

echo "Google OAuth tests passed ($checks checks): configuration/origin validation, PKCE, single-use state, expiry, account-bound linking, verified identity and mocked provider success/failure. No Google requests or database changes were made.\n";
