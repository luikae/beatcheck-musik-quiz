// sw.js — Leichtgewichtiger Service Worker (Network-First mit no-cache gegen veraltete Assets)

const CACHE_NAME = 'beatcheck-shell-v5';
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=5',
  './app.js?v=5',
  './spotify.js?v=5',
  './storage.js?v=5',
  './demo.js?v=5',
  './manifest.webmanifest',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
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
  const url = new URL(event.request.url);
  // Spotify-Calls und OAuth-Callbacks niemals aus dem Cache bedienen
  if (url.origin !== self.location.origin || url.searchParams.has('code')) {
    return;
  }
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});
