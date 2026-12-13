import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = new Set(process.argv.slice(2));
if ([...args].some(arg => !['--help', '--check'].includes(arg))) {
  console.error('Unknown option. Use --help for the local account-server instructions.');
  process.exit(1);
}
if (args.has('--help')) {
  console.log('EchoReader app with its PHP account backend\n');
  console.log('Run: npm run dev:app');
  console.log('Check requirements: npm run dev:app -- --check');
  console.log('PHP_BIN may point to a PHP 8.3+ executable if php is not on PATH.');
  console.log('READER_APP_PORT may override port 5180. The server binds only to 127.0.0.1.');
  console.log('Create .private/config.php using api/config.example.php and configure MySQL and Google OAuth first.');
  console.log('See docs/google-sign-in-setup.md. This is separate from the static preview on port 5179.');
  process.exit(0);
}

const portablePhp = path.join(root, '.tmp', 'php-runtime', 'php.exe');
const php = process.env.PHP_BIN || (existsSync(portablePhp) ? portablePhp : 'php');
const port = Number(process.env.READER_APP_PORT || 5180);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('READER_APP_PORT must be a whole number from 1024 to 65535.');
  process.exit(1);
}
const probe = spawnSync(php, ['-r', 'echo json_encode(["version"=>PHP_VERSION,"extensions"=>get_loaded_extensions()]);'], {
  cwd: root, encoding: 'utf8', windowsHide: true, shell: false, timeout: 10000,
});
if (probe.error || probe.status !== 0) {
  console.error('PHP could not start. Install PHP 8.3+ with cURL and PDO MySQL, or set PHP_BIN to its executable.');
  console.error('The design preview can still run with npm run dev:reader, but it does not provide sign-in.');
  process.exit(1);
}
let runtime;
try { runtime = JSON.parse(probe.stdout); }
catch {
  console.error('PHP did not return its runtime information. Check PHP_BIN and the PHP configuration.');
  process.exit(1);
}
const [major, minor] = String(runtime.version).split('.').map(Number);
const extensions = new Set((runtime.extensions || []).map(name => name.toLowerCase()));
if (!(major > 8 || (major === 8 && minor >= 3)) || !extensions.has('curl') || !extensions.has('pdo_mysql')) {
  console.error('This backend requires PHP 8.3+ with curl and pdo_mysql enabled in php.ini.');
  console.error('See docs/google-sign-in-setup.md for setup.');
  process.exit(1);
}
const config = process.env.ECHOREADER_CONFIG_FILE
  ? path.resolve(root, process.env.ECHOREADER_CONFIG_FILE)
  : path.join(root, '.private', 'config.php');
if (!existsSync(config)) {
  console.error('Private backend configuration is missing.');
  console.error('Copy api/config.example.php to .private/config.php (or ECHOREADER_CONFIG_FILE), then enter your database and Google OAuth settings there.');
  console.error('Do not put the client secret in browser code or send it in chat.');
  process.exit(1);
}
console.log(`PHP ${runtime.version}: cURL and PDO MySQL are available.`);
console.log('Private config file found. Its contents and database connection are checked by the backend when requested.');
if (args.has('--check')) process.exit(0);

const address = `127.0.0.1:${port}`;
const server = spawn(php, ['-S', address, '-t', path.join(root, 'web-app'), path.join(root, 'scripts', 'reader-dev-router.php')], {
  cwd: root, stdio: 'inherit', windowsHide: true, shell: false,
});
server.once('spawn', () => {
  console.log(`EchoReader account app: http://${address}/`);
  console.log(`Google callback to register: http://${address}/api/google_auth.php`);
  console.log('Use this address for sign-in, not the design-preview address. Press Ctrl+C to stop.');
});
server.once('error', () => {
  console.error('The PHP account server could not start. Check PHP_BIN and whether this port is already in use.');
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.kill());
server.once('exit', (code, signal) => { process.exitCode = signal ? 0 : code ?? 1; });
