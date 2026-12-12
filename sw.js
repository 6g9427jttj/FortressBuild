/**
 * Service worker: lets FortressBuild start without a network after the first visit.
 *
 * Strategy: network first, cache as the fallback.
 *  - Online, every file is fetched fresh, so a new release is never hidden behind an old cache
 *    and the `?v=` numbers in the page keep working as before.
 *  - Each successful response is copied into the cache. Offline, the cached copy is served.
 *  - Only same-origin GET requests are handled. The PeerJS signalling server and WebRTC traffic
 *    are never touched, so online play behaves exactly as without the service worker.
 */

const CACHE = 'fortressbuild-cache';

// Files fetched once on installation so the very first offline start works too.
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/icon.svg',
  'css/tokens.css',
  'css/base.css',
  'css/hud.css',
  'css/menu.css',
  'css/responsive.css',
  'js/main.js',
  'vendor/peerjs.min.js',
  'vendor/three.module.min.js',
  'vendor/three.core.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      // `ignoreSearch` so a cached `main.js` also answers a request for `main.js?v=10`
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
