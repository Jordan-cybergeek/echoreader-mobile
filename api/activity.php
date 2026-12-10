<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
$userId = require_user_id();
if(!user_has_permission($userId,'platform.reading'))reply(['error'=>'Your current access level does not allow this activity.'],403);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    reply(['error' => 'Method not allowed.'], 405);
}
require_same_origin();
$body = request_body();
$allowed = ['app_open', 'book_open', 'listen_started'];
$event = (string)($body['event'] ?? '');
if (!in_array($event, $allowed, true)) {
    reply(['error' => 'Unknown activity event.'], 422);
}
$title = trim((string)($body['book_title'] ?? ''));
if ($event === 'app_open') {
    $title = '';
} elseif ($title === '' || strlen($title) > 255) {
    reply(['error' => 'Book title is required.'], 422);
}
$insert = $pdo->prepare('INSERT INTO user_activity (user_id, event_type, book_title) VALUES (?, ?, ?)');
$insert->execute([$userId, $event, $title === '' ? null : $title]);
reply(['ok' => true]);
