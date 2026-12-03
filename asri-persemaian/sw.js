const CACHE_NAME = 'asri-persemaian-v21';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './data.js',
  './db.js',
  './xlsx-export.js',
  './reports.js',
  './app.js',
  './manifest.json',
  './logo-asri.png',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Jangan cache request ke Google Apps Script
  if (url.origin !== self.location.origin) return;

  // Network-first: ambil versi terbaru saat online, pakai cache saat offline
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
