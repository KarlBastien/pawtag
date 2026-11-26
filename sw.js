const CACHE_NAME = 'lazo-v2.9.8';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './db.js',
  './app.js',
  './manifest.json',
  './icons/lazo-logo.png',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './images/lazo-pets-hero.jpg',
  './images/lazo-cat.png',
  './images/lazo-dog.png',
  './images/badge-step1.svg',
  './images/badge-step2.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // 1. Only handle GET requests
  if (event.request.method !== 'GET') return;

  // 2. Only handle standard HTTP/HTTPS schemes (ignore chrome-extension://, moz-extension://, etc.)
  if (!event.request.url.startsWith('http://') && !event.request.url.startsWith('https://')) {
    return;
  }

  const requestUrl = new URL(event.request.url);

  // 3. Strictly ONLY intercept same-origin app assets (let third-party beacons/CDNs pass through)
  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // 4. Never intercept or cache backend API or dynamic endpoints
  if (requestUrl.pathname.includes('api.php') || requestUrl.pathname.includes('bu8z')) {
    return;
  }

  // 5. Safe caching strategy that never returns undefined to respondWith
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        // Fetch fresh version in background for next time without blocking
        fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache).catch(() => {});
            }).catch(() => {});
          }
        }).catch(() => {});
        return cachedResponse;
      }

      return fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache).catch(() => {});
          }).catch(() => {});
        }
        return networkResponse;
      });
    })
  );
});
