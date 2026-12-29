import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const bootstrap = await readFile(path.join(root, 'api/bootstrap.php'), 'utf8');
assert.ok(bootstrap.includes('ECHOREADER_CONFIG_FILE'), 'The test requires the explicit private-config override, so it never opens a real configured database.');
const reservation = createServer();
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const address = `http://127.0.0.1:${port}`;
const portablePhp = path.join(root, '.tmp', 'php-runtime', 'php.exe');
const php = process.env.PHP_BIN || (existsSync(portablePhp) ? portablePhp : 'php');
const server = spawn(php, ['-S', `127.0.0.1:${port}`, '-t', path.join(root, 'web-app'), path.join(root, 'scripts/reader-dev-router')], {
  cwd: root, windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'],
  env: { ...process.env, ECHOREADER_CONFIG_FILE: path.join(root, '.tmp', `missing-router-config-${randomUUID()}.php`) },
});
let startError;
server.once('error', error => { startError = error; });
let diagnostics = '';
server.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
async function request(url, options = {}) {
  return fetch(address + url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(4000) });
}
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (startError) throw new Error('PHP did not start. Set PHP_BIN to an installed PHP executable.');
    try { const response = await request('/'); await response.arrayBuffer(); ready = true; break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `The local PHP server did not become ready. ${diagnostics}`);
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(await home.text(), /app-start\.js/);
  const style = await request('/reader-ui.css');
  assert.equal(style.status, 200); assert.match(style.headers.get('content-type'), /text\/css/);
  await style.arrayBuffer();
  const head = await request('/app.js', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  for (const url of ['/.private/config.php', '/.git/config', '/scripts/deploy.mjs', '/package.json', '/api/bootstrap.php', '/api/config.example.php', '/api/google_auth.php/extra', '/api/%2e%2e/bootstrap.php']) {
    const result = await request(url);
    assert.ok([403, 404].includes(result.status), `${url} must not be served`);
    await result.arrayBuffer();
  }
  const post = await request('/app.js', { method: 'POST', body: 'test' });
  assert.equal(post.status, 405);
  await post.arrayBuffer();
  const invalid = await request('/bad%xx');
  assert.equal(invalid.status, 400);
  await invalid.arrayBuffer();
  // The intentional nonexistent config means no database is contacted.
  const manifest = await request('/manifest.json');
  assert.equal(manifest.status, 200);
  const manifestJson = await manifest.json();
  assert.equal(manifestJson.start_url, './');
  const rangeRes = await request('/voice-samples/kokoro-bf_lily.mp3', { headers: { Range: 'bytes=0-127' } });
  assert.equal(rangeRes.status, 206);
  assert.equal((await rangeRes.arrayBuffer()).byteLength, 128);
  for (const api of ['/api/auth.php?action=me', '/api/billing.php', '/api/subscriptions.php', '/api/admin_memberships.php']) {
    const res = await request(api);
    assert.equal(res.status, 503, `${api} must route cleanly and fail closed without DB config`);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.equal(typeof (await res.json()).error, 'string');
  }
  console.log('Account router tests passed: real PHP login/static assets, API routing, HEAD/POST behavior, private/source/traversal denial and isolated missing-config response. No database or Google requests.');
} finally {
  if (server.exitCode === null && !server.killed) server.kill();
}
