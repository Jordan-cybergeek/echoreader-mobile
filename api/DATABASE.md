# EchoReader database setup

The API makes its own tables. You do not need a `.sql` file.
`bootstrap.php` runs on every request and adds any missing tables, columns and seed rows.
This page tells you how to set up the database and config file.

## 1. What you need

- A MySQL database and a MySQL user on the same host as the site.
- PHP 8.3 or newer with the `pdo_mysql` extension.
- HTTPS. The session cookie is `secure` when HTTPS is on.

## 2. Create the database on Hostinger

1. Open hPanel for the website.
2. Go to **Databases → Management**.
3. Click **Create database**.
4. Enter a database name and a password. Hostinger adds a prefix, for example `u123456_echoreader`.
5. Save the full name, the full user name and the password. You need all three in step 3.

## 3. Create the config file

The API reads this file on every request:

```
public_html/.private/config.php
```

`api/` sits in `public_html/`, so `bootstrap.php` looks one folder up plus `/.private/`.
If the file is missing, every endpoint answers HTTP 503 with "Account services are temporarily unavailable".

Alternatively, set `ECHOREADER_CONFIG_FILE` to the absolute path of a config file
outside the public web directory. This is preferred where the host supports it.
The compatibility `.private/` directory must deny all web access. See the
[Google sign-in setup guide](../docs/google-sign-in-setup.md) for the local PHP
account server and Google configuration.

Create the file with this content:

```php
<?php
return [
    'host' => 'localhost',
    'name' => 'u123456_echoreader',     // full database name from step 2
    'user' => 'u123456_echoreader',     // full database user from step 2
    'password' => 'your-database-password',
    'admin_email' => 'you@your-domain',  // optional: this account becomes super admin
    'mail_from' => 'no-reply@your-domain', // optional: sender for reset and verify mail
    'base_url' => 'https://your-domain',   // optional: used in links in mails
];
```

Rules:

- `host`, `name`, `user` and `password` are required.
- Use the full prefixed names. `localhost` is correct for Hostinger.
- Do not commit this file. It holds the database password.
- `admin_email` is checked on every request. The user with this email gets
  `is_admin = 1`, `is_super_admin = 1` and the `super_admin` role.

## 4. Create the tables

Open any API URL once, for example `https://your-domain/api/notifications.php`.
`bootstrap.php` then:

1. Connects with PDO and sets the time zone to UTC.
2. Creates every table that does not exist yet.
3. Adds new columns to existing tables when a new version needs them.
4. Inserts the built-in roles and the permission list.
5. Gives each role its default permissions, and writes one row to `platform_migrations`
   so this seed runs only once.
6. Gives each user without a role the role that fits `is_super_admin`, `is_admin` and `echo_plus`.

A correct result is HTTP 200 with JSON, or HTTP 200 with an error about the action.
A database error shows as HTTP 503 and is written to the PHP error log with the prefix
`Echo Reader account service:`.

## 5. Tables created

Core:

| Table | Holds |
| --- | --- |
| `users` | Accounts: name, email, password hash, `is_admin`, `is_super_admin`, `echo_plus`, `role`, `account_status`, `session_version` |
| `user_data` | One row per user: the reader state as JSON (library, progress, settings) |
| `user_sessions` | Active sessions, so an admin can revoke them |
| `login_attempts` | Failed logins per key, used to block repeated tries |
| `login_history` | Every login try, with hashed email and IP |
| `user_activity` | Reader events, for example a book opened |
| `request_metrics` | Route, status and duration of API calls (kept 180 days) |

Accounts and mail:

| Table | Holds |
| --- | --- |
| `password_reset_tokens` | Reset tokens (hashed), with expiry and use time |
| `email_verification_tokens` | Tokens for email changes and verification |
| `email_history` | Old and new email when an admin changes an address |
| `email_delivery` | Result of each mail the API sends |
| `recovery_requests` | Account recovery requests from users |

Admin and support:

| Table | Holds |
| --- | --- |
| `messages` | User to admin messages |
| `support_tickets`, `support_ticket_messages`, `support_ticket_notes` | Support tickets and their replies and notes |
| `admin_audit` | Admin actions with values before and after |
| `admin_notes` | Private notes about a user |
| `user_warnings` | Warnings issued to a user |
| `admin_impersonations` | Read-only troubleshooting sessions |
| `platform_notifications`, `user_notifications` | Platform notices and who got them |
| `roles`, `permissions`, `role_permissions`, `user_roles`, `permission_history` | Permissions system |
| `ai_usage` | One row per AI call: user, service, model, voice, characters, input and output tokens, cost, status, error, time |
| `ai_settings` | Voice and assistant switches, monthly budget, daily limits, voice name, model, rates |
| `ai_audio_cache` | Hashed passage and voice, so a repeated passage is not paid for twice |
| `platform_migrations` | Which one-time seed steps are done |

Version 2 memberships and billing (migration key `v2-pre-payment-v1`):

| Table | Holds |
| --- | --- |
| `subscription_plans` | The one plan catalogue: EchoReader Free, Plus, Pro Plus. Price, billing period, narration and AI allowances, features, permissions, price approval |
| `memberships` | A plan held by one account: source, provider, status, paid-through dates, grace period, cancel flag, admin grant expiry, provider subscription reference |
| `subscription_usage` | Per account, service (`tts` or `ai`) and month: used units, reserved units, plan limit and estimated cost |
| `usage_reservations` | Atomic allowance holds made before a paid provider call, then committed or released |
| `payment_products` | Store or gateway product ID to plan mapping (inactive until approved) |
| `payment_events` | Every billing webhook: provider, event id (unique), signature flag, status, attempts, error, retry time, payload |
| `payment_transactions` | Payments: provider transaction id (unique), account, plan, amount, currency, status, time |
| `payment_refunds` | Refunds per provider refund id, linked to the transaction |
| `subscription_events` | Membership history: opens, renewals, cancellations, refunds, admin grants |
| `platform_alerts` | Operator alerts: failed billing events, duplicate subscriptions, reconciliation issues |
| `reconciliation_runs` | Daily reconciliation runs with checked and mismatch counts |

`users` also has `app_account_token CHAR(36)`, a stable per-account UUID used as Apple `appAccountToken` and Google account binding. New permissions `memberships.view` and `memberships.manage` are added to the built-in roles.

All tables use InnoDB, `utf8mb4` and `utf8mb4_unicode_ci`.
User data tables delete their rows with the user (`ON DELETE CASCADE`).

## 6. First admin

1. Sign up in the app.
2. Either set `admin_email` in the config to that address, or run:

```sql
UPDATE users SET is_admin = 1, is_super_admin = 1, role = 'super_admin' WHERE email = 'you@your-domain';
```

3. Open the app again. The admin screens now show.

The built-in roles are `super_admin`, `admin`, `moderator`, `premium_user`,
`standard_user` and `restricted_user`. The permission list covers `dashboard.view`,
`users.*`, `support.*`, `roles.*`, `platform.*` and more. `super_admin` gets all of them.

## 7. Backup and reset

- **Backup:** hPanel → **Databases → phpMyAdmin** → select the database → **Export**.
- **Reset:** drop all tables in phpMyAdmin, then open an API URL again.
  The tables and the seed rows come back. All accounts and saved books are lost.

## 8. If it does not work

| Symptom | Cause and fix |
| --- | --- |
| HTTP 503 on every call | Config file missing or wrong path. It must be `public_html/.private/config.php`. |
| HTTP 503 after setup | Wrong host, name, user or password, or the user is not linked to the database. |
| Tables missing | `api/` is not in `public_html/`, so the config path is wrong. |
| Admin screens do not show | No `is_admin = 1` on your user, or sign in again after the change. |
| Mail links point to the wrong host | Set `base_url` and `mail_from` in the config. |
