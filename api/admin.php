<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
$adminId = require_user_id();
$requestedAction=(string)($_GET['action']??'overview');
$adminQuery = $pdo->prepare('SELECT id FROM users WHERE id = ?');
$adminQuery->execute([$adminId]);
$admin = $adminQuery->fetch();
if (!$admin || !user_has_permission($adminId,$requestedAction==='set_echo_plus'?'users.edit':'analytics.view')) reply(['error' => 'You do not have permission to access this dashboard operation.'], 403);
function admin_short_text(string $value, int $length): string
{
    return function_exists('mb_substr') ? mb_substr($value, 0, $length) : substr($value, 0, $length);
}

$action = $requestedAction;
if ($action === 'overview' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    $metricsQuery = $pdo->query("SELECT
        COUNT(*) AS requests_24h,
        COALESCE(AVG(duration_ms), 0) AS average_ms,
        COALESCE(SUM(status_code >= 500), 0) AS server_errors_24h,
        COALESCE(SUM(status_code >= 400), 0) AS errors_24h
        FROM request_metrics WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR");
    $performance = $metricsQuery->fetch();
    $samplesQuery = $pdo->query('SELECT duration_ms FROM request_metrics WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR ORDER BY created_at DESC LIMIT 5000');
    $latencies = array_map('intval', $samplesQuery->fetchAll(PDO::FETCH_COLUMN));
    sort($latencies);
    $p95 = $latencies ? $latencies[(int)floor((count($latencies) - 1) * 0.95)] : 0;
    $performance = [
        'requests_24h' => (int)$performance['requests_24h'],
        'average_ms' => (int)round((float)$performance['average_ms']),
        'p95_ms' => $p95,
        'server_errors_24h' => (int)$performance['server_errors_24h'],
        'errors_24h' => (int)$performance['errors_24h'],
    ];

    $counts = $pdo->query("SELECT
        COUNT(*) AS total_users,
        COALESCE(SUM(last_active_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR), 0) AS active_today,
        COALESCE(SUM(last_active_at >= UTC_TIMESTAMP() - INTERVAL 7 DAY), 0) AS active_week,
        COALESCE(SUM(echo_plus = 1), 0) AS echo_plus,
        COALESCE(SUM(created_at >= UTC_TIMESTAMP() - INTERVAL 7 DAY), 0) AS new_this_week
        FROM users")->fetch();

    $days = [];
    $today = new DateTimeImmutable('today', new DateTimeZone('UTC'));
    for ($i = 13; $i >= 0; $i--) {
        $key = $today->modify('-' . $i . ' days')->format('Y-m-d');
        $days[$key] = ['day' => $key, 'active_users' => 0, 'new_users' => 0, 'requests' => 0, 'average_ms' => 0];
    }
    $dailyActivity = $pdo->query("SELECT DATE(created_at) AS day, COUNT(DISTINCT user_id) AS active_users
        FROM user_activity WHERE created_at >= UTC_DATE() - INTERVAL 13 DAY GROUP BY DATE(created_at)")->fetchAll();
    foreach ($dailyActivity as $entry) {
        $key = (string)$entry['day'];
        if (isset($days[$key])) $days[$key]['active_users'] = (int)$entry['active_users'];
    }
    $dailyUsers = $pdo->query("SELECT DATE(created_at) AS day, COUNT(*) AS new_users
        FROM users WHERE created_at >= UTC_DATE() - INTERVAL 13 DAY GROUP BY DATE(created_at)")->fetchAll();
    foreach ($dailyUsers as $entry) {
        $key = (string)$entry['day'];
        if (isset($days[$key])) $days[$key]['new_users'] = (int)$entry['new_users'];
    }
    $dailyRequests = $pdo->query("SELECT DATE(created_at) AS day, COUNT(*) AS requests, COALESCE(AVG(duration_ms), 0) AS average_ms
        FROM request_metrics WHERE created_at >= UTC_DATE() - INTERVAL 13 DAY GROUP BY DATE(created_at)")->fetchAll();
    foreach ($dailyRequests as $entry) {
        $key = (string)$entry['day'];
        if (isset($days[$key])) {
            $days[$key]['requests'] = (int)$entry['requests'];
            $days[$key]['average_ms'] = (int)round((float)$entry['average_ms']);
        }
    }

    $library = ['books' => 0, 'uploaded' => 0, 'completed' => 0, 'in_progress' => 0, 'not_started' => 0];
    $libraryRows = $pdo->query('SELECT state_json FROM user_data')->fetchAll(PDO::FETCH_COLUMN);
    foreach ($libraryRows as $stateJson) {
        $savedState = json_decode((string)$stateJson, true);
        foreach (($savedState['books'] ?? []) as $book) {
            if (!is_array($book)) continue;
            $library['books']++;
            if (!empty($book['isUserBook']) || ($book['genre'] ?? '') === 'Imported book') $library['uploaded']++;
            $progress = max(0, min(100, (int)($book['progress'] ?? 0)));
            if ($progress >= 100) $library['completed']++;
            elseif ($progress > 0) $library['in_progress']++;
            else $library['not_started']++;
        }
    }

    $feed = [];
    if(user_has_permission($adminId,'users.view'))foreach ($pdo->query('SELECT id, name, created_at FROM users ORDER BY id DESC LIMIT 4')->fetchAll() as $entry) {
        $feed[] = ['type' => 'new_user', 'user_id' => (int)$entry['id'], 'name' => $entry['name'], 'detail' => 'joined Echo Reader', 'created_at' => $entry['created_at']];
    }
    if(user_has_permission($adminId,'users.view'))foreach ($pdo->query("SELECT a.user_id, u.name, a.event_type, a.book_title, a.created_at FROM user_activity a JOIN users u ON u.id = a.user_id WHERE a.event_type <> 'app_open' ORDER BY a.id DESC LIMIT 5")->fetchAll() as $entry) {
        $verb = $entry['event_type'] === 'listen_started' ? 'started listening to' : 'opened';
        $feed[] = ['type' => 'activity', 'user_id' => (int)$entry['user_id'], 'name' => $entry['name'], 'detail' => $verb . ' ' . (string)$entry['book_title'], 'created_at' => $entry['created_at']];
    }
    if(user_has_permission($adminId,'support.view'))foreach ($pdo->query("SELECT m.user_id, u.name, m.created_at FROM messages m JOIN users u ON u.id = m.user_id WHERE m.sender_is_admin = 0 AND m.read_by_admin_at IS NULL ORDER BY m.id DESC LIMIT 5")->fetchAll() as $entry) {
        $feed[] = ['type' => 'support', 'user_id' => (int)$entry['user_id'], 'name' => $entry['name'], 'detail' => 'sent a support message', 'created_at' => $entry['created_at']];
    }
    if(user_has_permission($adminId,'users.edit'))foreach ($pdo->query("SELECT a.target_user_id AS user_id, u.name, a.details, a.created_at FROM admin_audit a LEFT JOIN users u ON u.id = a.target_user_id WHERE a.action = 'echo_plus_updated' ORDER BY a.id DESC LIMIT 3")->fetchAll() as $entry) {
        $feed[] = ['type' => 'membership', 'user_id' => (int)$entry['user_id'], 'name' => $entry['name'] ?? 'User', 'detail' => 'Echo Plus ' . (string)$entry['details'], 'created_at' => $entry['created_at']];
    }
    usort($feed, static fn(array $a, array $b): int => strcmp((string)$b['created_at'], (string)$a['created_at']));
    $feed = array_slice($feed, 0, 8);

    $page = max(1, min(10000, (int)($_GET['page'] ?? 1)));
    $pageSize = 100;
    $offset = ($page - 1) * $pageSize;
    $users = [];
    if(user_has_permission($adminId,'users.view')){
    $usersQuery = $pdo->prepare("SELECT
        u.id, u.name, u.email, u.is_admin, u.echo_plus, u.created_at, u.last_active_at, u.login_count,
        d.state_json,
        (SELECT COUNT(*) FROM user_activity a WHERE a.user_id = u.id AND a.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) AS activity_30d,
        (SELECT event_type FROM user_activity a WHERE a.user_id = u.id ORDER BY a.id DESC LIMIT 1) AS last_event,
        (SELECT book_title FROM user_activity a WHERE a.user_id = u.id AND a.event_type IN ('book_open', 'listen_started') ORDER BY a.id DESC LIMIT 1) AS last_book,
        (SELECT COUNT(*) FROM messages m WHERE m.user_id = u.id AND m.sender_is_admin = 0 AND m.read_by_admin_at IS NULL) AS unread_messages
        FROM users u LEFT JOIN user_data d ON d.user_id = u.id
        ORDER BY activity_30d DESC, u.last_active_at IS NULL, u.last_active_at DESC, u.id DESC LIMIT :limit OFFSET :offset");
    $usersQuery->bindValue(':limit', $pageSize, PDO::PARAM_INT);
    $usersQuery->bindValue(':offset', $offset, PDO::PARAM_INT);
    $usersQuery->execute();
    foreach ($usersQuery->fetchAll() as $row) {
        $saved = $row['state_json'] ? json_decode($row['state_json'], true) : [];
        $bookList = [];
        foreach (($saved['books'] ?? []) as $book) {
            if (!is_array($book)) {
                continue;
            }
            $bookList[] = [
                'title' => admin_short_text((string)($book['title'] ?? 'Untitled'), 255),
                'author' => admin_short_text((string)($book['author'] ?? ''), 160),
                'progress' => max(0, min(100, (int)($book['progress'] ?? 0))),
                'imported' => !empty($book['isUserBook']) || ($book['genre'] ?? '') === 'Imported book',
            ];
        }
        $users[] = [
            'id' => (int)$row['id'],
            'name' => $row['name'],
            'email' => $row['email'],
            'is_admin' => (bool)$row['is_admin'],
            'echo_plus' => (bool)$row['echo_plus'],
            'created_at' => $row['created_at'],
            'last_active_at' => $row['last_active_at'],
            'login_count' => (int)$row['login_count'],
            'activity_30d' => (int)$row['activity_30d'],
            'last_event' => $row['last_event'],
            'last_book' => $row['last_book'],
            'unread_messages' => (int)$row['unread_messages'],
            'books' => $bookList,
        ];
    }
    }
    reply([
        'counts' => array_map('intval', $counts),
        'performance' => $performance,
        'daily' => array_values($days),
        'library' => $library,
        'feed' => $feed,
        'users' => $users,
        'page' => $page,
        'page_size' => $pageSize,
        'pages' => max(1, (int)ceil((int)$counts['total_users'] / $pageSize)),
        'privacy' => 'Book titles and reading progress only. Book text and profile images are not sent to the dashboard.',
    ]);
}

if ($action === 'set_echo_plus' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    if(!user_has_permission($adminId,'users.edit'))reply(['error'=>'You do not have permission to change memberships.'],403);
    require_same_origin();
    $body = request_body();
    $targetId = (int)($body['user_id'] ?? 0);
    $enabled = filter_var($body['enabled'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    if ($targetId < 1 || $enabled === null) {
        reply(['error' => 'Invalid membership update.'], 422);
    }
    if ($targetId === $adminId) {
        reply(['error' => 'You cannot change your own Echo Plus status here.'], 422);
    }
    if(!user_is_super_admin($adminId)){ $targetCheck=$pdo->prepare('SELECT is_super_admin FROM users WHERE id=?');$targetCheck->execute([$targetId]);if((bool)$targetCheck->fetchColumn())reply(['error'=>'Only a Super Admin may modify a Super Admin account.'],403); }
    $update = $pdo->prepare('UPDATE users SET echo_plus = ? WHERE id = ?');
    $update->execute([$enabled ? 1 : 0, $targetId]);
    if ($update->rowCount() < 1) {
        $exists = $pdo->prepare('SELECT id FROM users WHERE id = ?');
        $exists->execute([$targetId]);
        if (!$exists->fetch()) {
            reply(['error' => 'User was not found.'], 404);
        }
    }
    record_admin_event($pdo,$adminId,'echo_plus_updated',$targetId,'membership updated',$enabled?'disabled':'enabled',$enabled?'enabled':'disabled');
    reply(['ok' => true, 'echo_plus' => $enabled]);
}

reply(['error' => 'Unknown administrator action.'], 404);
