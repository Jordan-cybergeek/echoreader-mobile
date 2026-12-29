import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(project, 'web-app');
const destination = path.join(project, 'android-test', '.build', 'assets', 'web-app');
const vendorCache = path.join(project, '.tmp', 'android-test', 'vendor');
await fs.mkdir(destination, { recursive: true });
await fs.mkdir(vendorCache, { recursive: true });

// Explicit allowlist: no API sources, environment files, credentials or account data.
const files = [
  'styles.css', 'theme.css', 'reader-ui.css', 'player.css', 'personal-pages.css',
  'reader-pages.css', 'reader-tour.css', 'library-actions.css', 'reader-notifications.css',
  'reader-motion.css', 'reader-settings.css', 'reader-voice-picker.css', 'reader-audiobook.css',
  'reader-responsive.css', 'ui-icons.js', 'ui-sounds.js', 'reader-epub.js', 'reader-covers.js',
  'app.js', 'reader-motion.js', 'reader-audio-codec.js', 'reader-kokoro-languages.js', 'reader-kokoro.js', 'reader-piper-arabic.js', 'reader-audiobook.js',
  'reader-voice-picker.js', 'reader-samples.js', 'library-actions.js', 'reader-notifications.js',
  'reader-pages.js', 'reader-appearance.js', 'reader-settings.js', 'reader-reading-time.js',
  'reader-tour.js', 'echo-reader-logo.jpeg',
  'assets/page-turn.mp3', 'assets/book-added.mp3', 'assets/notification.mp3',
];
const voiceSamplesDir = path.join(source, 'voice-samples');
for (const sample of (await fs.readdir(voiceSamplesDir)).sort()) {
  if (/\.(?:mp3|wav)$/i.test(sample)) files.push('voice-samples/' + sample);
}
for (const name of files) {
  const target = path.join(destination, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(path.join(source, name), target);
}

let app = await fs.readFile(path.join(destination, 'app.js'), 'utf8');
const pdfRoot = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
if (!app.includes(pdfRoot + 'pdf.min.js') || !app.includes('getDocument({data})')) {
  throw new Error('The PDF loader changed; review the bundled phone PDF configuration.');
}
app = app.replaceAll(pdfRoot, 'vendor/').replace('getDocument({data})', 'getDocument({data,isEvalSupported:false})');
await fs.writeFile(path.join(destination, 'app.js'), app);

// Keep the existing parser version compatible with the app and bundle its worker.
// Disable generated-code evaluation above, as documented in the PDF.js advisory:
// https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq
const vendorFiles = [
  ['pdf.min.js', pdfRoot + 'pdf.min.js'],
  ['pdf.worker.min.js', pdfRoot + 'pdf.worker.min.js'],
  ['PDFJS-LICENSE.txt', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/LICENSE'],
];
await fs.mkdir(path.join(destination, 'vendor'), { recursive: true });
for (const [name, url] of vendorFiles) {
  const cached = path.join(vendorCache, name);
  try { await fs.access(cached); }
  catch {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not get the bundled PDF reader: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000) throw new Error(`Unexpected PDF reader asset: ${name}`);
    await fs.writeFile(cached, bytes);
  }
  await fs.copyFile(cached, path.join(destination, 'vendor', name));
}

let html = await fs.readFile(path.join(source, 'index.html'), 'utf8');
html = html.replace(/<title>[^<]*<\/title>/, '<title>EchoReader Test</title>');
html = html.replace(/^\s*<script src="ai\.js[^\"]*" defer><\/script>\r?\n/m, '');
html = html.replace(/^\s*<script src="memberships\.js[^\"]*" defer><\/script>\r?\n/m, '');
html = html.replace(/<script src="app-start\.js[^\"]*" defer><\/script>/, '<script src="phone-test.js" defer></script>');
const policy = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";
html = html.replace('<meta name="viewport"', `<meta http-equiv="Content-Security-Policy" content="${policy}">\n  <meta name="viewport"`);
await fs.writeFile(path.join(destination, 'phone-test.html'), html);
await fs.copyFile(path.join(project, 'android-test', 'phone-test.js'), path.join(destination, 'phone-test.js'));

const inventory = [];
for (const name of [...files, 'phone-test.html', 'phone-test.js', ...vendorFiles.map(([name]) => 'vendor/' + name)]) {
  const bytes = await fs.readFile(path.join(destination, name));
  inventory.push({ path: name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
await fs.writeFile(path.join(project, 'android-test', '.build', 'asset-inventory.json'), JSON.stringify(inventory, null, 2));
console.log(`Prepared ${inventory.length} reader assets for the phone test APK.`);
