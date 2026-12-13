# Connect EchoReader to Google sign-in

EchoReader has a PHP/MySQL account backend. A PHP file cannot run in the static design preview on port **5179**, on GitHub Pages, or by opening an HTML file. Use the account server below or upload the backend to the PHP hosting account.

The remaining account-specific setup is a database and a Google **Web application** OAuth client. No Firebase project is required for this implementation. The Google client secret belongs in the private server configuration, never in browser code or chat.

## 1. Create the Google web client

Open [Google Cloud Console credentials](https://console.cloud.google.com/apis/credentials). Select or create your project, configure the Google sign-in consent screen and create an OAuth 2.0 client with the application type **Web application**. Basic sign-in uses `openid`, `email` and `profile`; it does not need access to Gmail, Drive or contacts.

Register this **Authorized redirect URI** for the local account server:

```text
http://127.0.0.1:5180/api/google_auth.php
```

For the hosted backend, register its exact HTTPS callback as a second redirect URI, for example:

```text
https://YOUR-HOST/api/google_auth.php
```

Replace `YOUR-HOST` with the host you actually deploy to. If the project is in Google's testing mode, add your testing Google accounts to its test-user list. Copy the web **Client ID** and **Client secret** into the private configuration in step 2. The redirect URL must match exactly, including the scheme, host, port and path. Google's [web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) explains this flow.

## 2. Configure PHP and MySQL

The server needs PHP **8.3 or newer**, with **cURL** and **PDO MySQL** enabled. Create a MySQL database and a database user allowed to manage EchoReader's tables. The existing bootstrap creates and migrates the tables on first request; see [the database guide](../api/DATABASE.md).

Copy [api/config.example.php](../api/config.example.php) to a private file. For local development the default is:

```text
<repository>/.private/config.php
```

Enter the database settings and these four Google settings in that file:

| Setting | Local account server |
| --- | --- |
| `google_client_id` | Your Google Web application Client ID |
| `google_client_secret` | Your Web application Client secret; keep private |
| `google_redirect_uri` | `http://127.0.0.1:5180/api/google_auth.php` |
| `google_app_url` | `http://127.0.0.1:5180/` |

The app URL and API callback must share the same origin, including the port. The browser then keeps the login session for the app. Use `127.0.0.1` consistently rather than switching between it and `localhost`.

For production, keep the config **outside the public web directory** where the hosting account allows it and point `ECHOREADER_CONFIG_FILE` at its absolute file path. The fallback is `<public_html>/.private/config.php`; that directory must deny all web access. Apache's `.htaccess` protection is provided with the setup, but hosts that do not use Apache need their equivalent server rule. Never upload a real config to a public Git repository or serve it as a downloadable file.

`admin_email` is optional. A matching account is promoted only after its email has been verified; leave it blank unless it is deliberately yours.

## 3. Run the account app locally

From the repository folder:

```powershell
npm run dev:app -- --check
npm run dev:app
```

Open **http://127.0.0.1:5180/**. This serves the real login screen and `/api/` on the same origin. The design preview remains a separate app at port 5179.

If PHP is installed but not on PATH, point the launcher to it in the current terminal:

```powershell
$env:PHP_BIN = 'C:\path\to\php.exe'
npm run dev:app
```

An external private config can be selected similarly:

```powershell
$env:ECHOREADER_CONFIG_FILE = 'C:\private\echoreader-config.php'
```

`READER_APP_PORT` can select a different port, but then both local Google URLs and Google's registered redirect URI must use that same port. The local PHP server listens only on this computer and is for development, not public hosting.

## 4. Upload to PHP hosting

Run:

```powershell
npm run package:backend
```

The package is created at `.tmp/echoreader-backend-upload.zip`. It contains the reader and API plus a private **example**, not your live secrets. Creating this ZIP does not upload or deploy anything.

Use the package's included deployment instructions for its folder layout. The reader can live in `/reader/` beside an existing marketing site, while the API is at `/api/`. For that layout set:

```text
google_redirect_uri = https://YOUR-HOST/api/google_auth.php
google_app_url      = https://YOUR-HOST/reader/
base_url           = https://YOUR-HOST/reader
```

Set those as PHP config values, not literal text in a browser file. `base_url` is where verification and password-reset links return. Register the callback in Google, configure the hosted MySQL credentials privately and confirm HTTPS is enabled. The normal `npm run deploy` command in this repository deploys the marketing website; it is not the account-backend deployment command.

## 5. Test the whole sign-in

1. Open the account app in a normal browser and press **Continue with Google**.
2. Choose a Google account and approve the sign-in. You should return to EchoReader with that account signed in.
3. Refresh, sign out, then sign in again to confirm the account and session are retained.
4. Try cancelling Google sign-in; EchoReader should show a cancellation message without creating a session.

An existing EchoReader account with the same email is **not linked automatically**. First sign in to that EchoReader account with its existing method, then use its explicit Google-link option. The backend link entry is `/api/google_auth.php?action=link`; it requires the current EchoReader session and a Google account with the same verified email. This protects existing accounts from being claimed just by matching an email address.

## Common results

| What you see | What to check |
| --- | --- |
| “Account services are not connected in this design preview” | You are still on port 5179. Open the account server on port 5180. |
| Private configuration or account services unavailable | The config path, PHP extensions and database connection. |
| Google sign-in not configured | All four Google settings must be filled in; URLs must be valid and share one origin. |
| `redirect_uri_mismatch` from Google | The exact callback in the config must be registered under the same Web Client ID. |
| Google access denied in testing | Add that Google account as a test user in the Google project. |
| Existing account needs linking | Sign in with its existing method and link Google deliberately. |

The current **EchoReader Test APK** remains a local reader test build without live sign-in. A connected Android build must open Google in the system browser and implement a verified return-to-app flow; adding this PHP backend alone does not change that APK. Google does not permit OAuth in an app-controlled embedded login browser; see [Google's OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies).
