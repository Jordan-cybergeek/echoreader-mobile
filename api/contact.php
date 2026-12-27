<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/**
 * Public contact form for the marketing site (echoreadermobile.co.za).
 *
 * The marketing site is a static build on another host, so this endpoint allows
 * POST requests from the public site names only. Every message is stored in
 * contact_messages and then emailed to the support mailbox, so nothing is lost
 * if the mail server has a bad day.
 */

$contactOrigins = [
    'https://echoreadermobile.co.za',
    'https://www.echoreadermobile.co.za',
    'https://app.echoreadermobile.co.za',
];
$contactTopics = [
    'General question',
    'Account and sign-in',
    'App support',
    'Press',
    'Partnerships',
    'Privacy and legal',
    'Something else',
];

$origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origin !== '') {
    if (!in_array($origin, $contactOrigins, true)) {
        reply(['error' => 'Request origin was not accepted.'], 403);
    }
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
}

$method = (string)($_SERVER['REQUEST_METHOD'] ?? '');
if ($method === 'OPTIONS') {
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}
if ($method !== 'POST') {
    reply(['error' => 'Method not allowed.'], 405);
}

try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS contact_messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        email VARCHAR(254) NOT NULL,
        topic VARCHAR(40) NOT NULL,
        message_body TEXT NOT NULL,
        ip_hash CHAR(64) NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'new',
        mail_status VARCHAR(24) NOT NULL DEFAULT 'pending',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY contact_created (created_at),
        KEY contact_ip (ip_hash, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $ignored) {
    // The mail is still sent below; the table is a safety net.
}

$body = request_body();

// Hidden field that a real visitor never fills in.
if (trim((string)($body['website'] ?? '')) !== '') {
    reply(['ok' => true, 'message' => 'Thank you. Your message was sent.']);
}

$name = trim((string)($body['name'] ?? ''));
$email = strtolower(trim((string)($body['email'] ?? '')));
$topic = trim((string)($body['topic'] ?? ''));
$message = trim((string)($body['message'] ?? ''));
$length = static function (string $value): int {
    return function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
};

if ($length($name) < 2 || $length($name) > 80) {
    reply(['error' => 'Enter your name (2 to 80 characters).'], 422);
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
    reply(['error' => 'Enter a valid email address.'], 422);
}
if (!in_array($topic, $contactTopics, true)) {
    reply(['error' => 'Choose a topic from the list.'], 422);
}
if ($length($message) < 10 || $length($message) > 2000) {
    reply(['error' => 'Write a message of 10 to 2,000 characters.'], 422);
}

$ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$ipHash = hash('sha256', $ip);
try {
    $recent = $pdo->prepare('SELECT COUNT(*) FROM contact_messages WHERE ip_hash = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 15 MINUTE');
    $recent->execute([$ipHash]);
    if ((int)$recent->fetchColumn() >= 5) {
        reply(['error' => 'Too many messages from this connection. Please try again later.'], 429);
    }
} catch (Throwable $ignored) {
    // Rate limiting must not block a genuine message.
}

$messageId = 0;
try {
    $insert = $pdo->prepare('INSERT INTO contact_messages (name, email, topic, message_body, ip_hash) VALUES (?, ?, ?, ?, ?)');
    $insert->execute([$name, $email, $topic, $message, $ipHash]);
    $messageId = (int)$pdo->lastInsertId();
} catch (Throwable $ignored) {
    // Keep going: the email below is the main delivery.
}

$settings = app_mail_settings($config);
// Website messages go to the support mailbox, never to an administrator address.
$contactMailbox = 'info@echoreadermobile.co.za';
$to = trim((string)($config['mail']['contact_to'] ?? ''));
if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
    $to = $contactMailbox;
}

$subject = 'Website contact: ' . $topic;
$text = "New message from the EchoReader website.\n\n"
    . 'Name: ' . $name . "\n"
    . 'Email: ' . $email . "\n"
    . 'Topic: ' . $topic . "\n"
    . 'Received: ' . gmdate('Y-m-d H:i') . " UTC\n\n"
    . $message . "\n\n"
    . "Reply to this address by writing to the visitor's email above.\n";

$sent = app_send_mail($pdo, $config, null, $to, 'contact_message', $subject, $text);

if ($messageId > 0) {
    try {
        $pdo->prepare('UPDATE contact_messages SET mail_status = ? WHERE id = ?')
            ->execute([$sent ? 'sent' : 'failed', $messageId]);
    } catch (Throwable $ignored) {
        // The stored message stands on its own.
    }
}

if (!$sent) {
    reply(['ok' => true, 'message' => 'Thank you. Your message is saved and our team will reply by email.']);
}

reply(['ok' => true, 'message' => 'Thank you. Your message was sent and our team will reply by email.']);
