/**
 * Loona Streaming — Progressive Web App Service Worker
 * Precaches static shell, scripts, styles, ./public/assets images, and offline video assets
 * to enable 100% offline navigation (with query params), OPFS download lookup, and playback.
 */
var CACHE_NAME = 'loona-v17';
var RUNTIME_CACHE = 'loona-runtime-v17';

var PRECACHE_URLS = [
  './',
  './index.html',
  './profiles.html',
  './browse.html',
  './play.html',
  './styles.css',
  './browse.css',
  './play.css',
  './app.js',
  './browse.js',
  './play.js',
  './js/normalizer.js',
  './js/storage.js',
  './js/url-state.js',
  './js/api.js',
  './js/indexeddb.js',
  './js/opfs.js',
  './js/loader.js',
  './js/frame-thumb.js',
  './js/mach-config.js',
  './js/liquid-hud.js',
  './js/wifi-sync.js',
  './js/island-controller.js',
  './js/cast-sheet.js',
  './js/stillwater-player.js',
  './cast-sheet.css',
  './stillwater-player.css',
  './public/assets/images/loona-icon-christmas.jpg',
  './public/assets/images/loona-icon-default.jpg',
  './public/assets/images/loona-icon-grime.jpg',
  './public/assets/images/loona-splash-christmas.jpg',
  './manifest.json',
  './public/manifest.json',
  './public/icon.svg',
  './public/pwa-192x192.png',
  './public/pwa-512x512.png',
  './public/apple-touch-icon.png',
  './public/assets/images/loona-logo.svg',
  './public/assets/images/loona-logo-transparent.png',
  './public/assets/images/loona-play-ribbon.jpg',
  './public/assets/images/avatar-bw.png',
  './public/assets/images/tile-bird.png',
  './public/assets/images/tile-daffy.png',
  './public/assets/images/tile-joyce.png',
  './public/assets/images/tile-orange.png',
  './public/assets/images/tile-portrait.png',
  './public/assets/images/tile-sheep.png',
  './public/assets/images/tile-spongebob.png',
  './public/assets/images/tile-squidgame.png',
  './public/assets/videos/offline-sample.mp4'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          return cache.add(url).catch(function () {});
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (k) {
          if (k !== CACHE_NAME && k !== RUNTIME_CACHE) {
            return caches.delete(k);
          }
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function resolveHtmlFallback(pathname) {
  var lower = (pathname || '').toLowerCase();
  if (lower.indexOf('play') !== -1) return './play.html';
  if (lower.indexOf('browse') !== -1) return './browse.html';
  if (lower.indexOf('profiles') !== -1) return './profiles.html';
  if (lower.indexOf('index') !== -1 || lower === '/' || lower.endsWith('/')) return './index.html';
  return './index.html';
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (_err) {
    return;
  }

  // Never intercept blob:, data:, or non-HTTP(S) URLs
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never cache direct video stream / download endpoints
  if (url.pathname.indexOf('/api/stream') !== -1 || (url.hostname.indexOf('chartdrama-api') !== -1 && url.pathname.indexOf('/watch') !== -1)) return;
  // Bypass Mach native virtual media, OPFS byte-range, LAN proxy & mutable bundles
  if (url.pathname.indexOf('/__mach_media__') === 0 || url.pathname.indexOf('/__mach_opfs__') === 0 || url.pathname.indexOf('/__mach_file__') === 0 || url.pathname.indexOf('/__mach_lan__') === 0 || url.pathname.indexOf('/__mach_mutable__') === 0) return;

  // 1. Navigation requests (HTML pages with query params like browse.html?url=... or play.html?epKey=s1-e3)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var copy = networkResponse.clone();
          var baseKey = url.origin + url.pathname;
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(baseKey, copy).catch(function () {});
          });
        }
        return networkResponse;
      }).catch(function () {
        var fallback = resolveHtmlFallback(url.pathname);
        return caches.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          return caches.match(fallback, { ignoreSearch: true }).then(function (fb) {
            return fb || caches.match('./index.html', { ignoreSearch: true }) || caches.match('./');
          });
        });
      })
    );
    return;
  }

  // 2. Video Range requests from local precached assets (e.g. ./public/assets/videos/offline-sample.mp4)
  if (request.headers.get('range') && url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(function (cached) {
        if (!cached) return caches.match(url.pathname, { ignoreSearch: true });
        return cached;
      }).then(function (cached) {
        if (!cached) return fetch(request);
        return cached.arrayBuffer().then(function (buf) {
          var rangeHeader = request.headers.get('range');
          var bytes = rangeHeader.replace(/bytes=/, '').split('-');
          var start = parseInt(bytes[0], 10) || 0;
          var end = bytes[1] ? parseInt(bytes[1], 10) : buf.byteLength - 1;
          if (end >= buf.byteLength) end = buf.byteLength - 1;
          var chunk = buf.slice(start, end + 1);

          return new Response(chunk, {
            status: 206,
            statusText: 'Partial Content',
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
              'Content-Length': String(chunk.byteLength),
              'Accept-Ranges': 'bytes'
            }
          });
        });
      })
    );
    return;
  }

  // 3. API metadata requests to movies-worker (feeds, search, details/URL): Network first, falling back to runtime cache
  if (url.hostname.indexOf('movies-worker') !== -1) {
    event.respondWith(
      fetch(request).then(function (res) {
        if (res && res.status === 200) {
          var clone = res.clone();
          caches.open(RUNTIME_CACHE).then(function (c) {
            c.put(request, clone).catch(function () {});
          });
        }
        return res;
      }).catch(function () {
        return caches.match(request);
      })
    );
    return;
  }

  // 4. Same-origin code/styles/manifest: Network First with Cache fallback so updates apply immediately
  var isSameOrigin = url.origin === self.location.origin;
  if (isSameOrigin && /\.(?:html|js|css|json)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request).then(function (networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, clone).catch(function () {});
          });
        }
        return networkResponse;
      }).catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (cached) {
          return cached || Response.error();
        });
      })
    );
    return;
  }

  // 5. Remaining same-origin static assets & external poster images: Cache First with background refresh
  var targetCache = isSameOrigin ? CACHE_NAME : RUNTIME_CACHE;

  event.respondWith(
    caches.match(request, { ignoreSearch: isSameOrigin }).then(function (cached) {
      var fetchPromise = fetch(request).then(function (networkResponse) {
        if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
          var clone = networkResponse.clone();
          caches.open(targetCache).then(function (cache) {
            cache.put(request, clone).catch(function () {});
          });
        }
        return networkResponse;
      }).catch(function () {
        return cached || Response.error();
      });

      return cached || fetchPromise;
    })
  );
});
