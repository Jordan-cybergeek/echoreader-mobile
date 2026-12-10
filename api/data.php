<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
$userId = require_user_id();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if(!user_has_permission($userId,'platform.read'))reply(['error'=>'Your current access level does not allow library access.'],403);
    $query = $pdo->prepare('SELECT state_json FROM user_data WHERE user_id = ?');
    $query->execute([$userId]);
    $row = $query->fetch();
    $state = $row ? json_decode($row['state_json'], true) : null;
    reply(['state' => is_array($state) ? $state : null]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    reply(['error' => 'Method not allowed.'], 405);
}
if(!user_has_permission($userId,'platform.sync'))reply(['error'=>'Your current access level does not allow library changes.'],403);
require_same_origin();
$body = request_body();
$state = $body['state'] ?? null;
if (!is_array($state) || !isset($state['books']) || !is_array($state['books'])) {
    reply(['error' => 'The library data is invalid.'], 422);
}

try {
    $json = json_encode($state, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
    if (strlen($json) > 12 * 1024 * 1024) {
        reply(['error' => 'Your library is too large to sync. Remove a large imported book and try again.'], 413);
    }
    $save = $pdo->prepare('INSERT INTO user_data (user_id, state_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE state_json = VALUES(state_json), updated_at = CURRENT_TIMESTAMP');
    $save->execute([$userId, $json]);
    if (isset($state['name']) && is_string($state['name'])) {
        $name = trim($state['name']);
        if ($name !== '') {
            $length = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : strlen($name);
            if ($length <= 80) {
                $pdo->prepare('UPDATE users SET name = ? WHERE id = ?')->execute([$name, $userId]);
            }
        }
    }
    reply(['ok' => true]);
} catch (Throwable $error) {
    error_log('Echo Reader account data save failed: ' . $error->getMessage());
    reply(['error' => 'Your library could not sync right now. Please try again.'], 500);
}
