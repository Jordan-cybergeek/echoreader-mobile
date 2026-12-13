<?php
declare(strict_types=1);

require dirname(__DIR__) . '/api/google_accounts.php';

$sessionDirectory = dirname(__DIR__) . '/.tmp/google-account-session-tests';
if (!is_dir($sessionDirectory) && !mkdir($sessionDirectory, 0700, true) && !is_dir($sessionDirectory)) {
    throw new RuntimeException('Could not create the isolated session test directory.');
}
session_save_path($sessionDirectory);
session_name('echo_reader_google_account_test');
if (!session_start()) {
    throw new RuntimeException('Could not start the isolated test session.');
}

$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_USER_AGENT'] = 'EchoReader account test';

$checks = 0;
function account_check(bool $condition, string $message): void
{
    global $checks;
    $checks++;
    if (!$condition) {
        throw new RuntimeException('Test failed: ' . $message);
    }
}

function account_rejects(callable $operation, string $reason, string $message): void
{
    try {
        $operation();
    } catch (GoogleOAuthException $error) {
        account_check($error->reason === $reason, $message . ' returns ' . $reason);
        return;
    }
    throw new RuntimeException('Test failed: ' . $message . ' was accepted');
}

final class GoogleAccountFakeStatement extends PDOStatement
{
    private array $rows = [];
    private int $affected = 0;

    public function __construct(private GoogleAccountFakePDO $database, private string $sql)
    {
    }

    public function execute(?array $params = null): bool
    {
        [$this->rows, $this->affected] = $this->database->executeStatement($this->sql, $params ?? []);
        return true;
    }

    public function fetch(int $mode = PDO::FETCH_DEFAULT, int $cursorOrientation = PDO::FETCH_ORI_NEXT, int $cursorOffset = 0): mixed
    {
        return array_shift($this->rows) ?? false;
    }

    public function fetchColumn(int $column = 0): mixed
    {
        $row = $this->fetch();
        if ($row === false) return false;
        $values = array_values($row);
        return $values[$column] ?? false;
    }

    public function rowCount(): int
    {
        return $this->affected;
    }
}

final class GoogleAccountFakePDO extends PDO
{
    public array $users = [];
    public array $userRoles = [];
    public array $loginHistory = [];
    public array $sessions = [];
    public bool $failSessionInsert = false;
    private bool $transaction = false;
    private ?array $snapshot = null;
    private int $nextId = 1;
    private int $lastId = 0;

    public function __construct()
    {
    }

    public function addUser(array $changes = []): int
    {
        $id = (int)($changes['id'] ?? $this->nextId++);
        $this->nextId = max($this->nextId, $id + 1);
        $this->users[$id] = array_replace([
            'id' => $id,
            'name' => 'Existing Reader',
            'username' => 'existing_' . $id,
            'email' => 'reader' . $id . '@example.test',
            'password_hash' => 'existing-password-hash',
            'is_admin' => 0,
            'is_super_admin' => 0,
            'role' => 'standard_user',
            'echo_plus' => 0,
            'account_status' => 'active',
            'email_verified_at' => '2026-01-01 00:00:00',
            'google_subject' => null,
            'force_password_reset' => 0,
            'session_version' => 1,
            'login_count' => 0,
        ], $changes, ['id' => $id]);
        return $id;
    }

    public function beginTransaction(): bool
    {
        if ($this->transaction) return false;
        $this->snapshot = unserialize(serialize([
            $this->users, $this->userRoles, $this->loginHistory, $this->sessions,
            $this->nextId, $this->lastId,
        ]));
        $this->transaction = true;
        return true;
    }

    public function commit(): bool
    {
        if (!$this->transaction) return false;
        $this->transaction = false;
        $this->snapshot = null;
        return true;
    }

    public function rollBack(): bool
    {
        if (!$this->transaction || $this->snapshot === null) return false;
        [
            $this->users, $this->userRoles, $this->loginHistory, $this->sessions,
            $this->nextId, $this->lastId,
        ] = $this->snapshot;
        $this->transaction = false;
        $this->snapshot = null;
        return true;
    }

    public function inTransaction(): bool
    {
        return $this->transaction;
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return new GoogleAccountFakeStatement($this, preg_replace('/\s+/', ' ', trim($query)) ?? $query);
    }

    public function lastInsertId(?string $name = null): string|false
    {
        return (string)$this->lastId;
    }

    /** @return array{0:array<int,array<string,mixed>>,1:int} */
    public function executeStatement(string $sql, array $params): array
    {
        if (str_starts_with($sql, 'SELECT') && str_contains($sql, 'FROM users WHERE google_subject=?')) {
            $row = $this->findUser('google_subject', (string)$params[0]);
            return [$row === null ? [] : [$row], 0];
        }
        if (str_starts_with($sql, 'SELECT') && str_contains($sql, 'FROM users WHERE email=?')) {
            $row = $this->findUser('email', strtolower((string)$params[0]));
            return [$row === null ? [] : [$row], 0];
        }
        if (str_starts_with($sql, 'SELECT') && str_contains($sql, 'FROM users WHERE id=?')) {
            $row = $this->users[(int)$params[0]] ?? null;
            return [$row === null ? [] : [$row], 0];
        }
        if (str_starts_with($sql, 'UPDATE users SET google_subject=?')) {
            $id = (int)$params[1];
            if (!isset($this->users[$id]) || $this->users[$id]['google_subject'] !== null) return [[], 0];
            $this->users[$id]['google_subject'] = (string)$params[0];
            return [[], 1];
        }
        if (str_starts_with($sql, 'SELECT id FROM roles WHERE role_key=?')) {
            return [(string)$params[0] === 'standard_user' ? [['id' => 7]] : [], 0];
        }
        if (str_starts_with($sql, 'INSERT INTO users ')) {
            [$name, $username, $email, $passwordHash, $subject] = $params;
            $id = $this->addUser([
                'name' => $name,
                'username' => $username,
                'email' => strtolower((string)$email),
                'password_hash' => $passwordHash,
                'role' => 'standard_user',
                'email_verified_at' => 'UTC_TIMESTAMP()',
                'google_subject' => $subject,
                'login_count' => 0,
            ]);
            $this->lastId = $id;
            return [[], 1];
        }
        if (str_starts_with($sql, 'INSERT INTO user_roles ')) {
            $this->userRoles[] = ['user_id' => (int)$params[0], 'role_id' => (int)$params[1]];
            return [[], 1];
        }
        if (str_starts_with($sql, 'UPDATE users SET login_count=')) {
            $id = (int)$params[0];
            if (!isset($this->users[$id])) return [[], 0];
            $this->users[$id]['login_count']++;
            return [[], 1];
        }
        if (str_starts_with($sql, 'INSERT INTO login_history ')) {
            $this->loginHistory[] = $params;
            return [[], 1];
        }
        if (str_starts_with($sql, 'INSERT INTO user_sessions ')) {
            if ($this->failSessionInsert) throw new PDOException('simulated session insert failure');
            $this->sessions[(string)$params[0]] = [
                'session_hash' => (string)$params[0], 'user_id' => (int)$params[1],
                'user_agent' => (string)$params[2], 'ip_hash' => (string)$params[3], 'revoked_at' => null,
            ];
            return [[], 1];
        }
        if (str_starts_with($sql, 'UPDATE user_sessions SET revoked_at=')) {
            $hash = (string)$params[0];
            if (!isset($this->sessions[$hash]) || $this->sessions[$hash]['user_id'] !== (int)$params[1]) return [[], 0];
            $this->sessions[$hash]['revoked_at'] = 'UTC_TIMESTAMP()';
            return [[], 1];
        }
        throw new RuntimeException('Fake database received an unexpected statement: ' . $sql);
    }

    private function findUser(string $field, string $value): ?array
    {
        foreach ($this->users as $user) {
            $candidate = (string)($user[$field] ?? '');
            if ($field === 'email') $candidate = strtolower($candidate);
            if ($candidate === $value) return $user;
        }
        return null;
    }
}

function googleIdentity(string $subject, string $email, string $name = 'Test Reader'): array
{
    return ['sub' => $subject, 'email' => $email, 'name' => $name];
}

$new = new GoogleAccountFakePDO();
$created = google_account_resolve($new, googleIdentity('google-new', 'new@example.test'), ['admin_email' => 'owner@example.test']);
$newId = (int)$created['id'];
account_check($newId > 0 && count($new->users) === 1, 'new Google identity creates one account');
account_check($created['role'] === 'standard_user' && (int)$created['is_admin'] === 0 && (int)$created['is_super_admin'] === 0, 'new Google identity receives only the standard role');
account_check($created['google_subject'] === 'google-new' && $created['email'] === 'new@example.test', 'new account stores the stable subject and verified email');
account_check($new->userRoles === [['user_id' => $newId, 'role_id' => 7]], 'new account receives the standard role assignment');
account_check($new->users[$newId]['login_count'] === 1 && count($new->loginHistory) === 1, 'successful Google resolution records the login');

$existing = new GoogleAccountFakePDO();
$existingId = $existing->addUser(['email' => 'reader@example.test']);
account_rejects(
    fn() => google_account_resolve($existing, googleIdentity('google-claim', 'reader@example.test'), []),
    'account_link_required',
    'matching an existing email without an authenticated link'
);
account_check($existing->users[$existingId]['google_subject'] === null && count($existing->loginHistory) === 0, 'rejected email match leaves the account untouched');

$reserved = new GoogleAccountFakePDO();
account_rejects(
    fn() => google_account_resolve($reserved, googleIdentity('google-admin', 'owner@example.test'), ['admin_email' => 'Owner@Example.test']),
    'account_link_required',
    'Google-only signup with the configured administrator email'
);
account_check($reserved->users === [], 'reserved administrator rejection creates no account');

$link = new GoogleAccountFakePDO();
$linkId = $link->addUser(['email' => 'member@example.test', 'role' => 'premium_user', 'echo_plus' => 1]);
$originalPasswordHash = $link->users[$linkId]['password_hash'];
$linked = google_account_resolve($link, googleIdentity('google-link', 'MEMBER@example.test'), [], $linkId);
account_check($linked['google_subject'] === 'google-link' && $link->users[$linkId]['google_subject'] === 'google-link', 'explicit link stores the Google subject on the chosen account');
account_check($linked['role'] === 'premium_user' && $link->users[$linkId]['password_hash'] === $originalPasswordHash, 'explicit link preserves role and password');

$mismatch = new GoogleAccountFakePDO();
$mismatchId = $mismatch->addUser(['email' => 'first@example.test']);
account_rejects(
    fn() => google_account_resolve($mismatch, googleIdentity('google-mismatch', 'other@example.test'), [], $mismatchId),
    'email_mismatch',
    'explicit link with a different verified email'
);
account_check($mismatch->users[$mismatchId]['google_subject'] === null, 'email mismatch does not link the account');

$owned = new GoogleAccountFakePDO();
$ownerId = $owned->addUser(['email' => 'owner@example.test', 'google_subject' => 'google-owned']);
$targetId = $owned->addUser(['email' => 'target@example.test']);
account_rejects(
    fn() => google_account_resolve($owned, googleIdentity('google-owned', 'target@example.test'), [], $targetId),
    'account_link_required',
    'Google subject already owned by another Echo Reader account'
);
account_check($owned->users[$ownerId]['google_subject'] === 'google-owned' && $owned->users[$targetId]['google_subject'] === null, 'owned subject rejection leaves both accounts unchanged');

$blocked = new GoogleAccountFakePDO();
$blocked->addUser(['email' => 'blocked@example.test', 'google_subject' => 'google-blocked', 'account_status' => 'suspended']);
account_rejects(
    fn() => google_account_resolve($blocked, googleIdentity('google-blocked', 'blocked@example.test'), []),
    'account_unavailable',
    'sign-in to an unavailable linked account'
);

$forced = new GoogleAccountFakePDO();
$forcedId = $forced->addUser(['email' => 'forced@example.test', 'force_password_reset' => 1]);
account_rejects(
    fn() => google_account_resolve($forced, googleIdentity('google-forced', 'forced@example.test'), [], $forcedId),
    'account_unavailable',
    'linking while a forced password reset is pending'
);
account_check($forced->users[$forcedId]['google_subject'] === null, 'forced-reset rejection does not link the account');

$sessionDatabase = new GoogleAccountFakePDO();
$sessionDatabase->failSessionInsert = true;
$_SESSION = ['user_id' => 999, 'session_version' => 9, 'impersonation' => ['target' => 1], 'google_oauth_transaction' => ['state' => 'old']];
account_rejects(
    fn() => google_account_start_session($sessionDatabase, [
        'id' => 42, 'session_version' => 3, 'account_status' => 'active', 'force_password_reset' => 0,
    ]),
    'failed',
    'failed session database registration'
);
account_check($_SESSION === [], 'failed session registration leaves no authenticated or impersonated session');
account_check($sessionDatabase->sessions === [] && !$sessionDatabase->inTransaction(), 'failed session registration rolls back its database transaction');

session_destroy();
echo "Google account tests passed ($checks checks): standard creation, no email auto-link, reserved administrator protection, explicit linking, conflict handling and fail-closed session registration. No MySQL or Google requests were made.\n";
