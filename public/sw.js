// Cosplaygram service worker: сайт можно установить на телефон.
// Всегда сначала сеть; кэш — только запасной вариант без интернета. Запросы к API и голосовые не кэшируются.
const CACHE = 'cg-v52';
const SHELL = ['/', '/styles.css?v=52', '/fonts/fonts.css?v=52', '/countries.js?v=52', '/i18n.js?v=52', '/themes.js?v=52', '/app.js?v=52', '/safety.js?v=52', '/video.js?v=52', '/catalog.js?v=52', '/favicon.svg?v=52', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || /^\/(voice|video|track)\//.test(url.pathname)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && (SHELL.includes(url.pathname + url.search) || url.pathname.startsWith('/demo/'))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/')))
  );
});
