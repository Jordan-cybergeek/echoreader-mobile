<?php
declare(strict_types=1);

require_once __DIR__ . '/google_oauth.php';

/** Create a non-identifying username for a Google-created account. */
function google_account_username(string $email): string
{
    $local = (string)strstr($email, '@', true);
    $stem = strtolower((string)preg_replace('/[^a-z0-9_]/i', '', $local));
    $stem = substr($stem, 0, 22);
    if (strlen($stem) < 3) {
        $stem = 'reader';
    }
    return $stem . '_' . bin2hex(random_bytes(8));
}

/**
 * Resolve a verified Google identity to an Echo Reader account.
 *
 * Existing password accounts are deliberately never joined by matching email.
 * Their owner must first sign in normally and use the explicit link action.
 */
function google_account_resolve(PDO $pdo, array $identity, array $config, ?int $linkUserId = null): array
{
    $normalized = google_oauth_identity([
        'sub' => $identity['sub'] ?? null,
        'email' => $identity['email'] ?? null,
        'email_verified' => true,
        'name' => $identity['name'] ?? '',
    ]);
    $subject = $normalized['sub'];
    $email = $normalized['email'];
    $name = $normalized['name'];

    if ($linkUserId !== null && $linkUserId < 1) {
        throw new GoogleOAuthException('failed');
    }

    $pdo->beginTransaction();
    try {
        $bySubject = $pdo->prepare(
            'SELECT id,email,google_subject,account_status,email_verified_at,force_password_reset,session_version '
            . 'FROM users WHERE google_subject=? LIMIT 1 FOR UPDATE'
        );
        $bySubject->execute([$subject]);
        $subjectAccount = $bySubject->fetch();

        if ($linkUserId !== null) {
            $targetQuery = $pdo->prepare(
                'SELECT id,email,google_subject,account_status,email_verified_at,force_password_reset,session_version '
                . 'FROM users WHERE id=? LIMIT 1 FOR UPDATE'
            );
            $targetQuery->execute([$linkUserId]);
            $target = $targetQuery->fetch();
            if (!$target || $target['account_status'] !== 'active') {
                throw new GoogleOAuthException('account_unavailable');
            }
            if ($target['email_verified_at'] === null || (int)$target['force_password_reset'] === 1) {
                throw new GoogleOAuthException('account_unavailable');
            }
            if (!hash_equals(strtolower((string)$target['email']), $email)) {
                throw new GoogleOAuthException('email_mismatch');
            }
            if ($subjectAccount && (int)$subjectAccount['id'] !== $linkUserId) {
                throw new GoogleOAuthException('account_link_required');
            }
            $currentSubject = $target['google_subject'];
            if ($currentSubject !== null && !hash_equals((string)$currentSubject, $subject)) {
                throw new GoogleOAuthException('account_link_required');
            }
            if ($currentSubject === null) {
                $link = $pdo->prepare('UPDATE users SET google_subject=? WHERE id=? AND google_subject IS NULL');
                $link->execute([$subject, $linkUserId]);
                if ($link->rowCount() !== 1) {
                    throw new GoogleOAuthException('account_link_required');
                }
            }
            $userId = $linkUserId;
        } elseif ($subjectAccount) {
            if ($subjectAccount['account_status'] !== 'active') {
                throw new GoogleOAuthException('account_unavailable');
            }
            $userId = (int)$subjectAccount['id'];
        } else {
            $byEmail = $pdo->prepare(
                'SELECT id,google_subject,account_status FROM users WHERE email=? LIMIT 1 FOR UPDATE'
            );
            $byEmail->execute([$email]);
            if ($byEmail->fetch()) {
                throw new GoogleOAuthException('account_link_required');
            }

            // A configured administrator address is reserved for the verified,
            // password-authenticated account. Google-only signup cannot claim it.
            $configuredAdmin = $config['admin_email'] ?? '';
            $adminEmail = is_string($configuredAdmin) ? strtolower(trim($configuredAdmin)) : '';
            if ($adminEmail !== '' && hash_equals($adminEmail, $email)) {
                throw new GoogleOAuthException('account_link_required');
            }

            $roleQuery = $pdo->prepare('SELECT id FROM roles WHERE role_key=? LIMIT 1');
            $roleQuery->execute(['standard_user']);
            $roleId = (int)$roleQuery->fetchColumn();
            if ($roleId < 1) {
                throw new GoogleOAuthException('failed');
            }

            // This random hash is intentionally unusable as a password. The user
            // can add a password later only through Echo Reader's verified flow.
            $passwordHash = password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT);
            if (!is_string($passwordHash) || $passwordHash === '') {
                throw new GoogleOAuthException('failed');
            }
            $insert = $pdo->prepare(
                "INSERT INTO users (name,username,email,password_hash,is_admin,is_super_admin,role,account_status,email_verified_at,google_subject,login_count,terms_accepted_at,terms_version,privacy_acknowledged_at,privacy_version) "
                . "VALUES (?,?,?,?,0,0,'standard_user','active',UTC_TIMESTAMP(),?,0,UTC_TIMESTAMP(),'2026-12-13',UTC_TIMESTAMP(),'2026-12-13')"
            );
            $insert->execute([$name, google_account_username($email), $email, $passwordHash, $subject]);
            $userId = (int)$pdo->lastInsertId();
            if ($userId < 1) {
                throw new GoogleOAuthException('failed');
            }
            $assign = $pdo->prepare('INSERT INTO user_roles (user_id,role_id) VALUES (?,?)');
            $assign->execute([$userId, $roleId]);
        }

        $accountQuery = $pdo->prepare(
            'SELECT id,name,username,email,is_admin,is_super_admin,role,echo_plus,account_status,'
            . 'email_verified_at,google_subject,force_password_reset,session_version FROM users WHERE id=? LIMIT 1'
        );
        $accountQuery->execute([$userId]);
        $account = $accountQuery->fetch();
        if (!$account || $account['account_status'] !== 'active') {
            throw new GoogleOAuthException('account_unavailable');
        }

        $pdo->prepare('UPDATE users SET login_count=login_count+1,last_active_at=UTC_TIMESTAMP() WHERE id=?')
            ->execute([$userId]);
        $pdo->prepare(
            'INSERT INTO login_history (user_id,email_hash,succeeded,ip_hash,user_agent) VALUES (?,?,1,?,?)'
        )->execute([
            $userId,
            hash('sha256', $email),
            hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown')),
            substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
        ]);
        $pdo->commit();
        return $account;
    } catch (GoogleOAuthException $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        // Unique-key races and database details must not reveal another account.
        throw new GoogleOAuthException('failed');
    }
}

/**
 * Rotate the PHP session, register it in the database, then expose it to PHP.
 * If database registration fails, no authenticated session is left behind.
 */
function google_account_start_session(PDO $pdo, array $account): void
{
    $userId = (int)($account['id'] ?? 0);
    $sessionVersion = (int)($account['session_version'] ?? 0);
    if ($userId < 1 || $sessionVersion < 1 || ($account['account_status'] ?? '') !== 'active') {
        throw new GoogleOAuthException('account_unavailable');
    }
    if (session_status() !== PHP_SESSION_ACTIVE && !session_start()) {
        throw new GoogleOAuthException('failed');
    }

    $oldSessionHash = session_id() !== '' ? hash('sha256', session_id()) : null;
    $oldUserId = (int)($_SESSION['user_id'] ?? 0);

    // Never carry impersonation, OAuth state or stale account flags into the new login.
    $_SESSION = [];
    if (!session_regenerate_id(true)) {
        throw new GoogleOAuthException('failed');
    }
    $newSessionHash = hash('sha256', session_id());
    $agent = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    $ipHash = hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));

    $pdo->beginTransaction();
    try {
        $insert = $pdo->prepare(
            'INSERT INTO user_sessions (session_hash,user_id,user_agent,ip_hash,started_at,last_seen_at) '
            . 'VALUES (?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())'
        );
        $insert->execute([$newSessionHash, $userId, $agent, $ipHash]);
        if ($oldSessionHash !== null && $oldUserId > 0 && !hash_equals($oldSessionHash, $newSessionHash)) {
            $revoke = $pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE session_hash=? AND user_id=?');
            $revoke->execute([$oldSessionHash, $oldUserId]);
        }
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        $_SESSION = [];
        throw new GoogleOAuthException('failed');
    }

    $_SESSION['user_id'] = $userId;
    $_SESSION['session_version'] = $sessionVersion;
    if ((int)($account['force_password_reset'] ?? 0) === 1) {
        $_SESSION['password_reset_only'] = 1;
    }
}
