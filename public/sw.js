// Cosplaygram service worker: сайт можно установить на телефон.
// Всегда сначала сеть; кэш — только запасной вариант без интернета. Запросы к API не кэшируются.
const CACHE = 'cg-v35';
const SHELL = ['/', '/styles.css?v=35', '/countries.js?v=35', '/i18n.js?v=35', '/themes.js?v=35', '/app.js?v=35', '/safety.js?v=35', '/favicon.svg?v=35', '/icon-192.png'];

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
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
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
