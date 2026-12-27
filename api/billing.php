<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/*
 * Billing webhook endpoint for every payment channel.
 *   POST /api/billing.php?provider=web|google_play|apple|mock
 *
 * Rules:
 *  - Verify the signature before anything else.
 *  - Store every event once (unique provider + event id).
 *  - Process events through subs_process_stored_event, which is idempotent.
 *  - Duplicate and out-of-order events never add or remove extra access.
 *  - Endpoint does nothing while payments are disabled.
 */

if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    reply(['error' => 'Method not allowed.'], 405);
}
$payments = subs_payments_config($config);
if ($payments['mode'] === 'disabled') {
    reply(['error' => 'Billing is not enabled.'], 404);
}
$providerName = strtolower(trim((string)($_GET['provider'] ?? '')));
if ($providerName === 'mock' && !($payments['mode'] === 'test' && !empty($payments['mock']['enabled']))) {
    reply(['error' => 'Unknown billing provider.'], 404);
}
$provider = billing_provider($providerName);
if (!$provider) {
    reply(['error' => 'Unknown billing provider.'], 404);
}

$rawBody = (string)file_get_contents('php://input');
if ($rawBody === '' || strlen($rawBody) > 512 * 1024) {
    reply(['error' => 'Empty or oversized billing payload.'], 400);
}
$headers = [];
if (function_exists('getallheaders')) {
    foreach ((array)getallheaders() as $key => $value) $headers[$key] = $value;
}
foreach ($_SERVER as $key => $value) {
    if (str_starts_with($key, 'HTTP_')) {
        $name = str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($key, 5)))));
        if (!isset($headers[$name])) $headers[$name] = $value;
    }
}

try {
    $events = $provider->verifyAndNormalize($headers, $rawBody, $payments);
} catch (Throwable $error) {
    // Keep a record of rejected requests for the security log, with no payload secrets.
    try {
        $rejectedId = 'rejected:' . substr(hash('sha256', $rawBody), 0, 48);
        $pdo->prepare("INSERT IGNORE INTO payment_events (provider,event_id,event_type,signature_valid,status,payload_hash,payload_json,error,attempts)
            VALUES (?,?,'rejected',0,'rejected',?,?,?,1)")
            ->execute([$providerName, $rejectedId, hash('sha256', $rawBody), '{}', substr($error->getMessage(), 0, 255)]);
    } catch (Throwable $ignored) {
    }
    error_log('Echo Reader billing rejected ' . $providerName . ': ' . $error->getMessage());
    reply(['error' => 'Billing request was not accepted.'], 401);
}

$results = [];
foreach ($events as $normalized) {
    $eventId = (string)($normalized['event_id'] ?? '');
    if ($eventId === '') continue;
    try {
        $stored = subs_store_event($pdo, $providerName, $eventId, (string)($normalized['event_type'] ?? ''), $rawBody, true, $normalized);
        if ($stored['duplicate']) {
            // Duplicate delivery: report OK so the provider stops retrying. Never process twice.
            $results[] = ['event_id' => $eventId, 'result' => 'duplicate', 'status' => $stored['status']];
            continue;
        }
        if (!empty($normalized['ignored']) || ($normalized['event_type'] ?? '') === 'ignored') {
            $pdo->prepare("UPDATE payment_events SET status='ignored', processed_at=UTC_TIMESTAMP() WHERE id=?")->execute([$stored['id']]);
            $results[] = ['event_id' => $eventId, 'result' => 'ignored'];
            continue;
        }
        $result = subs_process_stored_event($pdo, $stored['id']);
        $results[] = ['event_id' => $eventId, 'result' => $result['ok'] ? 'processed' : 'failed'];
    } catch (Throwable $error) {
        error_log('Echo Reader billing store failed: ' . $error->getMessage());
        $results[] = ['event_id' => $eventId, 'result' => 'error'];
    }
}

reply(['ok' => true, 'received' => count($results), 'results' => $results]);
