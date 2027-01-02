// Cosplaygram service worker: сайт можно установить на телефон, без интернета открывается оболочка, а не пустая страница.
// Файлы с версией (?v=NN) и шрифты берём из кэша: они не меняются. Страницу — сначала из сети.
// Запросы к API, фото участников, голосовые, видео и музыка не кэшируются.
const CACHE = 'cg-v68';
const SHELL = ['/', '/styles.css?v=68', '/fonts/fonts.css?v=68', '/themes.js?v=68', '/resilience.js?v=68', '/countries.js?v=68', '/i18n.js?v=68',
  '/shared/urls.js?v=68', '/shared/names.js?v=68', '/shared/search.js?v=68', '/splash.js?v=68', '/splash/crown-still.webp?v=68', '/story.js?v=68', '/feed.js?v=68', '/inbox.js?v=68', '/app.js?v=68', '/account.js?v=68', '/safety.js?v=68', '/video.js?v=68', '/catalog.js?v=68',
  '/favicon.svg?v=68', '/icon-192.png', '/fonts/dela-gothic-one-cyrillic-400-normal.woff2', '/fonts/geologica-cyrillic-wght-normal.woff2'];
const NAV_WAIT = 6000; // мс: если сеть есть, но почти не отвечает, показываем сохранённую оболочку

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

const save = (req, res) => { if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); } return res; };

// Страница приложения одна на все адреса. Сохраняем ту, что открыта по «/»: у /u/… и /p/… своё описание для соцсетей
async function page(req, isApp) {
  const shell = () => caches.match('/');
  const net = fetch(req).then((res) => {
    // сайт перезапускается (502–504): лучше открыть сохранённую оболочку, чем страницу ошибки сервера
    if (res.status >= 502 && res.status <= 504) return shell().then((s) => s || res);
    return isApp ? save('/', res) : res;
  });
  if (!isApp) return net.catch(() => shell().then((s) => s || Response.error()));
  const late = new Promise((r) => setTimeout(r, NAV_WAIT)).then(shell).then((s) => s || net);
  return Promise.race([net, late]).catch(() => shell().then((s) => s || Response.error()));
}
const cacheFirst = (req) => caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res)));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || /^\/(api|voice|video|track|img)\//.test(url.pathname)) return;
  if (req.mode === 'navigate') return e.respondWith(page(req, url.pathname === '/'));
  // Версия в адресе должна совпадать с версией этого кэша: файлы новой версии сюда не попадают
  if (SHELL.includes(url.pathname + url.search) || url.pathname.endsWith('.woff2')) return e.respondWith(cacheFirst(req));
  if (url.pathname.startsWith('/demo/')) e.respondWith(fetch(req).then((res) => save(req, res)).catch(() => caches.match(req).then((r) => r || Response.error())));
});
