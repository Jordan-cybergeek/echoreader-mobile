/* EchoReader versioned Service Worker for offline reading & audiobook playback.
 * Rules:
 * - Only caches same-origin static app shell assets (never /api/*, *.php, auth,
 *   billing, payment, membership, admin, or non-GET requests).
 * - Never touches or deletes echoreader-kokoro-audio-* caches on update.
 * - Network-first for HTML navigations so users get fresh releases online and
 *   still launch offline; stale-while-revalidate for static assets. */
'use strict';

var SHELL_PREFIX = 'echoreader-shell-';
var SHELL_CACHE = SHELL_PREFIX + 'v16';

var SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=echo-reader-dashboard-17',
  './theme.css?v=v2-merge-1',
  './reader-ui.css?v=cover-font-2',
  './player.css?v=player-wave-3',
  './personal-pages.css?v=profile-settings-1',
  './reader-pages.css?v=voice-picker-1',
  './reader-tour.css?v=reader-phone-8',
  './library-actions.css?v=reader-phone-8',
  './reader-notifications.css?v=reader-phone-8',
  './reader-motion.css?v=home-shelf-carousel-1',
  './reader-settings.css?v=reader-phone-9',
  './reader-voice-picker.css?v=voice-picker-14',
  './reader-audiobook.css?v=audiobook-5',
  './reader-responsive.css?v=home-shelf-carousel-1',
  './ui-icons.js?v=spectrum-7',
  './ui-sounds.js?v=mobile-ux-3',
  './reader-epub.js?v=1',
  './reader-covers.js?v=2',
  './app.js?v=integrated-5',
  './reader-motion.js?v=shelf-8',
  './ai.js?v=v2-merge-1',
  './reader-audio-codec.js?v=audiobook-1',
  './reader-kokoro-languages.js?v=2',
  './reader-kokoro.js?v=kokoro-audiobook-9',
  './reader-piper-arabic.js?v=4',
  './reader-audiobook.js?v=audiobook-6',
  './reader-voice-picker.js?v=voice-picker-23',
  './memberships.js?v=v2-3',
  './reader-samples.js?v=reader-phone-8',
  './library-actions.js?v=covers-14',
  './reader-notifications.js?v=reader-phone-8',
  './reader-pages.js?v=covers-14',
  './reader-appearance.js?v=shelf-8',
  './reader-settings.js?v=reader-phone-9',
  './reader-reading-time.js?v=reader-phone-8',
  './reader-tour.js?v=bookshelf-3',
  './app-start.js?v=reader-phone-9',
  './echo-reader-logo.jpeg?v=echo-reader-dashboard-17',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

var BLOCKED_PATH_RE = /(?:^|\/)(?:api|\.private|config)(?:\/|$)|\.php(?:$|[?#])|\/(?:auth|billing|subscriptions|payments|admin_memberships|account_admin|google_auth|google_oauth|recovery|contact|cron)/i;
var STATIC_EXT_RE = /\.(?:css|js|mjs|png|jpe?g|webp|svg|gif|ico|woff2?|mp3|wav|json)$/i;

function isPrivateOrDynamic(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (request.headers && request.headers.has && request.headers.has('authorization')) return true;
  if (BLOCKED_PATH_RE.test(url.pathname)) return true;
  if (url.search && /(?:token|code|state|session|checkout|payment|billing|signature)=/i.test(url.search)) return true;
  return false;
}

function shouldCacheResponse(response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  var cc = response.headers && response.headers.get ? String(response.headers.get('cache-control') || '') : '';
  if (/\b(?:no-store|private)\b/i.test(cc)) return false;
  return true;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      // Cache in small batches so slow mobile/HTTP1 servers never stall on 40+ parallel fetches.
      var index = 0;
      function next() {
        if (index >= SHELL_ASSETS.length) return Promise.resolve();
        var batch = SHELL_ASSETS.slice(index, index + 4);
        index += 4;
        return Promise.all(batch.map(function (asset) {
          return fetch(asset, { cache: 'no-cache' }).then(function (response) {
            if (shouldCacheResponse(response)) return cache.put(asset, response);
          }).catch(function () {});
        })).then(next);
      }
      return next();
    }).then(function () {
      // Only take over immediately on first install; updates wait for user refresh so
      // active narration or downloads are never interrupted.
      if (!self.registration || !self.registration.active) return self.skipWaiting();
      return undefined;
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        // Strictly remove only superseded shell caches. Never touch audiobook audio caches.
        if (name.indexOf(SHELL_PREFIX) === 0 && name !== SHELL_CACHE) {
          return caches.delete(name);
        }
        return undefined;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  var url;
  try { url = new URL(request.url); } catch (ignore) { return; }
  if (isPrivateOrDynamic(request, url)) return;

  // Navigation requests: network-first so updates land immediately online,
  // with offline fallback to the cached app shell.
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').indexOf('text/html') !== -1) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (shouldCacheResponse(response)) {
          var copy = response.clone();
          caches.open(SHELL_CACHE).then(function (cache) {
            cache.put('./index.html', copy).catch(function () {});
          });
        }
        return response;
      }).catch(function () {
        return caches.match('./index.html').then(function (cached) {
          return cached || caches.match('./') || new Response('EchoReader is offline and has not been cached on this device yet.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
      })
    );
    return;
  }

  // Static app assets: stale-while-revalidate.
  if (!STATIC_EXT_RE.test(url.pathname)) return;
  event.respondWith(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.match(request).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (shouldCacheResponse(response)) {
            cache.put(request, response.clone()).catch(function () {});
          }
          return response;
        }).catch(function () { return cached; });
        return cached || network;
      });
    })
  );
});
