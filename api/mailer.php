<?php
declare(strict_types=1);

/**
 * Outgoing mail for Echo Reader.
 *
 * Two transports:
 *  - SMTP with a login (recommended). Set mail.smtp_host, smtp_port,
 *    smtp_secure, smtp_user and smtp_pass in .private/config.php.
 *  - PHP mail() fallback when no SMTP login is set.
 *
 * Every message is recorded in the email_delivery table so admins can see
 * the real result.
 */

function app_mail_settings(array $config): array
{
    $mail = is_array($config['mail'] ?? null) ? $config['mail'] : [];
    $from = trim((string)($mail['from'] ?? ($config['mail_from'] ?? '')));
    if ($from === '' || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
        $host = preg_replace('/[^a-z0-9.-]/i', '', (string)($_SERVER['SERVER_NAME'] ?? 'localhost'));
        $from = 'no-reply@' . ($host !== '' ? $host : 'localhost');
    }
    $secure = strtolower(trim((string)($mail['smtp_secure'] ?? 'ssl')));
    if (!in_array($secure, ['ssl', 'tls', 'none'], true)) {
        $secure = 'ssl';
    }
    return [
        'from' => $from,
        'from_name' => trim((string)($mail['from_name'] ?? '')) ?: 'Echo Reader',
        'host' => trim((string)($mail['smtp_host'] ?? '')),
        'port' => (int)($mail['smtp_port'] ?? 465),
        'secure' => $secure,
        'user' => (string)($mail['smtp_user'] ?? ''),
        'pass' => (string)($mail['smtp_pass'] ?? ''),
    ];
}

function app_mail_ready(array $settings): bool
{
    return $settings['host'] !== '' && $settings['user'] !== '' && $settings['pass'] !== '';
}

function app_mail_subject(string $subject): string
{
    return '=?UTF-8?B?' . base64_encode($subject) . '?=';
}

function app_mail_message(array $settings, string $to, string $subject, string $body): string
{
    $domain = substr(strrchr($settings['from'], '@') ?: '@localhost', 1);
    $headers = [
        'From: ' . $settings['from_name'] . ' <' . $settings['from'] . '>',
        'To: <' . $to . '>',
        'Subject: ' . app_mail_subject($subject),
        'Date: ' . date('r'),
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . $domain . '>',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
    ];
    $clean = str_replace(["\r\n", "\r"], "\n", $body);
    $lines = [];
    foreach (explode("\n", $clean) as $line) {
        $lines[] = (isset($line[0]) && $line[0] === '.') ? '.' . $line : $line;
    }
    return implode("\r\n", $headers) . "\r\n\r\n" . implode("\r\n", $lines);
}

/**
 * Send one message over an authenticated SMTP connection.
 * Returns true on a 2xx answer for the final dot.
 */
function app_mail_smtp(array $settings, string $to, string $subject, string $body, ?string &$error = null): bool
{
    $error = null;
    if (!app_mail_ready($settings)) {
        $error = 'SMTP settings are incomplete.';
        return false;
    }
    $remote = ($settings['secure'] === 'ssl' ? 'ssl://' : '') . $settings['host'] . ':' . $settings['port'];
    $context = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
    $socket = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $context);
    if (!$socket) {
        $error = 'Could not connect to the mail server: ' . ($errstr !== '' ? $errstr : 'connection refused');
        return false;
    }
    stream_set_timeout($socket, 15);

    $read = static function () use ($socket): string {
        $data = '';
        while (($line = fgets($socket, 2048)) !== false) {
            $data .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }
        return $data;
    };
    $talk = static function (string $command, array $accept = []) use ($socket, $read, &$error): bool {
        if ($command !== '') {
            fwrite($socket, $command . "\r\n");
        }
        $reply = $read();
        $code = (int)substr(ltrim($reply), 0, 3);
        if ($accept && !in_array($code, $accept, true)) {
            $error = 'Mail server answered: ' . trim(substr($reply, 0, 140));
            return false;
        }
        return true;
    };

    try {
        if (!$talk('', [220])) {
            fclose($socket);
            return false;
        }
        $host = (string)(gethostname() ?: 'echoreader');
        if (!$talk('EHLO ' . $host, [250])) {
            fclose($socket);
            return false;
        }
        if ($settings['secure'] === 'tls') {
            if (!$talk('STARTTLS', [220])) {
                fclose($socket);
                return false;
            }
            if (!@stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                $error = 'Could not start TLS with the mail server.';
                fclose($socket);
                return false;
            }
            if (!$talk('EHLO ' . $host, [250])) {
                fclose($socket);
                return false;
            }
        }
        if (!$talk('AUTH LOGIN', [334])) {
            fclose($socket);
            return false;
        }
        if (!$talk(base64_encode($settings['user']), [334])) {
            fclose($socket);
            return false;
        }
        if (!$talk(base64_encode($settings['pass']), [235])) {
            fclose($socket);
            return false;
        }
        if (!$talk('MAIL FROM:<' . $settings['from'] . '>', [250])) {
            fclose($socket);
            return false;
        }
        if (!$talk('RCPT TO:<' . $to . '>', [250, 251])) {
            fclose($socket);
            return false;
        }
        if (!$talk('DATA', [354])) {
            fclose($socket);
            return false;
        }
        $message = app_mail_message($settings, $to, $subject, $body);
        fwrite($socket, $message . "\r\n.\r\n");
        $reply = $read();
        $code = (int)substr(ltrim($reply), 0, 3);
        $talk('QUIT');
        fclose($socket);
        if ($code !== 250) {
            $error = 'Mail server rejected the message: ' . trim(substr($reply, 0, 140));
            return false;
        }
        return true;
    } catch (Throwable $failure) {
        $error = 'Mail transport failed.';
        if (is_resource($socket)) {
            fclose($socket);
        }
        return false;
    }
}

/**
 * Send a mail and record the result in email_delivery.
 */
function app_send_mail(PDO $pdo, array $config, ?int $userId, string $to, string $type, string $subject, string $body): bool
{
    $settings = app_mail_settings($config);
    $sent = false;
    $provider = 'php_mail';
    $failure = null;

    if (app_mail_ready($settings)) {
        $provider = 'smtp';
        $detail = null;
        try {
            $sent = app_mail_smtp($settings, $to, $subject, $body, $detail);
            if (!$sent) {
                $failure = $detail ?: 'The mail server did not accept the message.';
            }
        } catch (Throwable $error) {
            $failure = 'SMTP sending failed.';
        }
    } else {
        try {
            $headers = "From: {$settings['from_name']} <{$settings['from']}>\r\n"
                . "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n"
                . "Content-Transfer-Encoding: 8bit\r\n";
            $sent = @mail($to, app_mail_subject($subject), $body, $headers);
            if (!$sent) {
                $failure = 'PHP mail() did not accept the message. Add SMTP settings in .private/config.php.';
            }
        } catch (Throwable $error) {
            $failure = 'PHP mail() failed.';
        }
    }

    try {
        $log = $pdo->prepare('INSERT INTO email_delivery (user_id,email,message_type,status,provider,failure_detail) VALUES (?,?,?,?,?,?)');
        $log->execute([$userId, $to, $type, $sent ? 'accepted' : 'failed', $provider, $failure === null ? null : substr($failure, 0, 250)]);
    } catch (Throwable $ignored) {
        // Logging must never block a sign-up or a reset.
    }
    return $sent;
}
