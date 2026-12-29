const SW_APP_VERSION = 27;
const CACHE_NAME = 'openmix-web-pwa-v27';
const ASSETS = [
  './',
  './index.html',
  './app.css?v=27',
  './ble-board.js',
  './storage.js',
  './opfs-writer-worker.js',
  './zip-importer.js',
  './stretch-worker.js',
  './engine.js',
  './app.js?v=27',
  './manifest.json?v=27',
  './pwa-icon-192.png',
  './pwa-icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((c) => Promise.all(ASSETS.map((u) => fetch(u, { cache: 'no-cache' }).then((r) => r.ok ? c.put(u, r) : null).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first bypassing HTTP disk cache so GitHub Pages updates apply immediately on first reload!
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  // Never cache version.json so update checks always hit the live server!
  if (url.pathname.endsWith('/version.json')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }));
    return;
  }
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((resp) => {
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
      }
      return resp;
    }).catch(() => caches.match(e.request))
  );
});

// Background Periodic Sync (Chrome Android PWA) — notifies user even when OpenMix Web is closed!
self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'openmix-update-check') return;
  e.waitUntil((async () => {
    try {
      const resp = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Number(data?.version) > SW_APP_VERSION) {
        const label = data.label || `v${data.version}`;
        const notes = data.notes ? `${data.notes} — ` : '';
        await self.registration.showNotification(`OpenMix Web ${label} Available`, {
          body: `${notes}Tap to open and update OpenMix Web.`,
          icon: './pwa-icon-192.png',
          badge: './pwa-icon-192.png',
          tag: 'openmix-web-update',
          renotify: true,
          data: { action: 'update', url: './?applyUpdate=1', version: data.version },
        });
      }
    } catch { }
  })());
});

// Clicking an update notification opens/focuses OpenMix Web and applies the update immediately!
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  e.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if (client.url.includes('/play')) {
        await client.focus();
        if (data.action === 'update') {
          client.postMessage({ type: 'OPENMIX_APPLY_UPDATE', version: data.version });
        }
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(data.url || './');
    }
  })());
});
