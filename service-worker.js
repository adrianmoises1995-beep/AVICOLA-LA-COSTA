const CACHE_NAME = 'avicola-la-costa-v1.21.5';

const APP_SHELL = [
  './',
  './index.html',
  './tablero.html',
  './pedir.html',
  './manifest.json',
  './css/styles.css',
  './js/firebase-env.js',
  './js/firebase-config.js',
  './js/auth.js',
  './js/auth-ui.js',
  './js/store.js',
  './js/audit-ui.js',
  './js/receipts.js',
  './js/notifications-ui.js',
  './js/calculations.js',
  './js/galpon-modals.js',
  './js/excel-export.js',
  './js/ui-helpers.js',
  './js/views-campo.js',
  './js/views-admin.js',
  './js/views-stats.js',
  './js/views-dashboard.js',
  './js/dashboard-app.js',
  './js/views-config.js',
  './js/app.js',
  './assets/farm-hero.jpg',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png'
];

const CACHEABLE_CDN_HOSTS = [
  'www.gstatic.com',
  'cdn.sheetjs.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        return clients[0].focus();
      }
      return self.clients.openWindow('./index.html');
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept API or Firestore / Google API network calls.
  if (
    (url.origin === self.location.origin && url.pathname.startsWith('/api/')) ||
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com')
  ) {
    return;
  }

  // Same-origin app shell: network-first for HTML/config so updates propagate, cache-first/fallback for offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // External versioned SDKs (Firebase gstatic, SheetJS): cache-first, populate cache when online
  if (CACHEABLE_CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});
