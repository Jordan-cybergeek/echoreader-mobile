import { apiFiles, stagingDirectory } from './reader-api-files.mjs';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = path.join(root, '.tmp', 'hostinger-v2');
const stageRoot = stagingDirectory('echoreader-hostinger-root-upload-');
const packageRoot = path.join(stageRoot, 'EchoReader-Hostinger-Root-Update');
const publicRoot = path.join(packageRoot, 'public_html');
const output = path.join(tempRoot, 'echoreader-hostinger-root-upload.zip');
const directOutput = path.join(tempRoot, 'echoreader-public-html-direct.zip');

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

mkdirSync(path.join(publicRoot, 'api'), { recursive: true });

// The live reader already sits at the public_html root, so keep that layout.
copyReaderTree(path.join(root, 'web-app'), publicRoot);
for (const file of apiFiles) safeFile(path.join(root, 'api', file), path.join(publicRoot, 'api', file));

// Protect backend implementation helpers without touching the site's existing root .htaccess.
writeFileSync(path.join(publicRoot, 'api', '.htaccess'), `<FilesMatch "(?i)^(?:bootstrap|google_oauth|google_accounts|billing_providers|subscriptions_core|mailer)\\.php$">\n  Require all denied\n</FilesMatch>\n`, 'utf8');

safeFile(path.join(root, 'api', 'config.example.php'), path.join(packageRoot, 'private-config.example.php'));
safeFile(path.join(root, 'docs', 'google-sign-in-setup.md'), path.join(packageRoot, 'docs', 'google-sign-in-setup.md'));
writeFileSync(path.join(packageRoot, 'private-folder-htaccess.txt'), 'Require all denied\n', 'utf8');

// Ship only a merge snippet, never a replacement for the host's root rules.
const rootRules = readFileSync(path.join(root, '.htaccess'), 'utf8');
const mediaRules = rootRules.match(/# BEGIN EchoReader media types[\s\S]*?# END EchoReader media types/g);
if (mediaRules?.length !== 1) throw new Error('Expected one EchoReader media types block in .htaccess');
writeFileSync(path.join(packageRoot, 'MERGE-media-types.txt'), mediaRules[0] + '\n', 'utf8');

const instructions = `# EchoReader Hostinger root update

This update is for the Hostinger layout where the EchoReader app is directly inside public_html. It contains no live password, API key, Google Client ID or Google Client Secret.

## Before uploading

1. In hPanel, create or download a backup of the current public_html and database.
2. Do not delete public_html, its existing .private folder, or its existing root .htaccess file.
3. Keep the Google Client Secret private. Never add it to GitHub or browser JavaScript.

## Upload

1. Upload only the contents inside this package's public_html folder into the hosting account's existing public_html folder.
2. Compare api/.htaccess with any existing API rules. Merge its helper protections without removing existing rules. Replace only the reviewed EchoReader files.
3. This package intentionally contains no public_html/.private folder and no public_html/.htaccess file, so it cannot replace the existing private configuration or site rules.

## Merge media types on staging first

Copy the block in MERGE-media-types.txt into the existing app public_html/.htaccess.
Replace an older block with the same markers if present. Leave unrelated directives,
rewrites, PHP settings and payment routes intact. Do not upload the text file as .htaccess.
Check a real .wav, a real .mp3 and /manifest.json on the app host. Expect HTTP 200
and audio/wav, audio/mpeg and application/manifest+json respectively.
If the site returns an error, restore the backup and check the server log.

## Existing private server configuration

Keep the existing private configuration, database credentials, Google callback,
membership settings and payment keys unchanged. No configuration migration is needed
for this packaging fix. Keep example files and documentation outside public_html.

## Required protection check

The .private directory must contain an .htaccess file whose content is the same as private-folder-htaccess.txt. If it is missing, create it in public_html/.private. Do not rename the text template itself to config.php.

Check these paths on staging first. Production equivalents after approved deployment:

- https://app.echoreadermobile.co.za/.private/config.php must return 403 or 404 and must never display or download the file.
- https://app.echoreadermobile.co.za/api/bootstrap.php must return 403 or 404.
- https://app.echoreadermobile.co.za/api/google_auth.php?action=status should return JSON with available true.

Then open the app root and test Continue with Google. Existing EchoReader accounts must sign in with their password first and use Connect Google from the profile; same-email accounts are not linked automatically.

Require 403 or 404 for billing_providers.php, subscriptions_core.php and mailer.php under /api/. Run the Version 2 staging and sandbox payment checks before production approval. No deployment was performed when this ZIP was generated.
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
writeFileSync(path.join(tempRoot, 'MERGE-media-types.txt'), mediaRules[0] + '\n', 'utf8');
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
