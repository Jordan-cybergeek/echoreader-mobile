import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const swSource = fs.readFileSync('web-app/sw.js', 'utf8');

const cacheData = new Map();
function ensureCache(name) {
  if (!cacheData.has(name)) cacheData.set(name, new Map());
  const map = cacheData.get(name);
  return {
    async put(req, res) { map.set(typeof req === 'string' ? req : req.url, res); },
    async match(req) { return map.get(typeof req === 'string' ? req : req.url) || undefined; }
  };
}

const listeners = new Map();
let skipped = false;
let claimed = false;
let networkMode = 'ok';

const makeResponse = (body, status = 200, type = 'basic', headers = {}) => ({
  status, type, body,
  headers: { get: k => headers[k.toLowerCase()] || null },
  clone() { return makeResponse(body, status, type, headers); }
});

const self = {
  location: { origin: 'https://echoreader.test' },
  skipWaiting: async () => { skipped = true; },
  clients: { claim: async () => { claimed = true; } },
  addEventListener(type, fn) { listeners.set(type, fn); }
};

const env = {
  self, URL, Promise, Response: class { constructor(body, opts) { this.body = body; this.status = opts?.status || 200; this.headers = { get: k => opts?.headers?.[k] || null }; } },
  caches: {
    open: async name => ensureCache(name),
    keys: async () => [...cacheData.keys()],
    delete: async name => cacheData.delete(name),
    match: async req => {
      const key = typeof req === 'string' ? req : req.url;
      for (const map of cacheData.values()) if (map.has(key)) return map.get(key);
      return undefined;
    }
  },
  fetch: async req => {
    const url = typeof req === 'string' ? req : req.url;
    if (networkMode === 'offline') throw new Error('Network offline');
    if (url.includes('private-no-store')) return makeResponse('secret', 200, 'basic', { 'cache-control': 'no-store' });
    return makeResponse('FRESH:' + url, 200, 'basic');
  }
};
vm.createContext(env);
vm.runInContext(swSource, env);

// Seed an old shell cache and an account audiobook cache.
ensureCache('echoreader-shell-v0').put('./old.js', makeResponse('old'));
const audioCache = ensureCache('echoreader-kokoro-audio-v4-user-42');
await audioCache.put('https://echoreader.local/kokoro-audio/v4/clip1', makeResponse('ADPCM'));

// 1. Install caches shell assets and skips waiting.
let installWait;
listeners.get('install')({ waitUntil: p => { installWait = p; } });
await installWait;
assert.equal(skipped, true, 'SW calls skipWaiting on install');
assert.ok(cacheData.has('echoreader-shell-v16'), 'Versioned shell cache created');
assert.ok(cacheData.get('echoreader-shell-v16').has('./index.html'), 'index.html cached');
assert.ok(cacheData.get('echoreader-shell-v16').has('./reader-audiobook.js?v=audiobook-6'));
assert.ok(cacheData.get('echoreader-shell-v16').has('./memberships.js?v=v2-3'));
assert.ok(cacheData.get('echoreader-shell-v16').has('./reader-kokoro.js?v=kokoro-audiobook-9'));
assert.ok(cacheData.get('echoreader-shell-v16').has('./reader-piper-arabic.js?v=4'));
assert.ok(cacheData.get('echoreader-shell-v16').has('./reader-voice-picker.js?v=voice-picker-23'));
assert.ok(cacheData.get('echoreader-shell-v16').has('./reader-voice-picker.css?v=voice-picker-14'));

// 2. Activate removes old shell cache but PRESERVES audiobook caches.
let activateWait;
listeners.get('activate')({ waitUntil: p => { activateWait = p; } });
await activateWait;
assert.equal(claimed, true, 'SW claims clients on activate');
assert.equal(cacheData.has('echoreader-shell-v0'), false, 'Old shell cache deleted');
assert.equal(cacheData.has('echoreader-kokoro-audio-v4-user-42'), true, 'Audiobook cache MUST be preserved');
assert.equal((await audioCache.match('https://echoreader.local/kokoro-audio/v4/clip1')).body, 'ADPCM');

// 3. Private/API/billing/auth/non-GET/cross-origin requests are bypassed (not intercepted).
const bypassUrls = [
  { url: 'https://echoreader.test/api/subscriptions.php', method: 'GET' },
  { url: 'https://echoreader.test/api/billing.php', method: 'POST' },
  { url: 'https://echoreader.test/auth.php', method: 'GET' },
  { url: 'https://echoreader.test/app.js?token=secret123', method: 'GET' },
  { url: 'https://echoreader.test/app.js', method: 'POST' },
  { url: 'https://echoreader.test/app.js', method: 'GET', headers: { has: k => k === 'authorization' } },
  { url: 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm', method: 'GET' }
];
for (const req of bypassUrls) {
  let intercepted = false;
  listeners.get('fetch')({
    request: { method: req.method, url: req.url, mode: 'cors', headers: req.headers || { get: () => '', has: () => false } },
    respondWith: () => { intercepted = true; }
  });
  assert.equal(intercepted, false, 'Must NOT intercept: ' + req.method + ' ' + req.url);
}

// 4. Navigation offline cold start returns cached index.html.
networkMode = 'offline';
let navPromise;
listeners.get('fetch')({
  request: { method: 'GET', url: 'https://echoreader.test/', mode: 'navigate', headers: { get: k => k === 'accept' ? 'text/html' : '', has: () => false } },
  respondWith: p => { navPromise = p; }
});
const navRes = await navPromise;
assert.equal(navRes.status, 200, 'Offline navigation serves cached shell');
assert.ok(navRes.body.includes('./index.html'));

// 5. Static no-store response is NOT written to cache.
networkMode = 'ok';
let noStorePromise;
listeners.get('fetch')({
  request: { method: 'GET', url: 'https://echoreader.test/private-no-store.js', mode: 'cors', headers: { get: () => '', has: () => false } },
  respondWith: p => { noStorePromise = p; }
});
await noStorePromise;
assert.equal(cacheData.get('echoreader-shell-v16').has('https://echoreader.test/private-no-store.js'), false, 'no-store responses must never be cached');

console.log('Service Worker tests passed: shell install, update safety preserving audiobook caches, API/auth/billing/cross-origin bypass, offline cold-start navigation, and no-store guard.');

// 6. Update install with an existing active worker must wait for user Refresh (never interrupt playback/downloads).
let updateSkipped = false;
const updateSelf = {
  location: { origin: 'https://echoreader.test' },
  registration: { active: { state: 'activated' } },
  skipWaiting: async () => { updateSkipped = true; },
  clients: { claim: async () => {} },
  addEventListener(type, fn) { updateListeners.set(type, fn); }
};
const updateListeners = new Map();
const updateEnv = { ...env, self: updateSelf };
vm.createContext(updateEnv);
vm.runInContext(swSource, updateEnv);
let updateWait;
updateListeners.get('install')({ waitUntil: p => { updateWait = p; } });
await updateWait;
assert.equal(updateSkipped, false, 'Update install must wait for user Refresh when an active worker exists');
updateListeners.get('message')({ data: { type: 'SKIP_WAITING' } });
assert.equal(updateSkipped, true, 'SKIP_WAITING message triggers takeover when user confirms');
console.log('Service Worker update-deferral test passed.');
