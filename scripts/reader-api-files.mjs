import { mkdtempSync, lstatSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Explicit production allowlist shared by the root and /reader deployment layouts.
// Do not glob api/ here. Private configuration and staging tests must stay out.
export const apiFiles = Object.freeze([
  'account_admin.php',
  'activity.php',
  'admin.php',
  'admin_features.php',
  'admin_memberships.php',
  'ai.php',
  'auth.php',
  'billing.php',
  'billing_providers.php',
  'bootstrap.php',
  'contact.php',
  'cron.php',
  'data.php',
  'google_accounts.php',
  'google_auth.php',
  'google_oauth.php',
  'mailer.php',
  'messages.php',
  'notifications.php',
  'recovery.php',
  'subscriptions.php',
  'subscriptions_core.php',
  'unsplash.php',
]);

export function stagingDirectory(prefix) {
  // Build outside OneDrive. Never delete or reuse another run's staging tree.
  const parent = realpathSync(tmpdir());
  const stage = mkdtempSync(path.join(parent, prefix));
  process.once('exit', () => {
    if (path.dirname(realpathSync(stage)) === parent && !lstatSync(stage).isSymbolicLink()) {
      rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  return stage;
}
