import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = path.join(root, '.tmp');
const stageRoot = path.join(tempRoot, 'echoreader-backend-upload');
const packageRoot = path.join(stageRoot, 'EchoReader');
const publicRoot = path.join(packageRoot, 'public_html');
const output = path.join(tempRoot, 'echoreader-backend-upload.zip');

const apiFiles = [
  'account_admin.php',
  'activity.php',
  'admin_features.php',
  'admin.php',
  'ai.php',
  'auth.php',
  'bootstrap.php',
  'data.php', 'unsplash.php',
  'google_accounts.php',
  'google_auth.php',
  'google_oauth.php',
  'messages.php',
  'notifications.php',
  'recovery.php',
];

function safeFile(source, destination) {
  if (!existsSync(source)) throw new Error(`Required backend file is missing: ${path.relative(root, source)}`);
  const info = lstatSync(source);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Refusing to package a non-regular file: ${path.relative(root, source)}`);
  mkdirSync(path.dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}

function copyPublicTree(sourceRoot, destinationRoot, relative = '') {
  const directory = path.join(sourceRoot, relative);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const next = path.join(relative, entry.name);
    if (relative === '' && ['preview.html', 'preview.js'].includes(entry.name)) continue;
    if (entry.isSymbolicLink()) throw new Error(`Refusing to package a symbolic link: web-app/${next}`);
    if (entry.isDirectory()) copyPublicTree(sourceRoot, destinationRoot, next);
    else if (entry.isFile()) safeFile(path.join(sourceRoot, next), path.join(destinationRoot, next));
    else throw new Error(`Refusing to package an unsupported entry: web-app/${next}`);
  }
}

function looksSensitive(relative, contents) {
  const filename = relative.toLowerCase();
  if (/(^|\/)(?:config\.php|\.env|\.deploy\.env|google-tts\.json|.*\.(?:pem|key|p12|pfx|keystore|sqlite|sql|log))$/.test(filename)) return true;
  const text = contents.toString('utf8');
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)
    || /GOCSPX-[A-Za-z0-9_-]{20,}/.test(text)
    || /AIza[0-9A-Za-z_-]{30,}/.test(text)) return true;
  const assignments = text.matchAll(/['\"](?:google_client_secret|password)['\"]\s*=>\s*(['\"])(.*?)\1/gis);
  for (const match of assignments) {
    const value = match[2].trim();
    if (value && !/^(?:REPLACE_|your-|example|test-|placeholder)/i.test(value)) return true;
  }
  return false;
}

function walkFiles(base, relative = '', result = []) {
  for (const entry of readdirSync(path.join(base, relative), { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) walkFiles(base, next, result);
    else if (entry.isFile()) result.push(next);
    else throw new Error(`Unsupported package entry: ${next}`);
  }
  return result;
}

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

function makeZip(base, files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const relative of files) {
    const source = path.join(base, relative);
    const raw = readFileSync(source);
    const compressed = deflateRawSync(raw, { level: 9 });
    const name = Buffer.from(relative.split(path.sep).join('/'), 'utf8');
    const checksum = crc32(raw);
    const stamp = dosDateTime(statSync(source).mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

rmSync(stageRoot, { recursive: true, force: true });
mkdirSync(path.join(publicRoot, 'api'), { recursive: true });

copyPublicTree(path.join(root, 'web-app'), path.join(publicRoot, 'reader'));
for (const file of apiFiles) safeFile(path.join(root, 'api', file), path.join(publicRoot, 'api', file));
safeFile(path.join(root, '.htaccess'), path.join(publicRoot, '.htaccess'));
safeFile(path.join(root, '.private', '.htaccess'), path.join(publicRoot, '.private', '.htaccess'));
safeFile(path.join(root, 'api', 'config.example.php'), path.join(packageRoot, 'api', 'config.example.php'));
safeFile(path.join(root, 'api', 'DATABASE.md'), path.join(packageRoot, 'api', 'DATABASE.md'));
safeFile(path.join(root, 'api', 'README.md'), path.join(packageRoot, 'api', 'README.md'));
safeFile(path.join(root, 'docs', 'google-sign-in-setup.md'), path.join(packageRoot, 'docs', 'google-sign-in-setup.md'));

const uploadInstructions = `# EchoReader PHP upload package

This archive was prepared for a PHP/MySQL hosting account. It contains no live password, API key or Google client secret.

1. Back up the current site and database before replacing anything.
2. Upload the contents of \`public_html/\` to the hosting account's \`public_html/\` directory. The reader will be at \`/reader/\` and the API at \`/api/\`.
3. Create a MySQL database and database user.
4. Copy \`api/config.example.php\` to a private server file. Prefer a location outside \`public_html\` and set \`ECHOREADER_CONFIG_FILE\` to its absolute path. If the host cannot set that variable, use \`public_html/.private/config.php\`; the included Apache rules deny web access.
5. Replace every \`REPLACE_...\` value in the private copy. Never rename or upload the example as a public endpoint.
6. Set \`google_redirect_uri\` to \`https://YOUR-HOST/api/google_auth.php\`, \`google_app_url\` to \`https://YOUR-HOST/reader/\` and \`base_url\` to \`https://YOUR-HOST/reader\`. Register the exact callback on the Google Web OAuth client.
7. Visit \`https://YOUR-HOST/reader/\`, create a test account and test Google sign-in, sign-out and sign-in again.
8. Verify that requesting \`https://YOUR-HOST/.private/config.php\` and \`https://YOUR-HOST/api/bootstrap.php\` returns 403 or 404. If either downloads, stop and fix the host's access rules before using real credentials.

Read \`docs/google-sign-in-setup.md\` and \`api/DATABASE.md\` before going live. Creating this archive did not upload or deploy it.
`;
writeFileSync(path.join(packageRoot, 'UPLOAD-INSTRUCTIONS.md'), uploadInstructions, 'utf8');

const staged = walkFiles(stageRoot).sort((a, b) => a.localeCompare(b, 'en'));
for (const relative of staged) {
  const contents = readFileSync(path.join(stageRoot, relative));
  if (looksSensitive(relative.split(path.sep).join('/'), contents)) throw new Error(`Sensitive-looking file or value blocked from the package: ${relative}`);
}

const manifest = staged.map(relative => {
  const data = readFileSync(path.join(stageRoot, relative));
  return {
    path: relative.split(path.sep).join('/'),
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
});
writeFileSync(path.join(packageRoot, 'MANIFEST.json'), JSON.stringify({ generated_at: new Date().toISOString(), files: manifest }, null, 2) + '\n', 'utf8');

const files = walkFiles(stageRoot).sort((a, b) => a.localeCompare(b, 'en'));
const archive = makeZip(stageRoot, files);
mkdirSync(tempRoot, { recursive: true });
writeFileSync(output, archive);
const digest = createHash('sha256').update(archive).digest('hex');
writeFileSync(output + '.sha256', `${digest}  ${path.basename(output)}\n`, 'utf8');

console.log(`EchoReader backend package: ${output}`);
console.log(`Files: ${files.length}; bytes: ${archive.length}`);
console.log(`SHA-256: ${digest}`);
console.log('No deployment was performed. Review UPLOAD-INSTRUCTIONS.md inside the archive before uploading.');
