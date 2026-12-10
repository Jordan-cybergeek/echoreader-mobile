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

## Notes

- All endpoints answer JSON. Each file rejects an unknown or missing action with HTTP 404.
- `require_same_origin()` rejects POST requests from another site.
- Admin files need a permission (for example `platform.notifications`). Permissions live in the
  `permissions`, `roles` and `role_permissions` tables.
