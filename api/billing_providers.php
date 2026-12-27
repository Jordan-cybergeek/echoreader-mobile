<?php
declare(strict_types=1);

/*
 * EchoReader billing provider interfaces.
 *
 * Each provider turns a signed provider message into one or more normalised
 * events. A normalised event is:
 *   provider, event_id, event_type, event_time, user_id (server resolved),
 *   product_id, plan_key, subscription_ref, transaction_id, amount_cents,
 *   currency, period_start, period_end, grace_until, cancel_at_period_end,
 *   app_account_token, platform_account_id, provider_customer_id,
 *   refund_id, reason
 *
 * No provider grants access without a verified signature and a provider check.
 * Credentials live only in public_html/.private/config.php under 'payments'.
 */

interface EchoBillingProvider
{
    public function name(): string;

    /** Verify the request and return a list of normalised events. Throws on any doubt. */
    public function verifyAndNormalize(array $headers, string $rawBody, array $payments): array;
}

function billing_header(array $headers, string $name): string
{
    $name = strtolower($name);
    foreach ($headers as $key => $value) {
        if (strtolower((string)$key) === $name) return trim((string)$value);
    }
    return '';
}

function billing_iso(?int $timestamp): ?string
{
    return $timestamp ? gmdate('Y-m-d H:i:s', $timestamp) : null;
}

function billing_fail(string $message): never
{
    throw new RuntimeException($message);
}

/* ------------------------------------------------------------------------- */
/* Mock provider: local tests and sandboxes only                             */
/* ------------------------------------------------------------------------- */

final class MockBillingProvider implements EchoBillingProvider
{
    public function name(): string
    {
        return 'mock';
    }

    public function verifyAndNormalize(array $headers, string $rawBody, array $payments): array
    {
        if (($payments['mode'] ?? 'disabled') !== 'test' || empty($payments['mock']['enabled'])) {
            billing_fail('Mock billing is not enabled.');
        }
        $secret = (string)($payments['mock']['secret'] ?? '');
        if ($secret === '') billing_fail('Mock billing secret is missing.');
        $signature = billing_header($headers, 'x-echo-signature');
        $expected = 'sha256=' . hash_hmac('sha256', $rawBody, $secret);
        if ($signature === '' || !hash_equals($expected, $signature)) {
            billing_fail('Signature was not valid.');
        }
        $decoded = json_decode($rawBody, true);
        if (!is_array($decoded)) billing_fail('Invalid mock payload.');
        $events = isset($decoded['event_id']) ? [$decoded] : $decoded;
        if (!is_array($events)) billing_fail('Invalid mock payload.');
        $out = [];
        foreach ($events as $event) {
            if (!is_array($event) || empty($event['event_id']) || empty($event['event_type'])) {
                billing_fail('Each mock event needs event_id and event_type.');
            }
            $event['provider'] = 'mock';
            $event['event_time'] = $event['event_time'] ?? subs_now();
            $out[] = $event;
        }
        return $out;
    }
}

/* ------------------------------------------------------------------------- */
/* Browser PWA: approved web payment gateway (signed webhook + API check)    */
/* ------------------------------------------------------------------------- */

final class WebGatewayProvider implements EchoBillingProvider
{
    public function name(): string
    {
        return 'web';
    }

    public function verifyAndNormalize(array $headers, string $rawBody, array $payments): array
    {
        $config = $payments['web'] ?? [];
        $secret = (string)($config['webhook_secret'] ?? '');
        $apiBase = rtrim((string)($config['api_base'] ?? ''), '/');
        $apiKey = (string)($config['api_key'] ?? '');
        if ($secret === '' || $apiBase === '' || $apiKey === '') {
            billing_fail('The web payment provider is not configured.');
        }
        $signature = billing_header($headers, 'x-echo-signature');
        $expected = 'sha256=' . hash_hmac('sha256', $rawBody, $secret);
        if ($signature === '' || !hash_equals($expected, $signature)) {
            billing_fail('Signature was not valid.');
        }
        $payload = json_decode($rawBody, true);
        if (!is_array($payload) || empty($payload['event_id']) || empty($payload['event_type'])) {
            billing_fail('Invalid web payment payload.');
        }
        // Ask the gateway directly. A webhook alone never grants access.
        $reference = rawurlencode((string)($payload['reference'] ?? $payload['transaction_id'] ?? ''));
        if ($reference === '') billing_fail('Payment reference is missing.');
        $response = billing_http('GET', $apiBase . '/transactions/' . $reference, ['Authorization: Bearer ' . $apiKey]);
        if ($response['status'] !== 200 || !is_array($response['body'])) {
            billing_fail('The web gateway could not verify this payment.');
        }
        $verified = $response['body'];
        if (strtolower((string)($verified['status'] ?? '')) !== 'success' && strtolower((string)($verified['status'] ?? '')) !== 'succeeded') {
            billing_fail('The web gateway says this payment is not successful.');
        }
        if ((string)($verified['id'] ?? '') !== (string)($payload['reference'] ?? $payload['transaction_id'] ?? '')) {
            billing_fail('The verified payment reference does not match.');
        }
        $meta = is_array($verified['metadata'] ?? null) ? $verified['metadata'] : [];
        $payload['amount_cents'] = (int)($verified['amount'] ?? 0);
        $payload['currency'] = strtoupper((string)($verified['currency'] ?? ''));
        $payload['user_id'] = (int)($meta['user_id'] ?? $payload['user_id'] ?? 0);
        $payload['product_id'] = (string)($meta['product_id'] ?? $payload['product_id'] ?? '');
        $payload['provider_customer_id'] = (string)($verified['customer'] ?? '');
        $payload['provider'] = 'web';
        $payload['event_time'] = $payload['event_time'] ?? subs_now();
        return [$payload];
    }
}

/* ------------------------------------------------------------------------- */
/* Google Play Billing (RTDN push + Android Publisher subscription check)    */
/* ------------------------------------------------------------------------- */

final class GooglePlayBillingProvider implements EchoBillingProvider
{
    public function name(): string
    {
        return 'google_play';
    }

    private function token(array $config): string
    {
        $keyJson = '';
        $keyFile = (string)($config['service_account_file'] ?? '');
        if ($keyFile !== '') {
            $path = preg_match('#^([a-z]+:|/|\\\\|[A-Za-z]:[/\\\\])#i', $keyFile)
                ? $keyFile
                : dirname(__DIR__) . '/.private/' . ltrim($keyFile, '/');
            if (is_file($path)) $keyJson = (string)@file_get_contents($path);
        }
        if ($keyJson === '' && !empty($config['service_account_json'])) $keyJson = (string)$config['service_account_json'];
        $key = $keyJson !== '' ? json_decode($keyJson, true) : null;
        if (!is_array($key) || empty($key['client_email']) || empty($key['private_key'])) {
            billing_fail('Google Play service account is not configured.');
        }
        $now = time();
        $b64 = static fn(string $v): string => rtrim(strtr(base64_encode($v), '+/', '-_'), '=');
        $tokenUri = (string)($key['token_uri'] ?? 'https://oauth2.googleapis.com/token');
        $header = $b64((string)json_encode(['alg' => 'RS256', 'typ' => 'JWT', 'kid' => (string)($key['private_key_id'] ?? '')]));
        $claim = $b64((string)json_encode([
            'iss' => (string)$key['client_email'],
            'scope' => 'https://www.googleapis.com/auth/androidpublisher',
            'aud' => $tokenUri, 'iat' => $now, 'exp' => $now + 3500,
        ]));
        $signature = '';
        if (!openssl_sign($header . '.' . $claim, $signature, (string)$key['private_key'], OPENSSL_ALGO_SHA256)) {
            billing_fail('Google service account signing failed.');
        }
        $response = billing_http('POST', $tokenUri, ['Content-Type: application/x-www-form-urlencoded'], http_build_query([
            'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            'assertion' => $header . '.' . $claim . '.' . $b64($signature),
        ]));
        if ($response['status'] !== 200 || empty($response['body']['access_token'])) {
            billing_fail('Google authorization failed.');
        }
        return (string)$response['body']['access_token'];
    }

    public function verifyAndNormalize(array $headers, string $rawBody, array $payments): array
    {
        $config = $payments['google_play'] ?? [];
        $package = (string)($config['package_name'] ?? '');
        $audience = (string)($config['webhook_audience'] ?? '');
        if ($package === '' || $audience === '') {
            billing_fail('Google Play billing is not configured.');
        }
        $authorization = billing_header($headers, 'authorization');
        if (!preg_match('/^Bearer\s+(\S+)$/i', $authorization, $m)) {
            billing_fail('Google authorization header is missing.');
        }
        // Google Pub/Sub push requests carry a Google-signed OIDC token for our audience.
        $info = billing_http('GET', 'https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode($m[1]), []);
        if ($info['status'] !== 200 || !is_array($info['body']) || ($info['body']['aud'] ?? '') !== $audience) {
            billing_fail('Google push token was not valid.');
        }
        $body = json_decode($rawBody, true);
        if (!is_array($body) || empty($body['message']['data'])) billing_fail('Invalid Google push payload.');
        $data = json_decode((string)base64_decode((string)$body['message']['data'], true), true);
        if (!is_array($data)) billing_fail('Invalid Google notification payload.');
        if (($data['packageName'] ?? '') !== $package) billing_fail('Google package name does not match.');
        $messageId = (string)($body['message']['messageId'] ?? '');
        if ($messageId === '') billing_fail('Google message id is missing.');

        $notification = $data['subscriptionNotification'] ?? null;
        $voided = $data['voidedPurchaseNotification'] ?? null;
        if (!is_array($notification) && !is_array($voided)) {
            // testNotification or other non-entitlement message: record and ignore.
            return [[
                'provider' => 'google_play', 'event_id' => $messageId, 'event_type' => 'ignored',
                'event_time' => subs_now(), 'ignored' => true,
            ]];
        }
        $purchaseToken = (string)($notification['purchaseToken'] ?? $voided['purchaseToken'] ?? '');
        if ($purchaseToken === '') billing_fail('Google purchase token is missing.');
        $event = $this->normalizeSubscription($this->subscriptionData($config, $purchaseToken), $purchaseToken, (string)($notification['subscriptionId'] ?? ''));
        $event['event_id'] = $messageId;
        $event['event_time'] = subs_now();
        if (is_array($voided)) {
            $event['event_type'] = ((int)($voided['refundType'] ?? 0) === 1 ? 'refund' : 'revocation');
            $event['cancel_at_period_end'] = 1;
            $event['refund_id'] = (string)($voided['orderId'] ?? $messageId);
        }
        $event['reason'] = 'Google Play notification ' . (int)($notification['notificationType'] ?? 0);
        return [$event];
    }

    /** Fetch a subscription from Google Play with the service account. */
    private function subscriptionData(array $config, string $purchaseToken): array
    {
        $package = (string)($config['package_name'] ?? '');
        if ($package === '') billing_fail('Google Play billing is not configured.');
        $accessToken = $this->token($config);
        $response = billing_http('GET',
            'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' . rawurlencode($package)
            . '/purchases/subscriptionsv2/tokens/' . rawurlencode($purchaseToken),
            ['Authorization: Bearer ' . $accessToken]);
        if ($response['status'] !== 200 || !is_array($response['body'])) {
            billing_fail('Google could not verify this subscription.');
        }
        return $response['body'];
    }

    /** Turn a Google subscription resource into one normalised event. */
    private function normalizeSubscription(array $sub, string $purchaseToken, string $fallbackProductId = ''): array
    {
        $line = is_array($sub['lineItems'][0] ?? null) ? $sub['lineItems'][0] : [];
        $productId = (string)($line['productId'] ?? $fallbackProductId);
        if ($productId === '') billing_fail('Google product id is missing.');
        $state = strtoupper((string)($sub['subscriptionState'] ?? ''));
        $map = [
            'SUBSCRIPTION_STATE_ACTIVE' => 'renewed',
            'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' => 'grace',
            'SUBSCRIPTION_STATE_ON_HOLD' => 'past_due',
            'SUBSCRIPTION_STATE_PAUSED' => 'grace',
            'SUBSCRIPTION_STATE_CANCELED' => 'canceled',
            'SUBSCRIPTION_STATE_EXPIRED' => 'expired',
            'SUBSCRIPTION_STATE_PENDING' => 'pending',
            'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED' => 'expired',
        ];
        $eventType = $map[$state] ?? '';
        if ($eventType === '') billing_fail('Google subscription state is unknown: ' . $state);
        $identifiers = is_array($sub['externalAccountIdentifiers'] ?? null) ? $sub['externalAccountIdentifiers'] : [];
        $accountToken = (string)($identifiers['obfuscatedExternalAccountId'] ?? '');
        $lineExpiry = (string)($line['expiryTime'] ?? '');
        $periodEnd = $lineExpiry !== '' ? gmdate('Y-m-d H:i:s', (int)strtotime($lineExpiry)) : null;
        $start = (string)($line['startTime'] ?? '');
        $grace = $state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
            ? gmdate('Y-m-d H:i:s', time() + 3 * 86400) : null;
        $amount = isset($line['price']) && is_array($line['price']) ? $line['price'] : [];
        $amountCents = isset($amount['units']) ? ((int)$amount['units'] * 100 + (int)round(((float)($amount['nanos'] ?? 0)) / 10000000)) : 0;
        // Auto-renew sits on the line item in subscriptionsv2. An active plan with
        // auto-renew on must not show a cancel flag in the app.
        $autoRenew = true;
        if (isset($line['autoRenewingPlan']) && is_array($line['autoRenewingPlan']) && array_key_exists('autoRenewEnabled', $line['autoRenewingPlan'])) {
            $autoRenew = (bool)$line['autoRenewingPlan']['autoRenewEnabled'];
        } elseif (isset($sub['autoRenewing'])) {
            $autoRenew = (bool)$sub['autoRenewing'];
        }
        return [
            'provider' => 'google_play',
            'event_id' => '',
            'event_type' => $eventType,
            'event_time' => subs_now(),
            'app_account_token' => $accountToken,
            'product_id' => $productId,
            'subscription_ref' => $purchaseToken,
            'transaction_id' => (string)($sub['latestOrderId'] ?? $purchaseToken),
            'amount_cents' => $amountCents,
            'currency' => strtoupper((string)($amount['currencyCode'] ?? 'USD')),
            'period_start' => $start !== '' ? gmdate('Y-m-d H:i:s', (int)strtotime($start)) : null,
            'period_end' => $periodEnd,
            'grace_until' => $grace,
            'cancel_at_period_end' => ($eventType === 'canceled' || !$autoRenew) ? 1 : 0,
            'platform_account_id' => $accountToken,
            'provider_customer_id' => (string)($identifiers['obfuscatedExternalProfileId'] ?? ''),
            'refund_id' => '',
            'reason' => 'Google Play subscription state ' . $state,
        ];
    }

    /**
     * Verify a purchase token the app received from Google Play and turn it
     * into a restore event for the signed-in reader. Throws on any doubt.
     */
    public function verifyPurchase(array $payments, string $purchaseToken, string $expectedAccountToken): array
    {
        $config = $payments['google_play'] ?? [];
        $purchaseToken = trim($purchaseToken);
        if ($purchaseToken === '' || strlen($purchaseToken) > 4096) billing_fail('Google purchase token is missing.');
        return $this->restoreEvent($this->subscriptionData($config, $purchaseToken), $purchaseToken, $expectedAccountToken);
    }

    /**
     * Turn a verified Google subscription into a restore event for one account.
     * Kept apart from the network call so the rules can be tested directly.
     */
    public function restoreEvent(array $sub, string $purchaseToken, string $expectedAccountToken): array
    {
        $event = $this->normalizeSubscription($sub, $purchaseToken);
        $accountToken = (string)($event['app_account_token'] ?? '');
        if ($expectedAccountToken === '' || $accountToken === '' || !hash_equals($expectedAccountToken, $accountToken)) {
            billing_fail('This Google Play purchase belongs to a different EchoReader account.');
        }
        $restoreTypes = ['renewed' => 'restored', 'grace' => 'grace', 'canceled' => 'canceled', 'past_due' => 'past_due'];
        $type = (string)($event['event_type'] ?? '');
        if (!isset($restoreTypes[$type])) billing_fail('This Google Play subscription is not active.');
        $event['event_type'] = $restoreTypes[$type];
        $event['event_time'] = subs_now();
        $event['reason'] = 'Google Play restore check';
        return $event;
    }
}

/* ------------------------------------------------------------------------- */
/* Apple App Store Server Notifications V2 (JWS)                             */
/* ------------------------------------------------------------------------- */

final class AppleBillingProvider implements EchoBillingProvider
{
    public function name(): string
    {
        return 'apple';
    }

    private function verifyJws(string $jws, array $config): array
    {
        $parts = explode('.', $jws);
        if (count($parts) !== 3) billing_fail('Apple payload is not a signed JWS.');
        [$headerB64, $payloadB64, $signatureB64] = $parts;
        $header = json_decode((string)base64_decode(strtr($headerB64, '-_', '+/'), true), true);
        if (!is_array($header) || ($header['alg'] ?? '') !== 'ES256' || !is_array($header['x5c'] ?? null)) {
            billing_fail('Apple JWS header is not valid.');
        }
        $pem = static function (string $der): string {
            return "-----BEGIN CERTIFICATE-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END CERTIFICATE-----\n";
        };
        $leafPem = $pem((string)$header['x5c'][0]);
        $intermediatePem = $pem((string)($header['x5c'][1] ?? ''));
        $rootPem = '';
        $rootFile = (string)($config['root_ca_file'] ?? '');
        if ($rootFile !== '') {
            $rootPath = preg_match('#^([a-z]+:|/|\\\\|[A-Za-z]:[/\\\\])#i', $rootFile)
                ? $rootFile : dirname(__DIR__) . '/.private/' . ltrim($rootFile, '/');
            if (is_file($rootPath)) $rootPem = (string)file_get_contents($rootPath);
        }
        if ($rootPem === '') billing_fail('Apple root certificate is not configured.');
        foreach ([$leafPem, $intermediatePem, $rootPem] as $certPem) {
            $info = openssl_x509_parse($certPem);
            if (!is_array($info)) billing_fail('Apple certificate could not be read.');
            if (isset($info['validTo_time_t']) && $info['validTo_time_t'] < time()) billing_fail('Apple certificate has expired.');
            if (isset($info['validFrom_time_t']) && $info['validFrom_time_t'] > time()) billing_fail('Apple certificate is not valid yet.');
        }
        if (!openssl_x509_verify($leafPem, openssl_pkey_get_public($intermediatePem))) {
            billing_fail('Apple leaf certificate is not signed by the chain.');
        }
        if (!openssl_x509_verify($intermediatePem, openssl_pkey_get_public($rootPem))) {
            billing_fail('Apple intermediate certificate is not signed by the Apple root.');
        }
        $signature = base64_decode(strtr($signatureB64, '-_', '+/'), true);
        $verified = openssl_verify($headerB64 . '.' . $payloadB64, (string)$signature, openssl_pkey_get_public($leafPem), OPENSSL_ALGO_SHA256);
        if ($verified !== 1) billing_fail('Apple JWS signature was not valid.');
        $payload = json_decode((string)base64_decode(strtr($payloadB64, '-_', '+/'), true), true);
        if (!is_array($payload)) billing_fail('Apple JWS payload is not valid.');
        return $payload;
    }

    public function verifyAndNormalize(array $headers, string $rawBody, array $payments): array
    {
        $config = $payments['apple'] ?? [];
        $bundle = (string)($config['bundle_id'] ?? '');
        $rootFile = (string)($config['root_ca_file'] ?? '');
        if ($bundle === '' || $rootFile === '') billing_fail('Apple billing is not configured.');
        $body = json_decode($rawBody, true);
        if (!is_array($body) || empty($body['signedPayload'])) billing_fail('Invalid Apple notification.');
        $notification = $this->verifyJws((string)$body['signedPayload'], $config);
        if (($notification['bundleId'] ?? '') !== $bundle) billing_fail('Apple bundle id does not match.');
        $expectedEnv = ($payments['mode'] ?? '') === 'live' ? 'Production' : 'Sandbox';
        if (($notification['data']['environment'] ?? '') !== $expectedEnv) billing_fail('Apple environment does not match this server.');
        $notificationType = (string)($notification['notificationType'] ?? '');
        $subtype = (string)($notification['subtype'] ?? '');
        $transaction = !empty($notification['data']['signedTransactionInfo'])
            ? $this->verifyJws((string)$notification['data']['signedTransactionInfo'], $config) : [];
        $renewal = !empty($notification['data']['signedRenewalInfo'])
            ? $this->verifyJws((string)$notification['data']['signedRenewalInfo'], $config) : [];
        if (!$transaction || ($transaction['bundleId'] ?? '') !== $bundle) billing_fail('Apple transaction info is missing or does not match.');
        $map = [
            'SUBSCRIBED' => 'activated',
            'DID_RENEW' => 'renewed',
            'OFFER_REDEEMED' => 'activated',
            'DID_CHANGE_RENEWAL_STATUS' => $subtype === 'AUTO_RENEW_DISABLED' ? 'canceled' : 'renewed',
            'DID_CHANGE_RENEWAL_PREF' => $subtype === 'DOWNGRADE' ? 'downgraded' : 'upgraded',
            'DID_FAIL_TO_RENEW' => $subtype === 'GRACE_PERIOD' ? 'grace' : 'past_due',
            'GRACE_PERIOD_EXPIRED' => 'past_due',
            'EXPIRED' => 'expired',
            'REFUND' => 'refund',
            'REVOKE' => 'revocation',
        ];
        $eventType = $map[$notificationType] ?? '';
        if ($eventType === '') {
            return [[
                'provider' => 'apple', 'event_id' => (string)($notification['notificationUUID'] ?? ''),
                'event_type' => 'ignored', 'event_time' => subs_now(), 'ignored' => true,
            ]];
        }
        $eventId = (string)($notification['notificationUUID'] ?? '');
        if ($eventId === '') billing_fail('Apple notification id is missing.');
        $expires = isset($transaction['expiresDate']) ? (int)($transaction['expiresDate'] / 1000) : null;
        $purchase = isset($transaction['purchaseDate']) ? (int)($transaction['purchaseDate'] / 1000) : null;
        $revocation = isset($transaction['revocationDate']) ? (int)($transaction['revocationDate'] / 1000) : null;
        $grace = !empty($renewal['gracePeriodExpiresDate']) ? (int)($renewal['gracePeriodExpiresDate'] / 1000) : null;
        $priceMilli = (int)($transaction['price'] ?? 0);
        return [[
            'provider' => 'apple',
            'event_id' => $eventId,
            'event_type' => $eventType,
            'event_time' => billing_iso((int)strtotime((string)($notification['signedDate'] ?? 'now'))) ? gmdate('Y-m-d H:i:s', (int)($notification['signedDate'] / 1000)) : subs_now(),
            'app_account_token' => (string)($transaction['appAccountToken'] ?? ''),
            'product_id' => (string)($transaction['productId'] ?? ''),
            'subscription_ref' => (string)($transaction['originalTransactionId'] ?? ''),
            'transaction_id' => (string)($transaction['transactionId'] ?? ''),
            'amount_cents' => (int)round($priceMilli / 10),
            'currency' => strtoupper((string)($transaction['currency'] ?? 'USD')),
            'period_start' => billing_iso($purchase),
            'period_end' => billing_iso($expires),
            'grace_until' => billing_iso($grace),
            'cancel_at_period_end' => ((int)($renewal['autoRenewStatus'] ?? 1) === 0) ? 1 : 0,
            'platform_account_id' => (string)($transaction['appAccountToken'] ?? ''),
            'refund_id' => $revocation ? 'apple-rev-' . (string)($transaction['transactionId'] ?? $eventId) : '',
            'reason' => $notificationType . ($subtype !== '' ? '/' . $subtype : ''),
        ]];
    }
}

function billing_provider(string $name): ?EchoBillingProvider
{
    return match ($name) {
        'mock' => new MockBillingProvider(),
        'web' => new WebGatewayProvider(),
        'google_play' => new GooglePlayBillingProvider(),
        'apple' => new AppleBillingProvider(),
        default => null,
    };
}

/** Small HTTP helper for provider verification calls. */
function billing_http(string $method, string $url, array $headers, ?string $body = null): array
{
    $payload = $body ?? '';
    $headers = array_merge($headers, ['Accept: application/json']);
    if ($body !== null && !in_array('Content-Type: application/json', $headers, true)) {
        $headers[] = 'Content-Type: application/json';
    }
    if (function_exists('curl_init')) {
        $handle = curl_init($url);
        curl_setopt_array($handle, [
            CURLOPT_CUSTOMREQUEST => strtoupper($method),
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 25,
        ]);
        if (strtoupper($method) !== 'GET') curl_setopt($handle, CURLOPT_POSTFIELDS, $payload);
        $raw = curl_exec($handle);
        $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        curl_close($handle);
        return ['status' => $status, 'body' => json_decode((string)$raw, true), 'raw' => (string)$raw];
    }
    $context = stream_context_create(['http' => [
        'method' => strtoupper($method),
        'header' => implode("\r\n", $headers),
        'content' => $payload,
        'timeout' => 25,
        'ignore_errors' => true,
    ]]);
    $raw = @file_get_contents($url, false, $context);
    $status = 0;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', (string)$line, $match)) $status = (int)$match[1];
    }
    return ['status' => $status, 'body' => json_decode((string)$raw, true), 'raw' => (string)($raw === false ? '' : $raw)];
}
