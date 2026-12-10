# EchoReader API (PHP)

Backend for the EchoReader web app at `welcomed-firebrick-dunlin-77.hostingersite.com`.
These files were copied from that site on 10 December 2026.

## What is here

| File | Purpose |
| --- | --- |
| `bootstrap.php` | Shared setup: JSON replies, session start, database connection, permissions, table creation and migrations. Every other file includes it. |
| `auth.php` | Sign up, sign in, sign out, account read. |
| `data.php` | Read and save the reader state (library, progress, settings) for a user. |
| `activity.php` | Record user activity. |
| `messages.php` | User messages. |
| `notifications.php` | Platform notifications for the signed-in user. |
| `recovery.php` | Password reset request and completion. |
| `admin.php` | Admin dashboard actions. |
| `admin_features.php` | Admin tools (users, permissions, email, support tickets). |
| `account_admin.php` | Admin actions on one account. |
| `ai.php` | Natural reading voice (Google Chirp 3 HD) and the "Ask Echo" assistant. Writes one usage row per call. |

## Requirements

- PHP 8.3 or newer with PDO MySQL.
- A MySQL database on the same host as the site.
- The site must serve over HTTPS. Session cookies use `secure` when HTTPS is on.

## Setup

1. Upload the whole `api` folder into `public_html`, so the files sit in `public_html/api/`.
2. Create the database in Hostinger: **Databases → Management**.
3. Create the config file `public_html/.private/config.php`. It must return an array:

```php
<?php
return [
    'host' => 'localhost',
    'name' => 'uXXXXXX_echoreader',   // database name
    'user' => 'uXXXXXX_echoreader',   // database user
    'password' => 'your-database-password',
    'admin_email' => 'you@your-domain',     // optional, this user becomes super admin
    'mail_from' => 'no-reply@your-domain',  // optional, used by password reset mail
    'base_url' => 'https://your-domain',    // optional, used in reset links
    'ai' => [
        // Google Cloud Text-to-Speech. Put the service-account JSON in
        // public_html/.private/google-tts.json; this key is optional then.
        'google_key_file' => 'google-tts.json',
        'openrouter_key' => 'sk-or-...',     // for the Ask Echo assistant
    ],
];
```

4. Open the site once. `bootstrap.php` creates the tables it needs
   (`users`, `user_data`, `user_sessions`, `login_attempts`, `password_reset_tokens`,
   `email_delivery`, `user_notifications`, `platform_notifications`, `admin_audit`
   and the other admin tables) and adds new columns when a new version needs them.
5. Sign up once, then set `is_admin = 1` on that row in `users` to open the admin screens.

Keep `public_html/.private/` out of any public copy of the site. It holds the database password.

For the full database guide (create the database, config keys, table list, first admin,
backup and reset, common errors) read [`DATABASE.md`](DATABASE.md).

## AI voice and assistant

- `ai.php` keeps both keys on the server. The browser never sees a key, a token count or a cost.
- Google Chirp 3 HD gives 1,000,000 free characters each month, then $30 per 1M.
  The voice is cached in `public_html/.private/ai-cache/`, so a repeated passage costs nothing.
- The assistant uses OpenRouter. Free models need no card but allow 50 requests a day;
  $10 of credit lifts that to 1,000 a day and lets a cheap paid model answer.
- Limits and budget live in the `ai_settings` table and are edited in the admin **AI usage** page.
  When the month budget or a daily limit is reached, the reader falls back to the device voice.

## Notes

- All endpoints answer JSON. Each file rejects an unknown or missing action with HTTP 404.
- `require_same_origin()` rejects POST requests from another site.
- Admin files need a permission (for example `platform.notifications`). Permissions live in the
  `permissions`, `roles` and `role_permissions` tables.
