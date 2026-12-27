# EchoReader Version 2 — pre-payment integration report

Date: 20 December 2026

## Note about the handover document

No file named Payment Integration Developer Handover was found in the repository or on the server. This work follows the Version 2 brief you supplied. If the handover has extra requirements, send it and we will check the work against it.

## 1. Changes made

### Membership system
- One server-controlled catalogue in the `subscription_plans` table with the three standard tiers: **EchoReader Free**, **EchoReader Plus** ($5.99 per month proposed) and **EchoReader Pro Plus** ($8.99 per month proposed), in US dollars (USD).
- Each plan row holds price, currency, billing period, narration allowance, AI allowance, features, permissions, an active flag and a price-approval flag.
- The paid prices start as **proposed** (`price_approved = 0`). Only a Super Admin can approve them.
- A membership belongs to the EchoReader account (`memberships` table) and is read on the server only. `auth.php` and `ai.php` now return the server plan (`plan_key`, `plan_name`, `renewal_date`).
- Existing access is preserved: legacy `users.echo_plus`, the `premium_user` role and the `pro_plus_user` role are copied into membership rows by the migration (`source = legacy`). Existing role permissions keep working, so administrator access is not changed.
- Admin role permissions: `memberships.view` and `memberships.manage` for Super Admin and Admin, `memberships.view` for Moderator.

### Cloud narration and AI cost control
- Monthly allowances per plan: Free 15,000 narration characters and no Ask Echo; Plus 100,000 narration characters and no Ask Echo; Pro Plus 250,000 narration characters and 120,000 Ask Echo AI tokens. The values live in the catalogue and can be changed by an admin.
- Usage sits in `subscription_usage` per account, service and month. It is tied to the account, so reinstalling the app or clearing browser storage does not reset it.
- `usage_reservations` reserves allowance atomically (row lock inside a transaction) **before** calling Google or OpenRouter. Concurrent requests cannot pass the limit. A failed call releases the reservation; a successful call settles real characters/tokens and real cost.
- The shared application spending ceiling is still `ai_settings.monthly_budget_usd`, checked inside the same transaction together with pending reservations. When it is reached, cloud calls stop; the reader falls back to the device voice and the app keeps working.
- Previously generated audio still replays from the cache without using the allowance (the cache check happens before the allowance check).
- The reader switches to a supported device voice when cloud narration is off, unavailable, over the allowance (`code: allowance`), or over budget (`code: budget`).
- Estimated cost per account and per tier is tracked in `subscription_usage.cost_usd`.
- Remaining usage and the reset date are shown in the membership screen (`/api/subscriptions.php?action=me`) and via `ai.php?action=status`.

### Payment architecture (prepared, switched off)
- One backend entitlement system for all channels. Providers implement `EchoBillingProvider` in `api/billing_providers.php`:
  - `WebGatewayProvider` — signed webhook plus a direct transaction check with the gateway API. Requires exact amount and currency match with the catalogue.
  - `GooglePlayBillingProvider` — Google Pub/Sub push with OIDC token check, then `purchases.subscriptionsv2.get` with a service account; account binding through `obfuscatedExternalAccountId`.
  - `AppleBillingProvider` — App Store Server Notifications V2 JWS: certificate chain check against the Apple root, ES256 signature check, bundle and environment check, `appAccountToken` account link.
  - `MockBillingProvider` — HMAC-signed mock events, allowed only when `payments.mode = test` and `payments.mock.enabled = true`.
- Product mapping lives in `payment_products` (web, Google Play, Apple rows seeded inactive).
- Payments are **off** by default: no `payments` section in the private config means `mode = disabled`. Checkout, restore and webhooks return clear "not enabled" errors. No money can be taken.
- Store apps: on Android the phone app now includes Google Play Billing Library 9.2.1 (`android-live/src/za/co/echoreader/app/BillingBridge.java`). The Plans screen hides web checkout in the app, shows the price Google Play returns for the plan, and the Subscribe button opens the Google Play purchase sheet. The bridge passes the reader's account token as the obfuscated account ID, acknowledges the purchase, and hands the purchase token to the server. Restore purchases checks the token with Google Play on the server and requires it to belong to the signed-in account. The bridge alone cannot unlock a plan.

### Payment security
- Webhook signature is checked before anything else. Invalid requests are recorded as `rejected` events and get HTTP 401.
- Provider verification is a second step: web payments are checked against the gateway; Google and Apple are checked with store APIs / signed JWS.
- Amount, currency and product are validated against the active catalogue mapping.
- Events are deduplicated by `(provider, event_id)` with a unique key. A duplicate delivery is accepted with HTTP 200 but never processed twice.
- Transactions are deduplicated by `(provider, provider_transaction_id)`; refunds by `(provider, provider_refund_id)`.
- Events are tied to an EchoReader account resolved on the server (`user_id` or stored `app_account_token`). A subscription owned by another account is refused and an alert is raised (token reuse / wrong account).
- Pending, failed, past-due and grace states are handled. A local browser flag, JavaScript change or checkout return URL cannot grant a plan: the return handler only creates a `pending` transaction; access changes only through a verified webhook.
- Secrets live only in `public_html/.private/config.php`. Testing and production are separate: `payments.mode` is `test` or `live`, and Apple additionally requires the matching environment (`Sandbox` or `Production`).
- `appAccountToken` (Apple) and the obfuscated account ID (Google) use a stable per-account UUID in `users.app_account_token`, readable from `subscriptions.php?action=me` for the signed-in reader only.
- Restoring purchases after a reinstall: Google Play is done by re-checking the subscription with the account token on the server (`POST /api/subscriptions.php?action=restore` with `provider=google_play` and `purchase_token`). Apple restore is added when the Apple app is built.

### Subscription lifecycle
- Activation, renewal, cancellation, expiry, failed payment with grace period, upgrade/downgrade, refund, revocation and chargeback have explicit handlers in `subs_process_stored_event`.
- Cancelled subscriptions follow the provider's verified paid-through date and stay active until that date.
- Out-of-order events: an event older than the last verified event on a membership is stored as `ignored` and changes nothing. Refunds/revocations always apply.
- Switching EchoReader accounts: purchases are bound to the account token; a subscription from another account is refused and queued for review.
- Duplicate subscriptions on different platforms: each membership row keeps its own status; an alert is raised for the admin, and refunding one does not cancel the other.

### Reliability
- `payment_events` keeps an audit log of every event with status, attempts, error, signature flag and timestamps.
- Failed events go to a retry queue (`status = failed`, `next_retry_at`), retried automatically by reconciliation and by hand in the admin screen (maximum 12 attempts).
- `subs_reconcile()` expires ended memberships, retries due events, cleans stale reservations, detects duplicates and raises alerts. Run daily through `api/cron.php?task=billing_daily&key=<cron_key>`.
- Operator alerts live in `platform_alerts` and show in the admin membership screen.

### Admin dashboard
- New **Memberships** section (`api/admin_memberships.php`, `web-app/memberships.js`):
  - members with account, plan, source/provider, status, renewal/expiry date, narration and AI usage, estimated cost, payments count;
  - filters for all, active, paid, cancelled and free accounts;
  - per-account detail: membership rows, payment history, refunds, usage history, membership event history;
  - time-limited grant form, revoke, billing event list with retry, reconciliation button, alerts, plan price/allowance editor with Super Admin price approval, store product mapping editor;
  - every change needs `memberships.manage`, a recent administrator password check, and is written to `admin_audit`.

### User interface
- The Plans screen now loads the server catalogue: features, prices, billing period, current membership, renewal date, remaining narration and AI usage with reset date.
- Buttons for Subscribe, Manage subscription and Restore purchases. While payments are off, Subscribe is disabled with a clear message.
- Store apps show a store message instead of web checkout.
- The existing design, navigation and reader features are unchanged.
- The profile header shows the server plan name.

### Legal and privacy
- Terms pop-up and new `/terms.html`: section 4 now covers monthly billing, renewal, cancellation at any time with access to the paid-through date, store vs web payment handling, declined payments and grace, usage allowances, upgrades/downgrades, refunds under South African consumer law (Consumer Protection Act 68 of 2008) and store rules.
- Privacy pop-up and `/privacy.html`: membership and payment data, payment providers as processors, no storage of full card details, and rights to manage/cancel and delete the account.
- Last updated date: 20 December 2026.

## 2. Files and database migrations affected

### New files
| File | Purpose |
| --- | --- |
| `api/subscriptions_core.php` | Catalogue, entitlement, allowances/reservations, admin grants, event processing, reconciliation, schema and seed |
| `api/billing_providers.php` | Provider interfaces: mock, web gateway, Google Play, Apple |
| `api/subscriptions.php` | Reader endpoints: catalogue, me, checkout, manage, restore |
| `api/billing.php` | Signed webhook endpoint for all providers |
| `api/admin_memberships.php` | Admin membership management API |
| `api/cron.php` | Daily reconciliation endpoint (key protected) |
| `web-app/memberships.js` | Plans screen and admin Memberships section |
| `web-app/terms.html` | Public Terms & Conditions page |
| `api/tests/v2_test.php` | Test script (repo only, not uploaded to the public web root) |
| `android-live/src/za/co/echoreader/app/BillingBridge.java` | Google Play Billing bridge for the phone app (`window.EchoBilling`) |
| `android-live/build.gradle`, `settings.gradle`, `gradle.properties`, `gradlew`, `gradlew.bat`, `gradle/wrapper/` | Gradle build with the Play Billing Library 9.2.1 dependency |
| `docs/payment-integration.md` | This report |

### Changed files
| File | Change |
| --- | --- |
| `api/bootstrap.php` | Loads the membership core; runs `subs_bootstrap` once (`v2-pre-payment-v1`) |
| `api/auth.php` | Returns server plan fields (`plan_key`, `plan_name`, `renewal_date`); Plus/Pro flags derived from the server plan |
| `api/subscriptions.php` | Catalogue now lists active store product IDs; Google Play restore checks the purchase token with Google Play and the signed-in account |
| `api/billing_providers.php` | Google Play verification shared by the RTDN webhook and restore; new `verifyPurchase` check |
| `android-live/src/za/co/echoreader/app/MainActivity.java` | Adds the `EchoBilling` JavaScript bridge |
| `android-live/AndroidManifest.xml` | Billing permission; package and version values moved to Gradle; version 2.2-live (code 5) |
| `android-live/build-live-apk.ps1` | Builds the APK with Gradle (same local signing key and output path) |
| `web-app/memberships.js` | Uses the Play Billing bridge for prices, Subscribe and Restore inside the Android app |
| `api/ai.php` | Uses monthly plan allowances with reservations; Ask Echo checks the server plan; status shows remaining usage and reset date |
| `web-app/app.js` | New Plans page mount; profile plan name; updated Terms and Privacy text |
| `web-app/ai.js` | Cloud voice falls back to device voice on `allowance` as well as `budget` |
| `web-app/index.html` | Loads `memberships.js`; cache versions bumped to `v2-1` |
| `web-app/theme.css` | Membership usage and card styles |
| `web-app/privacy.html` | Updated privacy text (matches the pop-up) |
| `api/DATABASE.md`, `api/README.md` | New tables and files documented |

### Database migration (`v2-pre-payment-v1`)
- New tables: `subscription_plans`, `memberships`, `subscription_usage`, `usage_reservations`, `payment_products`, `payment_events`, `payment_transactions`, `payment_refunds`, `subscription_events`, `platform_alerts`, `reconciliation_runs`.
- `users`: new nullable unique column `app_account_token`, filled for existing accounts.
- New permissions `memberships.view`, `memberships.manage`; granted to the built-in roles.
- Seed: 3 plans, 6 inactive product mappings.
- Legacy migration copies existing Echo Plus / Pro Plus access to membership rows without removing anything.
- The migration ran on the live database on 20 December 2026; `GET /api/subscriptions.php?action=catalogue` returned the three plans.

## 3. Outstanding decisions

1. **Prices**: $5.99 (Plus) and $8.99 (Pro Plus) in USD are still proposals. Approve them in Admin → Memberships → Plans (Super Admin), or set different prices.
2. **Allowance sizes**: the seeded allowances (Free 15,000 chars; Plus 100,000 chars; Pro Plus 250,000 chars and 120,000 AI tokens) are proposals that fit the $5.99 / $8.99 price points. Confirm or change them.
3. **Web payment gateway**: choose the provider (for example Paystack, PayFast, Yoco, Stripe). Then add its keys and checkout adapter.
4. **Store product IDs**: confirm the Google Play product IDs and Apple product IDs, then activate them in the product table.
5. **Free cloud narration**: Free currently keeps a small cloud allowance (15,000 characters) so existing device behaviour does not drop to zero immediately. Decide if Free should instead use device voices only.
6. **Grace period length**: default 3 days for a failed payment (or the provider's own grace date, for example Google/Apple).
7. **Price change policy**: what happens to existing subscribers when a price changes. Current handling: renewals follow the provider's verified amount; no automatic migration of existing subscribers.
8. **Handover document**: not found; check against this report if it exists.

## 4. Test results

Run on the live host with `php ~/v2_test.php` against the live database using temporary test accounts, then cleaned up:

**84 passed, 0 failed** (after the Google Play Billing bridge was added; the earlier report had 71).

Covered: all 11 new tables; three standard tiers and proposed prices; price approval flags; membership permissions; new accounts start on Free; legacy Echo Plus migration; admin grant, expiry and audit log; grant input checks; atomic reservations and limit refusal; release and commit; double settle refusal; account isolation; Free AI refusal; shared budget ceiling; Pro Plus allowances; AI tokens separate from narration; expired grant removes plan; event activation, duplicate delivery, renewal, out-of-order ignore, cancellation paid-through, refund, failed payment grace, expiry; unknown account; unknown product; invalid signature; wrong web amount; duplicate subscriptions across platforms with alert; refund on one platform keeping the other; token reuse refusal; account token binding; reconciliation; mock provider HMAC accept/reject.

Live HTTP checks:
- `GET /api/subscriptions.php?action=catalogue` → 200 with three plans, payments disabled.
- `GET /api/subscriptions.php?action=me` without a session → 401.
- `POST /api/billing.php?provider=mock` while disabled → 404 "Billing is not enabled."
- `/terms.html` → 200; `/memberships.js` → 200.

Added with the Google Play bridge (27 December 2026): Google Play active, auto-renew off, cancelled, grace, expired and unknown-state mapping; restore refusal for another account or a purchase with no account link; Google Play restore event activating Plus; repeated restore idempotent. A local test harness on `web-app/memberships.js` passed 18 checks (27 December 2026: store prices, Subscribe through the bridge, purchase and restore callbacks, error messages, browser checkout unchanged). The APK built by `build-live-apk.ps1` was checked: version 2.2-live (code 5), Play Billing classes and BILLING permission inside, same signing key as the earlier APK. Live checks: catalogue lists `store_products`, restore without login returns 401.

Not tested (needs credentials/accounts you must provide):
- Real Google, Apple and web gateway sandbox events (no merchant accounts or keys yet).
- A real Google Play purchase or restore on a phone: no Android device or emulator was connected, the Play Console products are not created yet, and payments are still off.
- Signed-in browser walkthrough of the new Plans screen and admin Memberships dialog. The code parses, and the API returns the right data, but I could not log in to view it. Please open Plans and Admin → Memberships after signing in and check the layout on your phone.
- A real OpenRouter or Google call consuming allowance end to end (the reservation and commit logic is tested directly).

## 5. Implementation estimates and responsibilities

| Item | Estimate | Who |
| --- | --- | --- |
| Approve prices and allowances | 15 min | Product owner |
| Web gateway choice, merchant account, keys | 1–3 days (provider dependent) | Owner + developer |
| Web checkout adapter (`subscriptions.php?action=checkout`) + portal link | 1 day | Developer |
| Google Play Console product setup, service account, RTDN topic + push audience | 1–2 days + review time | Owner (console) + developer |
| Apple App Store Connect products, App Store Server key, root certificate file | 1–2 days + review time | Owner (console) + developer |
| Store purchase bridge inside Android/iOS wrapper (fetch product prices, launch billing, pass account token) | 2–4 days per platform | Developer |
| Store restore flow using provider APIs | 1 day | Developer |
| Daily cron on Hostinger (`cron.php` with `payments.cron_key`) | 15 min | Owner/developer |
| Sandbox tests for all three channels and end-to-end run | 2–3 days | Developer |
| Build final Version 2 release builds | After all tests pass | Developer |

## 6. Instructions for the next payment integration

1. **Private config** — add a `payments` section to `public_html/.private/config.php` (never in the repo or chat):
   ```php
   'payments' => [
       'mode' => 'test', // disabled | test | live
       'cron_key' => 'a-long-random-string',
       'test' => ['enabled' => true],           // extra switch for test mode
       'mock' => ['enabled' => true, 'secret' => 'test-webhook-secret'],
       'web' => [
           'gateway' => 'your-gateway',
           'webhook_secret' => '...',
           'api_base' => 'https://gateway.example/api',
           'api_key' => '...',
           'checkout_url' => 'https://gateway.example/checkout',
           'manage_url' => 'https://gateway.example/portal',
       ],
       'google_play' => [
           'package_name' => 'za.co.echoreader.app',
           'webhook_audience' => 'the-audience-of-the-push-subscription',
           'service_account_file' => 'google-play.json',
       ],
       'apple' => [
           'bundle_id' => 'your.bundle.id',
           'root_ca_file' => 'apple-root-ca.pem',
       ],
   ],
   ```
2. **Mock/sandbox first** — with `mode = test` and mock enabled, send HMAC-signed JSON events to `/api/billing.php?provider=mock` (`X-Echo-Signature: sha256=<hmac>`), and confirm the Plans screen, membership rows, usage and admin events.
3. **Approve prices** in Admin → Memberships → Plans (Super Admin). Then activate store products in Admin → Memberships → Store products (Super Admin).
4. **Web** — implement the gateway checkout call in `subscriptions.php?action=checkout` (keep pending transactions; never grant from the return page) and set the gateway webhook to `/api/billing.php?provider=web` with the shared secret.
5. **Google Play** — create the subscription products, link a service account with Play Console financial permissions, create a Pub/Sub topic for real-time developer notifications with the push URL `/api/billing.php?provider=google_play` and the configured audience. Pass the reader's `payment_account_token` as the obfuscated account ID in the purchase.
6. **Apple** — create auto-renewable products, upload the App Store root certificate as `apple-root-ca.pem`, set the App Store Server Notifications V2 URL to `/api/billing.php?provider=apple`, and pass `payment_account_token` as `appAccountToken`.
7. **Store wrappers** — the Android wrapper now has the Play Billing bridge (`BillingBridge.java`) and the build uses Gradle with `com.android.billingclient:billing:9.2.1`. Confirm the Play Console product IDs match the active rows in Admin → Memberships → Store products (seeded: `echoreader_plus_monthly`, `echoreader_pro_plus_monthly`), then activate them. There is no iOS project in the repo yet.
8. **Cron** — add a Hostinger cron job that calls `https://app.echoreadermobile.co.za/api/cron.php?task=billing_daily&key=<cron_key>` once a day.
9. **Go live** — only after sandbox tests pass on all channels and the owner approves: set `payments.mode = live`, switch Apple environment expectations, and test one real low-value purchase and refund on each channel.
10. **Release builds** — build the final Version 2 APK/IPA only after the cross-platform tests pass.
