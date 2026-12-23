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
const stageRoot = path.join(tempRoot, 'echoreader-hostinger-root-upload');
const packageRoot = path.join(stageRoot, 'EchoReader-Hostinger-Root-Update');
const publicRoot = path.join(packageRoot, 'public_html');
const output = path.join(tempRoot, 'echoreader-hostinger-root-upload.zip');
const directOutput = path.join(tempRoot, 'echoreader-public-html-direct.zip');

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
  if (!existsSync(source)) throw new Error(`Required file is missing: ${path.relative(root, source)}`);
  const info = lstatSync(source);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Refusing non-regular file: ${path.relative(root, source)}`);
  mkdirSync(path.dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}

function copyReaderTree(sourceRoot, destinationRoot, relative = '') {
  for (const entry of readdirSync(path.join(sourceRoot, relative), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const next = path.join(relative, entry.name);
    if (relative === '' && ['preview.html', 'preview.js'].includes(entry.name)) continue;
    if (entry.isSymbolicLink()) throw new Error(`Refusing symbolic link: web-app/${next}`);
    if (entry.isDirectory()) copyReaderTree(sourceRoot, destinationRoot, next);
    else if (entry.isFile()) safeFile(path.join(sourceRoot, next), path.join(destinationRoot, next));
    else throw new Error(`Refusing unsupported entry: web-app/${next}`);
  }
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

function looksSensitive(relative, contents) {
  const filename = relative.toLowerCase().replaceAll('\\', '/');
  if (/(^|\/)(?:config\.php|\.env|\.deploy\.env|client_secret.*\.json|.*\.(?:pem|key|p12|pfx|keystore|sqlite|sql|log))$/.test(filename)) return true;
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

// The live reader already sits at the public_html root, so keep that layout.
copyReaderTree(path.join(root, 'web-app'), publicRoot);
for (const file of apiFiles) safeFile(path.join(root, 'api', file), path.join(publicRoot, 'api', file));

// Protect backend implementation helpers without touching the site's existing root .htaccess.
writeFileSync(path.join(publicRoot, 'api', '.htaccess'), `<FilesMatch "(?i)^(?:bootstrap|google_oauth|google_accounts)\\.php$">\n  Require all denied\n</FilesMatch>\n`, 'utf8');

safeFile(path.join(root, 'api', 'config.example.php'), path.join(packageRoot, 'private-config.example.php'));
safeFile(path.join(root, 'docs', 'google-sign-in-setup.md'), path.join(packageRoot, 'docs', 'google-sign-in-setup.md'));
writeFileSync(path.join(packageRoot, 'private-folder-htaccess.txt'), 'Require all denied\n', 'utf8');

const instructions = `# EchoReader Hostinger root update

This package matches the current Hostinger layout shown on 13 December 2026: the EchoReader app is directly inside public_html. It contains no live password, API key, Google Client ID or Google Client Secret.

## Before uploading

1. In hPanel, create or download a backup of the current public_html and database.
2. Do not delete public_html, its existing .private folder, or its existing root .htaccess file.
3. Keep the Google Client Secret private. Never add it to GitHub or browser JavaScript.

## Upload

1. Upload only the contents inside this package's public_html folder into the hosting account's existing public_html folder.
2. Allow matching EchoReader app files to be replaced. This adds the api folder.
3. This package intentionally contains no public_html/.private folder and no public_html/.htaccess file, so it cannot replace the existing private configuration or site rules.

## Private server configuration

Edit the existing public_html/.private/config.php on Hostinger. Do not replace the whole file if it already contains database or AI settings. Add or update these values inside its returned PHP array:

    'base_url' => 'https://welcomed-firebrick-dunlin-77.hostingersite.com',
    'google_client_id' => 'REPLACE_WITH_WEB_CLIENT_ID',
    'google_client_secret' => 'REPLACE_WITH_WEB_CLIENT_SECRET',
    'google_redirect_uri' => 'https://welcomed-firebrick-dunlin-77.hostingersite.com/api/google_auth.php',
    'google_app_url' => 'https://welcomed-firebrick-dunlin-77.hostingersite.com/',

The values are separated by commas because they are entries in the existing return array. Do not paste them after the closing ]; line.

## Required protection check

The .private directory must contain an .htaccess file whose content is the same as private-folder-htaccess.txt. If it is missing, create it in public_html/.private. Do not rename the text template itself to config.php.

After saving, open these URLs in a private browser window:

- https://welcomed-firebrick-dunlin-77.hostingersite.com/.private/config.php must return 403 or 404 and must never display or download the file.
- https://welcomed-firebrick-dunlin-77.hostingersite.com/api/bootstrap.php must return 403 or 404.
- https://welcomed-firebrick-dunlin-77.hostingersite.com/api/google_auth.php?action=status should return JSON with available true.

Then open the app root and test Continue with Google. Existing EchoReader accounts must sign in with their password first and use Connect Google from the profile; same-email accounts are not linked automatically.

No deployment was performed when this ZIP was generated.
`;
writeFileSync(path.join(packageRoot, 'UPLOAD-INSTRUCTIONS.md'), instructions, 'utf8');

const stagedBeforeManifest = walkFiles(stageRoot).sort((a, b) => a.localeCompare(b, 'en'));
for (const relative of stagedBeforeManifest) {
  const contents = readFileSync(path.join(stageRoot, relative));
  if (looksSensitive(relative, contents)) throw new Error(`Sensitive-looking entry blocked: ${relative}`);
}

const manifest = stagedBeforeManifest.map(relative => {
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

// A second archive is intentionally rooted at the exact files that belong in
// public_html. It contains no wrapper, documentation, private config or root
// .htaccess, making it safe to extract while already inside public_html.
const publicFiles = walkFiles(publicRoot).sort((a, b) => a.localeCompare(b, 'en'));
for (const relative of publicFiles) {
  const contents = readFileSync(path.join(publicRoot, relative));
  if (looksSensitive(relative, contents)) throw new Error(`Sensitive-looking public entry blocked: ${relative}`);
}
const directArchive = makeZip(publicRoot, publicFiles);
writeFileSync(directOutput, directArchive);
const directDigest = createHash('sha256').update(directArchive).digest('hex');
writeFileSync(directOutput + '.sha256', `${directDigest}  ${path.basename(directOutput)}\n`, 'utf8');

console.log(`EchoReader Hostinger root package: ${output}`);
console.log(`Files: ${files.length}; bytes: ${archive.length}`);
console.log(`SHA-256: ${digest}`);
console.log(`Direct public_html package: ${directOutput}`);
console.log(`Direct files: ${publicFiles.length}; bytes: ${directArchive.length}`);
console.log(`Direct SHA-256: ${directDigest}`);
console.log('Existing public_html/.private and root .htaccess are intentionally absent. No deployment was performed.');
