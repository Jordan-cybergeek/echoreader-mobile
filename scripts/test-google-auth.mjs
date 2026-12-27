import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let explicit = process.env.PHP_BIN || '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--php') explicit = args[++i] || '';
  else if (args[i].startsWith('--php=')) explicit = args[i].slice('--php='.length);
  else throw new Error(`Unknown option: ${args[i]}`);
}

const candidates = explicit ? [explicit] : [
  path.join(project, '.tmp', 'php', 'php.exe'),
  path.join(project, '.tmp', 'php-runtime', 'php.exe'),
  'php',
];
let php;
for (const candidate of candidates) {
  const result = spawnSync(candidate, ['--version'], { cwd: project, encoding: 'utf8', windowsHide: true });
  if (!result.error && result.status === 0) { php = candidate; break; }
}
if (!php) {
  console.error('PHP was not found. Set PHP_BIN to your PHP executable, or run this test with --php "C:\\path\\to\\php.exe".');
  process.exitCode = 1;
} else {
  const scripts = ['api/google_oauth.php', 'api/google_accounts.php', 'api/google_auth.php', 'scripts/test-google-accounts.php'];
  for (const name of scripts) {
    if (!fs.existsSync(path.join(project, name))) throw new Error(`Google sign-in source is missing: ${name}`);
    const result = spawnSync(php, ['-l', name], { cwd: project, encoding: 'utf8', windowsHide: true });
    if (result.error || result.status !== 0) {
      process.stderr.write(result.stderr || result.stdout || result.error.message);
      process.exit(1);
    }
  }
  for (const test of ['scripts/test-google-accounts.php', 'scripts/test-google-auth.php']) {
    const result = spawnSync(php, ['-d', 'display_errors=stderr', test], {
      cwd: project, encoding: 'utf8', windowsHide: true,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) process.stderr.write(result.error.message + '\n');
    if (result.error || result.status !== 0) {
      process.exitCode = 1;
      break;
    }
  }
}
