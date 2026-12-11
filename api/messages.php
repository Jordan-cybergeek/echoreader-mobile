<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
$userId = require_user_id();
$isAdmin = user_has_permission($userId,'support.view');
if(!$isAdmin&&!user_has_permission($userId,'platform.support'))reply(['error'=>'Your current access level does not allow support messages.'],403);

// The header bell checks only this account's unread messages. Unlike opening a
// conversation, this route must never change its read status.
if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['action'] ?? '') === 'unread') {
    $count = $pdo->prepare('SELECT COUNT(*) FROM messages WHERE user_id = ? AND sender_is_admin = 1 AND sender_id <> ? AND read_by_user_at IS NULL');
    $count->execute([$userId, $userId]);
    $query = $pdo->prepare('SELECT id, message_body, created_at FROM messages WHERE user_id = ? AND sender_is_admin = 1 AND sender_id <> ? AND read_by_user_at IS NULL ORDER BY id DESC LIMIT 50');
    $query->execute([$userId, $userId]);
    reply([
        'unread_count' => (int)$count->fetchColumn(),
        'messages' => array_map(static function (array $message): array {
            return [
                'id' => (int)$message['id'],
                'from' => 'support',
                'body' => $message['message_body'],
                'created_at' => $message['created_at'],
            ];
        }, $query->fetchAll()),
    ]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $threadUserId = $isAdmin ? max(0, (int)($_GET['user_id'] ?? 0)) : $userId;
    if ($threadUserId < 1) {
        reply(['error' => 'Choose a user conversation.'], 422);
    }
    if ($isAdmin) {
        $exists = $pdo->prepare('SELECT id FROM users WHERE id = ?');
        $exists->execute([$threadUserId]);
        if (!$exists->fetch()) {
            reply(['error' => 'User was not found.'], 404);
        }
        $read = $pdo->prepare('UPDATE messages SET read_by_admin_at = UTC_TIMESTAMP() WHERE user_id = ? AND sender_is_admin = 0 AND read_by_admin_at IS NULL');
    } else {
        $read = $pdo->prepare('UPDATE messages SET read_by_user_at = UTC_TIMESTAMP() WHERE user_id = ? AND sender_is_admin = 1 AND read_by_user_at IS NULL');
    }
    $read->execute([$threadUserId]);
    $query = $pdo->prepare('SELECT id, sender_id, sender_is_admin, message_body, created_at FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 300');
    $query->execute([$threadUserId]);
    $messages = array_reverse($query->fetchAll());
    reply(['messages' => array_map(static function (array $message) use ($userId): array {
        $fromSelf = (int)$message['sender_id'] === $userId;
        return [
            'id' => (int)$message['id'],
            'from' => $fromSelf ? 'you' : ((int)$message['sender_is_admin'] ? 'support' : 'user'),
            'body' => $message['message_body'],
            'created_at' => $message['created_at'],
        ];
    }, $messages)]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    reply(['error' => 'Method not allowed.'], 405);
}
$canRespond=user_has_permission($userId,'support.respond');
require_same_origin();
$body = request_body();
$threadUserId = $canRespond ? (int)($body['user_id'] ?? 0) : $userId;
$message = trim((string)($body['message'] ?? ''));
$messageLength = function_exists('mb_strlen') ? mb_strlen($message, 'UTF-8') : strlen($message);
if ($threadUserId < 1 || $messageLength < 1 || $messageLength > 2000) {
    reply(['error' => 'Messages must be between 1 and 2,000 characters.'], 422);
}
if ($canRespond && $threadUserId === $userId) {
    reply(['error' => 'Choose a different account for this conversation.'], 422);
}
if ($canRespond) {
    $exists = $pdo->prepare('SELECT id FROM users WHERE id = ?');
    $exists->execute([$threadUserId]);
    if (!$exists->fetch()) {
        reply(['error' => 'User was not found.'], 404);
    }
}
$insert = $pdo->prepare('INSERT INTO messages (user_id, sender_id, sender_is_admin, message_body) VALUES (?, ?, ?, ?)');
$insert->execute([$threadUserId, $userId, $canRespond ? 1 : 0, $message]);
if ($canRespond) {
    $pdo->prepare('INSERT INTO admin_audit (admin_id, action, target_user_id, details) VALUES (?, ?, ?, ?)')->execute([$userId, 'support_message_sent', $threadUserId, 'in_app']);
}
reply(['ok' => true, 'id' => (int)$pdo->lastInsertId()]);
