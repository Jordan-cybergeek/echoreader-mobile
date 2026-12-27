<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/*
 * Scheduled maintenance endpoint for hosts without a scheduler.
 *   GET /api/cron.php?task=billing_daily&key=<payments.cron_key>
 *
 * Add a daily cron job on Hostinger (hPanel -> Advanced -> Cron Jobs) that requests
 * this URL once a day. The key lives only in the private config file.
 */

$payments = subs_payments_config($config);
$expected = (string)($payments['cron_key'] ?? '');
$given = (string)($_GET['key'] ?? ($_SERVER['HTTP_X_CRON_KEY'] ?? ''));
if ($expected === '' || $given === '' || !hash_equals($expected, $given)) {
    reply(['error' => 'Not authorised.'], 403);
}
$task = strtolower(trim((string)($_GET['task'] ?? 'billing_daily')));
if ($task !== 'billing_daily' && $task !== 'reconcile') {
    reply(['error' => 'Unknown task.'], 404);
}
$result = subs_reconcile($pdo, 'cron');
// Close old alerts that are no longer failing.
$pdo->exec("UPDATE platform_alerts SET status='closed' WHERE status='open' AND alert_key LIKE 'billing_event_failed_%' AND created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY");
reply(['ok' => true, 'task' => $task, 'reconciliation' => $result['summary']]);
