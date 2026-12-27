# EchoReader API (PHP)

Backend for the EchoReader web app at `welcomed-firebrick-dunlin-77.hostingersite.com`.
These files were copied from that site on 10 December 2026.

## What is here

| File | Purpose |
| --- | --- |
| `bootstrap.php` | Shared setup: JSON replies, session start, database connection, permissions, table creation and migrations. Every other file includes it. |
| `auth.php` | Sign up, sign in, sign out, account read. |
| `google_auth.php` | Google OAuth sign-in, explicit account linking and session creation. |
| `data.php` | Read and save the reader state (library, progress, settings) for a user. |
| `activity.php` | Record user activity. |
| `messages.php` | User messages. |
| `notifications.php` | Platform notifications for the signed-in user. |
| `recovery.php` | Password reset request and completion. |
| `admin.php` | Admin dashboard actions. |
| `admin_features.php` | Admin tools (users, permissions, email, support tickets). |
| `account_admin.php` | Admin actions on one account. |
| `ai.php` | Natural reading voice (Google Chirp 3 HD) and the "Ask Echo" assistant. Writes one usage row per call. |
| `subscriptions_core.php` | Shared membership core: plan catalogue, entitlements, monthly usage allowances with atomic reservations, admin grants, billing event processing, reconciliation |
| `billing_providers.php` | Payment provider interfaces: browser gateway, Google Play, Apple App Store and a test-only mock provider |
| `subscriptions.php` | Reader membership endpoints: catalogue, current plan and usage, checkout, manage, restore |
| `billing.php` | Signed webhook endpoint for every payment channel (disabled until payments are switched on) |
| `admin_memberships.php` | Admin membership management API (view members, grants, plans, events, reconciliation) |
| `cron.php` | Daily reconciliation endpoint, protected by `payments.cron_key` |
| `tests/v2_test.php` | Version 2 test script. Not for upload to the web root. Run with `ECHO_API_DIR` set. |

## Requirements

- PHP 8.3 or newer with PDO MySQL and cURL.
- A MySQL database on the same host as the site.
- Production must use HTTPS. Local development may use HTTP on `localhost` or `127.0.0.1`.
- Session cookies use the `secure` flag when HTTPS is enabled.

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
    // Login details for outgoing mail. Without these the API falls back to
    // PHP mail(), which most inboxes treat as spam. Use a real mailbox on
    // your own domain, for example info@your-domain on Hostinger.
    'mail' => [
        'from' => 'info@your-domain',
        'from_name' => 'Echo Reader',
        'smtp_host' => 'smtp.hostinger.com',
        'smtp_port' => 465,
        'smtp_secure' => 'ssl',      // ssl for port 465, tls for port 587
        'smtp_user' => 'info@your-domain',
        'smtp_pass' => 'your-mailbox-password',
    ],
    'base_url' => 'https://your-domain',    // optional, used in reset links
    'google_client_id' => 'your-client-id.apps.googleusercontent.com',
    'google_client_secret' => 'your-client-secret',
    'google_redirect_uri' => 'https://your-domain/api/google_auth.php',
    'google_app_url' => 'https://your-domain/',
    'ai' => [
        // Google Cloud Text-to-Speech. Put the service-account JSON in
        // public_html/.private/google-tts.json; this key is optional then.
        'google_key_file' => 'google-tts.json',
        'openrouter_key' => 'sk-or-...',     // for the Ask Echo assistant
    ],
];
```

For local development, run `npm run dev:app`, set `google_redirect_uri` to
`http://127.0.0.1:5180/api/google_auth.php` and `google_app_url` to
`http://127.0.0.1:5180/`. Register that exact redirect URI in Google
Cloud Console under an OAuth 2.0 Web client. For production, use the HTTPS API
callback URL shown above. The client secret belongs only in this private PHP
config file; never put it in `web-app/` or commit it.

The login and registration screens share the **Continue with Google** button.
Google sign-in uses OAuth state and PKCE, accepts only Google-verified email
addresses and creates a regular Echo Reader account for a new address. Existing
accounts are not linked just because their email matches: linking requires an
existing signed-in Echo Reader session and a matching Google identity. The API
automatically adds the Google subject column to existing databases.

For the complete private-config, local server and hosting setup, read
[`docs/google-sign-in-setup.md`](../docs/google-sign-in-setup.md). The static design
preview (`npm run dev:reader`, port 5179) does not execute PHP or provide sign-in.
`ECHOREADER_CONFIG_FILE` can point at a private config outside the public web root;
the `.private/config.php` location above is the compatibility fallback and needs
web access denied.

4. Open the site once. `bootstrap.php` creates the tables it needs
   (`users`, `user_data`, `user_sessions`, `login_attempts`, `password_reset_tokens`,
   `email_delivery`, `user_notifications`, `platform_notifications`, `admin_audit`
   and the other admin tables) and adds new columns when a new version needs them.
5. To create the first administrator, set `admin_email` to an address you control, sign up with that address and complete its email verification. The matching verified account is then promoted. Leave `admin_email` blank when no automatic first-admin promotion is wanted.

Keep `public_html/.private/` out of any public copy of the site. It holds the database password.

### Payments (Version 2)

Payments are off unless the private config has a `payments` section. Payment secrets belong only in `public_html/.private/config.php`. Read `docs/payment-integration.md` for the config keys, webhook URLs, provider setup and go-live steps.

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
