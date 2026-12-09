/**
 * Loona Streaming — Progressive Web App Service Worker
 * Precaches static shell, scripts, styles, images, and offline video assets
 * to enable 100% offline navigation, download testing, and media playback.
 */
var CACHE_NAME = 'loona-v2';
var RUNTIME_CACHE = 'loona-runtime-v2';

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
  './js/opfs.js',
  './js/indexeddb.js',
  './manifest.json',
  './icon.svg',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './apple-touch-icon.png',
  './assets/images/loona-logo.svg',
  './assets/images/loona-logo-transparent.png',
  './assets/images/loona-play-ribbon.jpg',
  './assets/images/witcher-bg.png',
  './assets/images/geralt-popout.png',
  './assets/images/cw-witcher.png',
  './assets/images/cw-stocks.png',
  './assets/images/cw-interior.png',
  './assets/images/ep-witcher-1.png',
  './assets/images/profile-stella.png',
  './assets/images/profile-hendrix.png',
  './assets/images/profile-laurie.png',
  './assets/images/profile-baby.png',
  './assets/images/profile-hat.png',
  './assets/images/avatar-bw.png',
  './assets/videos/offline-sample.mp4'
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

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);

  // 1. Navigation requests (HTML pages): Stale-While-Revalidate with offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var copy = networkResponse.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copy);
          });
        }
        return networkResponse;
      }).catch(function () {
        return caches.match(request).then(function (cached) {
          if (cached) return cached;
          if (url.pathname.indexOf('play') !== -1) return caches.match('./play.html');
          if (url.pathname.indexOf('browse') !== -1) return caches.match('./browse.html');
          if (url.pathname.indexOf('profiles') !== -1) return caches.match('./profiles.html');
          return caches.match('./index.html') || caches.match('./');
        });
      })
    );
    return;
  }

  // 2. Video Range requests from local precached assets (e.g. offline-sample.mp4)
  if (request.headers.get('range') && url.origin === self.location.origin) {
    event.respondWith(
      caches.match(url.pathname).then(function (cached) {
        if (!cached) return fetch(request);
        return cached.arrayBuffer().then(function (buf) {
          var rangeHeader = request.headers.get('range');
          var bytes = rangeHeader.replace(/bytes=/, '').split('-');
          var start = parseInt(bytes[0], 10) || 0;
          var end = bytes[1] ? parseInt(bytes[1], 10) : buf.byteLength - 1;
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

  // 3. API requests to movies-worker: Network first, falling back to runtime cache
  if (url.hostname.indexOf('movies-worker') !== -1 && url.pathname.indexOf('/api/stream') === -1) {
    event.respondWith(
      fetch(request).then(function (res) {
        if (res && res.status === 200) {
          var clone = res.clone();
          caches.open(RUNTIME_CACHE).then(function (c) {
            c.put(request, clone);
          });
        }
        return res;
      }).catch(function () {
        return caches.match(request);
      })
    );
    return;
  }

  // 4. All other static resources (scripts, styles, images): Cache First with background refresh
  event.respondWith(
    caches.match(request).then(function (cached) {
      var fetchPromise = fetch(request).then(function (networkResponse) {
        if (networkResponse && networkResponse.status === 200) {
          var clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, clone);
          });
        }
        return networkResponse;
      }).catch(function () {
        return null;
      });

      return cached || fetchPromise;
    })
  );
});
