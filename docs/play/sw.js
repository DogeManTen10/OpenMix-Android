const CACHE_NAME = 'openmix-web-pwa-v16';
const ASSETS = [
  './',
  './index.html',
  './app.css',
  './ble-board.js',
  './storage.js',
  './opfs-writer-worker.js',
  './zip-importer.js',
  './stretch-worker.js',
  './engine.js',
  './app.js',
  './manifest.json',
  './pwa-icon-192.png',
  './pwa-icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first with offline cache fallback so code updates apply immediately on first reload!
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((resp) => {
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
      }
      return resp;
    }).catch(() => caches.match(e.request))
  );
});
