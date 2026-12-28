// Cosplaygram — клиент (чистый JS, без сборки). Темы персонажей — в themes.js (window.CG).
'use strict';

/* ================= утилиты ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = () => $('#view');
const isMobile = () => matchMedia('(max-width: 860px)').matches;
const state = { me: null, meUnknown: true, more: null, unread: 0, unreadDm: 0, groups: [], timers: {}, installEvt: null, observer: null, cleanup: null };

const S = window.CGStable;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NO_NET = 'Нет соединения с интернетом. Проверьте сеть и попробуйте ещё раз.';
// Переход между разделами. У каждого свой номер: ответы на запросы прошлой страницы отменяются
// и не могут перерисовать новую
let nav = { id: 0, ctl: new AbortController() };
const inflight = new Map();
/* Запрос к серверу.
   Чтение (GET): до двух повторов при обрыве и во время обновления сайта (502–504), одинаковые запросы объединяются,
   при уходе со страницы отменяется (keep: true — не отменять: профиль, темы, счётчики).
   Запись: без повторов; одинаковая отправка, пока первая ещё идёт (двойное нажатие), не уходит второй раз. */
function api(path, opts = {}) {
  const method = opts.method || (opts.body ? 'POST' : 'GET');
  const get = method === 'GET';
  const body = opts.body ? JSON.stringify(opts.body) : undefined;
  if (!get && !body) return request(path, method, body, opts);
  const key = [method, path, body || '', get && !opts.keep ? nav.id : ''].join(' ');
  const same = inflight.get(key);
  if (same) return same;
  const run = request(path, method, body, opts).finally(() => { if (inflight.get(key) === run) inflight.delete(key); });
  inflight.set(key, run);
  return run;
}
async function request(path, method, body, opts) {
  const get = method === 'GET';
  const leave = get && !opts.keep ? nav.ctl.signal : null;
  let res;
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    leave?.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(stop, get ? 25000 : 180000);
    let failed = false;
    try {
      res = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body, credentials: 'same-origin', signal: ctl.signal });
    } catch { failed = true; }
    clearTimeout(timer);
    leave?.removeEventListener('abort', stop);
    if (leave?.aborted) { inflight.forEach((v, k) => { if (k.startsWith('GET ' + path + ' ')) inflight.delete(k); }); return new Promise(() => {}); } // человек уже на другой странице
    if (!failed && ![502, 503, 504].includes(res.status)) break;
    if (get && attempt < 2 && navigator.onLine !== false) { await sleep(attempt ? 1500 : 500); if (!leave?.aborted) continue; return new Promise(() => {}); }
    const e = new Error(failed ? NO_NET : 'Сайт обновляется. Попробуйте ещё раз через минуту.');
    e.status = failed ? 0 : res.status;
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (leave?.aborted) return new Promise(() => {});
  const quiet = opts.quiet || /^\/(auth|password)\//.test(path);
  if (res.status === 401 && !state.me && !['/login', '/register', '/me'].includes(path) && !quiet) setTimeout(() => openAuth('register'), 0);
  if (res.status === 401 && state.me && !['/login', '/register', '/me/password'].includes(path) && !quiet) {
    state.me = null;
    toast('Сессия закончилась. Войдите снова.');
    setTimeout(route, 0);
  }
  // Сайт переехал на другой адрес, а страница открыта со старого: обновляем её, и сервер перенесёт вместе со входом.
  // Фоновые запросы и отправку формы не трогаем, чтобы не стереть то, что человек пишет
  if (data.code === 'moved' && get && (!opts.keep || !window.CGReady)) {
    let again = true;
    try { again = !!sessionStorage.getItem('cg-moved'); sessionStorage.setItem('cg-moved', '1'); } catch {}
    if (again) location.replace(data.to + location.pathname + location.search + location.hash); else location.reload();
    return new Promise(() => {});
  }
  // опасное действие в админ-панели: спрашиваем пароль и повторяем запрос
  if (data.code === 'confirm' && !opts.confirmed) {
    await confirmIdentity();
    return request(path, method, body, { ...opts, confirmed: true });
  }
  if (!res.ok) {
    const e = new Error(data.error || 'Не получилось. Попробуйте ещё раз.');
    e.status = res.status;
    throw e;
  }
  return data;
}
// Сервер ответил, что записи нет или она закрыта. Обрыв сети и ошибка сервера — не «не найдено»
const isGone = (e) => [400, 403, 404, 410].includes(e?.status);
// Текст ошибки в блоке формы (.error)
const showErr = (el, text) => { el.textContent = text; el.hidden = false; };
const errorBox = (e, id = 'retry', title = 'Не удалось загрузить') => `<div class="empty" role="alert"><h2>${title}</h2><p>${esc(e.message)}</p><button class="btn" id="${id}">Повторить</button></div>`;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2800);
}

const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 10, b = Math.abs(n) % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many;
};
/* ---------- страны ---------- */
const C = window.COUNTRIES;
const flag = (code) => (C.valid(code) ? C.flag(code) : '');
// «🇯🇵 Токио» / «🇯🇵 Япония» / «Токио»
const place = (x) => { const f = flag(x?.country); const c = x?.city || (f ? C.name(x.country) : ''); return c ? (f ? f + ' ' : '') + esc(c) : ''; };
const countryOptions = (value, empty = 'Не указана') =>
  `<option value="">${empty}</option>` + C.sorted().map(([c, n]) => `<option value="${c}" ${c === value ? 'selected' : ''}>${C.flag(c)} ${n}</option>`).join('');
// Фильтр-список: каждый вариант — адрес страницы с этим фильтром. items: [адрес, подпись, выбран]
const navSelect = (label, items) => `<label class="fsel"><span class="sr-only">${label}</span><select data-nav aria-label="${label}">${items.map(([href, text, on]) => `<option value="${esc(href)}"${on ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>${ic.down}</label>`;
const countrySelect = (codes, current, href) => navSelect('Страна', [[href(''), 'Весь мир', !current],
  ...[...new Set([state.me?.country, ...codes].filter((c) => C.valid(c)))].map((c) => [href(c), `${C.flag(c)} ${C.name(c)}`, c === current])]);
document.addEventListener('change', (e) => {
  const s = e.target.closest?.('select[data-nav]');
  if (!s) return;
  state.refocus = s.getAttribute('aria-label'); // страница перерисуется — вернём фокус на тот же список
  location.hash = s.value;
});
// Вкладки-ссылки. items: [адрес, подпись, выбрана]; активную отмечает строчка (moveMark)
const textTabs = (label, items) => `<nav class="ttabs" aria-label="${label}">${items.map(([href, text, on]) => `<a href="${href}"${on ? ' aria-current="true"' : ''}>${text}</a>`).join('')}</nav>`;
// Строчка под активной вкладкой переезжает с прежнего места на новое; при «меньше движения» — сразу на месте
const marks = {};
function moveMark(box, key) {
  const on = box && box.querySelector('[aria-current]:not([aria-current="false"]), [aria-pressed="true"]');
  if (!box) return;
  let m = box.querySelector(':scope > .mark');
  if (!on || !on.offsetWidth) { m?.remove(); delete marks[key]; return; }
  if (!m) { m = document.createElement('i'); m.className = 'mark'; m.setAttribute('aria-hidden', 'true'); box.append(m); }
  const now = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
  const was = marks[key];
  marks[key] = now;
  Object.assign(m.style, { left: now.x + 'px', top: now.y + 'px', width: now.w + 'px', height: now.h + 'px' });
  if (!was || reducedMotion() || (was.x === now.x && was.y === now.y)) return;
  m.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px) scaleX(${was.w / now.w})` }, { transform: 'none' }],
    { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function ago(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'только что';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} мин назад`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}
const hhmm = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
function dayLabel(ts) {
  const d = new Date(ts), t = new Date();
  if (d.toDateString() === t.toDateString()) return 'Сегодня';
  const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

async function copyText(text, okMsg = 'Ссылка скопирована') {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { toast('Скопируйте ссылку: ' + text); }
}
function share(path, title) {
  // #/u/ник → /u/ник: такие ссылки показывают превью в Instagram и Telegram
  const m = /^#\/(u|p|e)\/(.+)$/.exec(path);
  const url = location.origin + '/' + (m ? `${m[1]}/${m[2]}` : path);
  if (navigator.share && isMobile()) navigator.share({ title: title || 'Cosplaygram', url }).catch(() => {});
  else copyText(url);
}

function readImage(file, max = 1440) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('Выберите фото: JPG, PNG или WEBP'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось открыть фото. Попробуйте другой файл.')); };
    img.src = url;
  });
}

/* ================= иконки ================= */
const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ic = {
  more: I('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
  lock: I('<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>'),
  home: I('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  needle: I('<path d="M4 20 18 6"/><ellipse cx="19.5" cy="4.5" rx="1.6" ry="2.6" transform="rotate(45 19.5 4.5)"/><path d="M8 13c-3 1-4 4-2 5s5-1 6-3" stroke-dasharray="2 2.4"/>'),
  calendar: I('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  forum: I('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14.5h4"/>'),
  users: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.6c1.8.8 3 2.6 3.5 5.4"/>'),
  search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  bell: I('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>'),
  mail: I('<path d="M21 4 3 11l7 3 3 7z"/><path d="m10 14 4-4"/>'),
  letter: I('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6.5L20.5 7"/>'),
  heart: I('<path d="M12 20s-7.5-4.6-9.2-9.3C1.6 7.3 4 4 7.4 4c2 0 3.6 1.1 4.6 2.7C13 5.1 14.6 4 16.6 4 20 4 22.4 7.3 21.2 10.7 19.5 15.4 12 20 12 20z"/>'),
  comment: I('<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z"/>'),
  save: I('<path d="M6 3.5h12v17l-6-4.2-6 4.2z"/>'),
  bag: I('<path d="M5.5 8h13l-1 12.5h-11z"/><path d="M9 8a3 3 0 0 1 6 0"/>'),
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1-4.5-4.3 6.1-.8z"/></svg>',
  user: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  trash: I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  flag: I('<path d="M5 21V4h11l-1.5 4L16 12H5"/>'),
  edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  share: I('<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
  logout: I('<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.07-.4.1-.8.1-1.2z"/>'),
  shield: I('<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/>'),
  back: I('<path d="m15 5-7 7 7 7"/>'),
  right: I('<path d="m9 5 7 7-7 7"/>'),
  left: I('<path d="m15 5-7 7 7 7"/>'),
  up: I('<path d="m6 15 6-6 6 6"/>'),
  down: I('<path d="m6 9.5 6 6 6-6"/>'),
  check: I('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  trophy: I('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'),
  link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  verified: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path d="m8.4 12.2 2.5 2.5 4.7-4.9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>'),
  palette: I('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.3-1-1.6-1-2.7 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>'),
  phone: I('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  image: I('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>'),
  eye: I('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: I('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  send: I('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  tag: I('<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.3 6.3a1.4 1.4 0 0 1-2 0z"/><circle cx="8" cy="8" r="1.4"/>'),
  ticket: I('<path d="M4 6h16v3.5a2.5 2.5 0 0 0 0 5V18H4v-3.5a2.5 2.5 0 0 0 0-5z"/><path d="M14 6v12" stroke-dasharray="2 2.4"/>'),
  form: I('<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h6.5M9 15h4"/>'),
  clock: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  video: I('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10.5 5-3v9l-5-3"/>'),
  mic: I('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" x="6.5" y="5" width="4" height="14" rx="1.2"/><rect fill="currentColor" x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
  pin: I('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'),
  mask: I('<path d="M4 4.5 8.5 8h7L20 4.5V12c0 4.6-3.8 7.6-8 8.5-4.2-.9-8-3.9-8-8.5z"/><path d="m7.8 12 2.7 1.2M16.2 12l-2.7 1.2M10.8 17h2.4"/>'),
  camera: I('<path d="M4 8h3.6L9 5.5h6L16.4 8H20a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.4"/>'),
  tent: I('<path d="M12 6.5 3.5 20h17z"/><path d="M12 6.5V3l3.5 1.2L12 5.4M12 12l-3 8M12 12l3 8"/>'),
  scales: I('<path d="M12 4v16M8 20h8M5 7h14"/><path d="M5 7l-2.5 6a2.7 2.7 0 0 0 5 0zM19 7l-2.5 6a2.7 2.7 0 0 0 5 0z"/>'),
  horn: I('<path d="M4 10v4h3l9 4.5v-13L7 10zM8 14l1.5 5h2"/><path d="M19 9.8a4 4 0 0 1 0 4.4"/>'),
  layers: I('<rect x="7" y="7" width="13" height="13" rx="2.5" fill="currentColor"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>'),
};

/* ================= люди и персонажи ================= */
const SOURCES = { anime: 'Аниме', manga: 'Манга', book: 'Книга', film: 'Фильм', game: 'Игра', original: 'Ориджинал' };
const LEGACY = { lapis: '#4F63E8', turquoise: '#1BA79D', garnet: '#D93D62', saffron: '#D4931C', violet: '#7C58E6', jade: '#2E9A63' };
const themeOf = (u) => CG.get(u?.theme || 'classic');
function ava(u, size = 36) {
  if (!u) return `<span class="ava" style="--s:${size}px"></span>`;
  const t = u.theme ? CG.get(u.theme) : null;
  const st = t ? `--a:${t.accent};--o:${t.onAccent}` : `--a:${LEGACY[u.color] || '#4F63E8'};--o:#fff`;
  const inner = u.avatar ? `<img src="${esc(S.thumb(u.avatar, 160))}" alt="" loading="lazy" decoding="async">` : esc((u.name || u.username || '?').trim().charAt(0).toUpperCase() || '?');
  return `<span class="ava" style="--s:${size}px;${st}">${inner}</span>`;
}
const userLink = (u) => `#/u/${encodeURIComponent(u?.username || '')}`;
// Роли и галочка подтверждённого аккаунта
const isMod = (u) => ['admin', 'dev'].includes(u?.role);
const ROLE_LABEL = { dev: 'Разработчик', admin: 'Модератор' };
const vmark = (u) => (u?.verified || u?.role === 'dev' ? `<span class="vmark" title="Подтверждённый аккаунт" aria-label="Подтверждённый аккаунт">${ic.verified}</span>` : '') +
  (u?.plan === 'pro' || u?.plan === 'max' ? `<span class="pmark ${u.plan}" title="Подписка «${u.plan === 'max' ? 'Макс' : 'Про'}»">${u.plan === 'max' ? 'Макс' : 'Про'}</span>` : '');
const rolePill = (u) => (ROLE_LABEL[u?.role] ? `<span class="pill role-${u.role}">${ROLE_LABEL[u.role]}</span>` : '');
// Роль на сайте: каждый выбирает сам. Заказы принимают только мастера и фотографы
const KINDS = {
  cosplayer: { icon: ic.mask, name: 'Косплеер', many: 'Косплееры', hint: 'Создаю образы и выступаю', sub: 'Создают образы и выступают на фестивалях' },
  master: { icon: ic.needle, name: 'Мастер', many: 'Мастера', hint: 'Шью, делаю парики, реквизит или грим на заказ', sub: 'Шьют костюмы, делают парики, реквизит и грим на заказ' },
  photographer: { icon: ic.camera, name: 'Фотограф', many: 'Фотографы', hint: 'Снимаю косплей', sub: 'Снимают косплей: фотосессии и съёмка на фестивалях' },
  organizer: { icon: ic.tent, name: 'Организатор', many: 'Организаторы', hint: 'Провожу фестивали и сходки', sub: 'Проводят фестивали, конкурсы и сходки' },
  fan: { icon: ic.eye, name: 'Зритель', many: 'Зрители', hint: 'Смотрю и поддерживаю', sub: 'Смотрят, болеют и поддерживают косплееров' },
};
const SELLERS = ['master', 'photographer'];
const isSeller = (u) => SELLERS.includes(u?.kind);
const kindOf = (u) => KINDS[u?.kind] || KINDS.cosplayer;
const kindPill = (u) => `<span class="pill kind-pill">${kindOf(u).icon}${kindOf(u).name}</span>`;
const kindPick = (cur = 'cosplayer', id = 'kp') => `<fieldset class="kind-pick" id="${id}"><legend class="label">Кто вы на Cosplaygram?</legend>
  <div class="kind-grid">${Object.entries(KINDS).map(([k, v]) => `<label class="kind-opt"><input type="radio" name="kind" value="${k}" ${k === cur ? 'checked' : ''}>
    <span class="ko-i" aria-hidden="true">${v.icon}</span><span class="ko-t"><b>${v.name}</b><small>${v.hint}</small></span></label>`).join('')}</div>
  <p class="hint">Роль можно сменить в настройках. Принимать заказы могут мастера и фотографы.</p></fieldset>`;
const SOCIAL = { instagram: ['Instagram', 'https://instagram.com/'], tiktok: ['TikTok', 'https://www.tiktok.com/@'], telegram: ['Telegram', 'https://t.me/'], vk: ['VK', 'https://vk.com/'], youtube: ['YouTube', 'https://www.youtube.com/@'] };
const ACH = { place: [ic.trophy, 'Призовое место'], jury: [ic.scales, 'Жюри'], guest: [ic.mic, 'Приглашённый гость'], organizer: [ic.horn, 'Организатор'], other: [ic.star, 'Другое'] };
const CUR = { KZT: '₸', RUB: '₽', UZS: 'сум', KGS: 'сом', USD: '$', EUR: '€' };
const curFor = (country) => ({ KZ: 'KZT', RU: 'RUB', UZ: 'UZS', KG: 'KGS', BY: 'RUB' }[country] || 'USD');
const priceText = (s) => (s.price ? `от ${s.price.toLocaleString('ru-RU')} ${CUR[s.currency] || s.currency}` : 'Цена договорная');
const stars = (n) => `<span class="stars" aria-label="Оценка ${n} из 5">${[1, 2, 3, 4, 5].map((i) => `<span class="${i <= Math.round(n) ? 'on' : ''}">${ic.star}</span>`).join('')}</span>`;
const rateText = (avg, n) => (n ? `★ ${String(avg).replace('.', ',')} · ${n} ${plural(n, 'отзыв', 'отзыва', 'отзывов')}` : '');
const who = (u, sub, size = 36) =>
  `<a class="who" href="${userLink(u)}">${ava(u, size)}<span class="t"><b>${esc(u?.name || u?.username)}${vmark(u)}</b><span>@${esc(u?.username)}${sub ? ' · ' + esc(sub) : ''}</span></span></a>`;

// Фото персонажа. Показываем только фото косплея с понятным происхождением:
//  1) обложка модератора — с автором, лицензией и источником (сервер отдаёт только такие);
//  2) свободное фото с Wikimedia Commons (автор, лицензия, страница файла в credits.json);
//  3) косплей участника из его публикации.
// На карточке — изображение персонажа (chars/art), без него — эмблема из мотивов; фото косплея — внутри карточки.
// Ответ: { src, kind: 'cosplay', credit, href? } — credit всегда показывается рядом с фото.
const charData = { site: {}, commons: {}, art: new Set(), artCredits: {}, loaded: false, failed: false };
async function loadChars(force) {
  if (charData.loaded && !force) return charData;
  const [site, commons, art, artCredits] = await Promise.all([
    state.me ? api('/characters', { keep: true }).then((r) => r.characters).catch(() => null) : null, // гостю данные участников не нужны
    fetch('/chars/credits.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('/chars/art.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch('/chars/art-credits.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  Object.assign(charData, { site: site || {}, commons: commons || {}, art: new Set(art), artCredits: artCredits || {}, loaded: true, failed: !site && !commons });
  return charData;
}
const charStats = (id) => charData.site[id] || { cosplays: 0, fans: 0 };

// Изображение самого персонажа (арт из chars/art, у 122 из 125). Права — у правообладателей произведения
const charPic = (t) => (charData.art.has(t.id) ? `/chars/art/${t.id}.jpg` : '');
const charIcon = (t, cls = '') => (charPic(t) ? `<img class="ch-art ${cls}" src="${charPic(t)}" alt="${esc(charName(t))}" loading="lazy" decoding="async">`
  : isBaseTheme(t.id) ? '<img class="ch-logo" src="/favicon.svg?v=63" alt="Cosplaygram">' : emblem(t));
// Запасной вариант для персонажа без изображения: первая буква имени шрифтом и цветом его темы
const emblem = (t) => `<b aria-hidden="true">${esc((charName(t) || '?').trim().charAt(0).toUpperCase())}</b>`;

function charCard(t, on) {
  const st = charStats(t.id);
  // Под каждой карточкой одинаковые три строки: имя, произведение, раздел и число косплеев
  const work = t.from ? charWork(t) : t.custom ? 'Свой персонаж' : 'Стиль Cosplaygram';
  const kind = `${t.cat ? CG.CATS[t.cat] : t.custom ? 'Свои' : 'Классика'} · ${st.cosplays ? `${st.cosplays} ${plural(st.cosplays, 'косплей', 'косплея', 'косплеев')}` : 'косплеев пока нет'}`;
  return `<button type="button" class="char ${on ? 'on' : ''} ${charPic(t) ? 'has-photo' : ''}" data-char="${t.id}" style="${CG.styleAttr(t)}" aria-pressed="${!!on}" aria-label="${esc(charName(t))}${t.from ? ', ' + esc(charWork(t)) : ''}">
    <span class="art">${charIcon(t)}${st.cosplays ? `<span class="cnt">${ic.image}${st.cosplays}</span>` : ''}<span class="sw"><i style="background:${t.accent}"></i><i style="background:${t.accent2}"></i><i style="background:${t.ink}"></i></span></span>
    <span class="meta"><span class="nm notranslate" translate="no">${esc(charName(t))}</span><span class="fr notranslate" translate="no" title="${esc(work)}">${esc(work)}</span><span class="fr k">${esc(kind)}</span></span>
    <span class="ok">${ic.check}</span></button>`;
}
const CHAR_TABS = [['', 'Популярные'], ['anime', 'Аниме'], ['manga', 'Манга'], ['book', 'Книги'], ['film', 'Фильмы и сериалы'], ['game', 'Игры'], ['classic', 'Классика']];
const charTabList = () => (state.me ? [CHAR_TABS[0], ['mine', 'Свои'], ...CHAR_TABS.slice(1)] : CHAR_TABS);
// Персонажи вкладки cat ('' — весь каталог), с поиском по всем названиям (см. shared/search.js).
// Поиск идёт внутри выбранной вкладки; на «Популярных» — по всему каталогу.
const inCat = (t, cat) => (cat === '' ? true : cat === 'classic' ? !t.cat : cat === 'mine' ? t.custom && t.mine : t.cat === cat);
// Язык интерфейса. Имена персонажей и названия произведений показываем официальными
// (русские — из themes.js, на других языках — международные из shared/names.js) и не отдаём
// машинному переводчику: он переводит названия дословно.
const LANG = CGLang.current();
const charName = (t) => CGNames.name(t, LANG);
const charWork = (t) => CGNames.work(t, LANG);
const nt = (text) => `<span class="notranslate" translate="no">${esc(text)}</span>`;
// Текст участника (подпись, комментарий, «о себе», форум) показываем так, как он написан:
// автоматический перевод страницы его не трогает. Перевести можно отдельной ссылкой —
// текст уйдёт в Google Переводчик только по нажатию. Личные сообщения перевода не получают вовсе.
const ugcAttr = 'class="ugc notranslate" translate="no"';
const mtLink = (text) => (LANG === 'ru' || !String(text || '').trim()
  ? ''
  : `<a class="mt-link small" href="https://translate.google.com/?sl=auto&tl=${encodeURIComponent(LANG)}&op=translate&text=${encodeURIComponent(String(text).slice(0, 4500))}" target="_blank" rel="noopener noreferrer nofollow">Перевести в Google Переводчике</a>`);

function charsFor(cat, query = '') {
  // свои персонажи участников видны всем после проверки модератором; свои — всегда во вкладке «Свои»
  const visible = CG.THEMES.filter((t) => t.id !== 'my-preview' && (!t.custom || t.status === 'public' || t.mine));
  let list = visible.filter((t) => inCat(t, cat) && (cat === 'mine' || !t.custom || t.status === 'public'));
  const qq = query.trim();
  if (qq) return CGSearch.search(list.map((t) => ({ item: t, terms: CGNames.searchTerms(t) })), qq);
  if (cat === '') {
    // «Популярные»: сначала те, кого чаще косплеят и выбирают на Cosplaygram, затем общий рейтинг каталога
    const rank = (t) => charStats(t.id).cosplays * 3 + charStats(t.id).fans;
    const order = new Map(CG.THEMES.map((t, i) => [t.id, i]));
    list = [...list].sort((a, b) => (!a.cat) - (!b.cat) || rank(b) - rank(a) || order.get(a.id) - order.get(b.id));
  }
  return list;
}
const charTabs = () => `<div class="csearch"><label class="sr-only" for="cs-${charTabs.n = (charTabs.n || 0) + 1}">Найти персонажа или произведение</label>
    <input class="input" type="search" id="cs-${charTabs.n}" data-csearch placeholder="Персонаж или произведение, например Miku" autocomplete="off" enterkeyhint="search">
    <button type="button" class="iconbtn csearch-x" data-cclear hidden aria-label="Очистить поиск">${ic.close}</button></div>
  <div class="chips" role="group" aria-label="Категории персонажей">${charTabList().map(([k, v], i) => `<button type="button" class="chip ${i ? '' : 'on'}" data-ctab="${k}" aria-pressed="${!i}">${v}</button>`).join('')}</div>
  <p class="csearch-status small muted" data-cstatus role="status" aria-live="polite"></p>`;

// Сетка выбора: поиск, вкладки и живой предпросмотр темы. holder хранит выбор в data-sel.
// limit — сколько персонажей показать сразу (на главной для гостей); остальные по кнопке.
// В поиске показываем всех найденных.
function bindCharPicker(holder, onPick, { limit = 0 } = {}) {
  let cat = '';
  let expanded = false;
  const grid = $('.char-grid', holder);
  const search = $('[data-csearch]', holder);
  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn char-more';
  moreBtn.hidden = true;
  moreBtn.onclick = () => { expanded = true; draw(); };
  grid.after(moreBtn);
  const status = $('[data-cstatus]', holder);
  const clearBtn = $('[data-cclear]', holder);
  const catName = () => (charTabList().find(([k]) => k === cat) || [, ''])[1];
  const draw = () => {
    const q = (search?.value || '').trim();
    const all = charsFor(cat, q);
    if (clearBtn) clearBtn.hidden = !q;
    // где ищем и сколько нашли — чтобы было ясно, что поиск идёт внутри вкладки
    if (status) {
      const where = cat === '' ? 'по всему каталогу' : `в разделе «${catName()}»`;
      status.innerHTML = q ? `${all.length ? `Найдено ${where}: ${all.length}` : `Ничего не найдено ${where}`}.${cat !== '' ? ' <button type="button" class="link-btn" data-call>Искать по всему каталогу</button>' : ''}` : '';
      $('[data-call]', status)?.addEventListener('click', () => selectTab(''));
    }
    const clip = limit && !expanded && !q && all.length > limit;
    const list = clip ? all.slice(0, limit) : all;
    moreBtn.hidden = !clip;
    // считаем так же, как на странице подписок: персонажи отдельно от встроенных стилей Cosplaygram
    const nChars = all.filter((t) => t.cat).length, nBase = all.length - nChars;
    moreBtn.textContent = `Показать весь каталог: ${nChars} ${plural(nChars, 'персонаж', 'персонажа', 'персонажей')}${nBase ? ` и ${nBase} ${plural(nBase, 'стиль', 'стиля', 'стилей')} Cosplaygram` : ''}`;
    const mk = state.me && (cat === 'mine' || (search?.value || '').trim())
      ? `<button type="button" class="char char-new" data-newchar><span class="art">${ic.plus}</span><span class="meta"><span class="nm">Свой персонаж</span><span class="fr">Тема из фото вашего косплея</span></span></button>` : '';
    const cards = list.map((t) => charCard(t, t.id === holder.dataset.sel)).join('');
    // во вкладке «Свои» — кнопка создания первой, в поиске — последней
    // ничего не нашли: объяснение и действия, а участнику ещё и «Свой персонаж» — создать тему самому
    const none = q ? `<div class="empty char-empty"><p>По запросу «${esc(q)}» персонажей нет. Проверьте написание, попробуйте имя по-английски или название произведения.</p>
          <div class="row"><button type="button" class="btn sm" data-cclear2>Очистить поиск</button>${cat !== '' ? '<button type="button" class="btn sm" data-call2>Искать по всему каталогу</button>' : ''}</div></div>`
      : '<p class="muted">В этом разделе пока нет персонажей.</p>';
    grid.innerHTML = cards ? (cat === 'mine' ? mk + cards : cards + mk) : (cat === 'mine' ? mk : none + mk);
    $('[data-cclear2]', grid)?.addEventListener('click', clearSearch);
    $('[data-call2]', grid)?.addEventListener('click', () => selectTab(''));
  };
  // смена вкладки сохраняет запрос: ищем то же самое в другом разделе
  const selectTab = (k) => {
    cat = k;
    expanded = false;
    $$('[data-ctab]', holder).forEach((x) => { const on = x.dataset.ctab === k; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    draw();
  };
  const clearSearch = () => { if (search) { search.value = ''; search.focus(); } draw(); };
  if (search) search.oninput = draw;
  clearBtn?.addEventListener('click', clearSearch);
  $$('[data-ctab]', holder).forEach((b) => (b.onclick = () => selectTab(b.dataset.ctab)));
  loadChars().then(draw);
  // Детали персонажа: сам персонаж сверху, ниже — отдельно работы участников и фото с Wikimedia Commons;
  // стиль включается кнопкой
  const detail = document.createElement('div');
  detail.className = 'char-detail';
  detail.hidden = true;
  grid.after(detail);
  const chrome = () => [grid, search, ...$$('[data-ctab]', holder).map((b) => b.parentElement)].filter(Boolean);
  const showGrid = () => { detail.hidden = true; chrome().forEach((el) => (el.hidden = false)); draw(); CG.apply(holder.dataset.sel || 'classic'); };
  const choose = (id) => {
    holder.dataset.sel = id;
    CG.apply(id);
    onPick(CG.get(id));
    draw();
    showGrid();
  };
  async function openDetail(id) {
    const t = CG.get(id);
    const inOverlay = !!holder.closest('.overlay');
    chrome().forEach((el) => (el.hidden = true));
    detail.hidden = false;
    CG.apply(id);
    detail.innerHTML = `<button type="button" class="btn sm ghost" data-back>${ic.left || '←'} Все персонажи</button>
      <div class="cd-head" style="${CG.styleAttr(t)}"><span class="cd-art">${charIcon(t)}</span>
        <span class="cd-t"><span class="small">${t.cat ? esc(CG.CATS[t.cat]) : 'Стиль Cosplaygram'}</span><b>${nt(charName(t))}</b><span>${nt(charWork(t))}</span></span></div>
      ${charPic(t) ? `<p class="cd-credit small muted">${charData.artCredits[id]
        ? `Иллюстрация: <a class="link" href="${esc(charData.artCredits[id].page)}" target="_blank" rel="noopener noreferrer">${esc(charData.artCredits[id].author)}, ${esc(charData.artCredits[id].license)}</a> (Wikimedia Commons).`
        : `Изображение персонажа — права у авторов «${nt(charWork(t))}».`} <button type="button" class="link-btn" data-art-report="${esc(id)}">${charData.artCredits[id] ? 'Сообщить об ошибке' : 'Попросить убрать'}</button></p>` : ''}
      <button type="button" class="btn primary block" data-choose>${holder.dataset.sel === id ? `${ic.check}Это ваш стиль` : `<span>Выбрать стиль «${nt(charName(t))}»</span>`}</button>
      <h3 class="cd-h" id="cdUh">Работы участников</h3><div class="cd-grid" id="cdG" aria-labelledby="cdUh"><div class="skel" style="height:140px"></div></div>
      <div id="cdC"></div>`;
    $('[data-back]', detail).onclick = showGrid;
    $('[data-choose]', detail).onclick = () => choose(id);
    $('[data-art-report]', detail)?.addEventListener('click', () => openPhotoReport(id));
    detail.scrollIntoView({ block: 'nearest' });
    let posts = [];
    if (t.cat && state.me) { try { posts = (await api(feedQuery('char:' + id))).posts || []; } catch {} }
    if (detail.hidden) return;
    // Работы участников: публикации с этим персонажем и фото автора своего стиля
    const tiles = posts.map((p) => `<button type="button" class="cd-tile" ${inOverlay ? '' : `data-open="${p.id}"`} aria-label="Косплей ${esc(charName(t))} от @${esc(p.author?.username)}"><img src="${esc(p.slides?.[0]?.image || '')}" alt="" loading="lazy"><span>@${esc(p.author?.username || '')}</span></button>`);
    if (t.custom && t.photo) tiles.unshift(`<span class="cd-tile"><img src="${esc(t.photo)}" alt="Косплей @${esc(t.by)}" loading="lazy"><span>@${esc(t.by)}</span></span>`);
    $('#cdG', detail).innerHTML = tiles.join('') || (state.me
      ? '<p class="muted cd-empty">Пока нет работ участников с этим персонажем. Опубликуйте свой косплей и укажите персонажа — работа появится здесь.</p>'
      : '<p class="muted cd-empty">Работы участников видны после входа.</p>');
    // Внешние фото: свободные снимки с Wikimedia Commons, с автором, лицензией и ссылкой на файл
    const c = charData.commons[id];
    $('#cdC', detail).innerHTML = c ? `<h3 class="cd-h" id="cdCh">Фото с Wikimedia Commons</h3>
      <p class="small muted">Свободный снимок косплея с открытой лицензией. Это не публикация участника Cosplaygram.</p>
      <div class="cd-grid" aria-labelledby="cdCh"><a class="cd-tile" href="${esc(c.page)}" target="_blank" rel="noopener noreferrer" aria-label="Фото косплея с Wikimedia Commons: ${esc(c.author)}, ${esc(c.license)}. Откроется страница файла"><img src="/chars/${esc(id)}.jpg" alt="" loading="lazy"><span>${esc(c.author)}, ${esc(c.license)}</span></a></div>
      <p class="small"><button type="button" class="link-btn" data-photo-report="${esc(id)}">Ошибка в подписи или просьба убрать фото</button></p>` : '';
    $('[data-photo-report]', detail)?.addEventListener('click', () => openPhotoReport(id));
    if (!inOverlay) bindCards(detail);
  }
  grid.addEventListener('click', (e) => {
    if (e.target.closest('[data-newchar]')) return openThemeMaker(null, (search?.value || '').trim());
    const c = e.target.closest('[data-char]');
    if (!c) return;
    // «Классика» — без персонажа: выбирается сразу
    if (!CG.get(c.dataset.char).cat) return choose(c.dataset.char);
    openDetail(c.dataset.char);
  });
  draw();
}

function openPicker({ onboarding = false } = {}) {
  const prev = state.me?.theme || CG.stored() || 'classic';
  let chosen = false;
  const o = openOverlay(`<div class="sheet wide picker" role="dialog" aria-modal="true" aria-labelledby="pkT" data-sel="${esc(prev)}">
    <div class="grab"></div>
    <div class="head"><h2 class="display" id="pkT" style="font-size:1.7rem">${onboarding ? 'Кто вы сегодня?' : 'Выбор темы'}</h2>
      <p class="muted">Нажмите на персонажа, чтобы посмотреть фото и применить его стиль: цвета, шрифты и узоры сайта. Работы участников и фото с Wikimedia Commons показаны отдельно.</p></div>
    <div class="tabs">${charTabs()}</div>
    <div class="body"><div class="char-grid"></div></div>
    <div class="foot"><div class="t"><span class="small muted">Ваш стиль</span><b id="pkN" class="notranslate" translate="no">${esc(charName(CG.get(prev)))}</b></div>
      ${isBaseTheme(prev) ? '' : '<button class="btn ghost lg" id="pkClear">Убрать персонажа</button>'}<button class="btn primary lg" id="pkOk">Готово</button></div>
  </div>`, {
    onClose: () => {
      if (chosen) return;
      CG.apply(prev);
      if (onboarding) { saveTheme(prev, true); nextOnboard(); }
    },
  });
  const holder = $('.picker', o);
  bindCharPicker(holder, (t) => { $('#pkN', o).textContent = charName(t); });
  $('#pkClear', o)?.addEventListener('click', async () => {
    chosen = true;
    closeOverlay();
    await clearCharacter();
    if (onboarding) nextOnboard();
  });
  $('#pkOk', o).onclick = async () => {
    chosen = true;
    const id = holder.dataset.sel || prev;
    closeOverlay();
    await saveTheme(id);
    toast(`Стиль «${CG.get(id).name}» включён`);
    if (onboarding) nextOnboard();
  };
}
// Без персонажа: классическая тема Cosplaygram (тёмная или светлая — какая была у человека)
const isBaseTheme = (id) => id === 'classic' || id === 'classic-light';
async function clearCharacter() {
  const base = CG.stored() === 'classic-light' ? 'classic-light' : 'classic';
  await saveTheme(base);
  toast('Персонаж убран — включена классическая тема');
}
function rememberCustom(id) {
  try { const t = CG.get(id); if (t.custom && t.id === id) localStorage.setItem('cg-custom', JSON.stringify(t.raw)); else localStorage.removeItem('cg-custom'); } catch {}
}
async function saveTheme(id, silent) {
  CG.store(id);
  CG.apply(id);
  rememberCustom(id);
  if (!state.me) return;
  try {
    const { user } = await api('/me', { method: 'PATCH', body: { theme: id } });
    state.me = user;
    renderChrome();
  } catch (e) { if (!silent) toast(e.message); }
}

/* ================= свой персонаж: тема из фото своего косплея ================= */
async function loadThemes() {
  if (!state.me && !(state.meUnknown && S.signedHint())) return; // свои темы участников — только после входа
  try { for (const d of (await api('/themes', { keep: true, quiet: true })).themes) CG.add(d); } catch {}
}
async function ensureTheme(id) {
  if (/^my-[a-z0-9]+$/.test(id || '') && !CG.has(id)) { try { CG.add((await api('/themes/' + id, { keep: true })).theme); } catch {} }
}
// Цвета из фото: самые заметные и непохожие друг на друга
function photoPalette(src) {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      const W = 64, H = Math.max(1, Math.round((64 * img.height) / img.width));
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, W, H);
      const d = x.getImageData(0, 0, W, H).data;
      const bins = new Map();
      let light = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        light += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        const e = bins.get(k) || [0, 0, 0, 0];
        e[0] += r; e[1] += g; e[2] += b; e[3]++;
        bins.set(k, e);
      }
      const cols = [...bins.values()].map(([r, g, b, n]) => {
        r /= n; g /= n; b /= n;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, v = mx / 255;
        return { r, g, b, score: n * (0.12 + sat * sat) * (v > 0.18 && v < 0.97 ? 1 : 0.15) };
      }).sort((a, b) => b.score - a.score);
      const out = [];
      for (const k of cols) { if (out.every((o) => Math.hypot(o.r - k.r, o.g - k.g, o.b - k.b) > 64)) out.push(k); if (out.length >= 8) break; }
      const hex = (k) => '#' + [k.r, k.g, k.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      ok({ colors: out.map(hex), dark: light / (d.length / 4) < 0.55 });
    };
    img.onerror = () => ok({ colors: [], dark: true });
    img.src = src;
  });
}
const PAT_NAMES = { dots: 'Горошек', stars: 'Звёзды', diamond: 'Ромбы', check: 'Клетка', stripes: 'Полосы', grid: 'Сетка', rain: 'Дождь', waves: 'Волны', rings: 'Кольца', stitch: 'Строчка' };
const T_STATUS = { private: 'Только у вас', pending: 'На проверке', public: 'В общем каталоге', rejected: 'Не прошёл проверку' };
const bgFor = (d) => (d.mode === 'light' ? CG.mix(d.accent, '#FFFFFF', 0.94) : CG.mix(d.accent, '#09090F', 0.9));

function openThemeMaker(edit = null, name = '') {
  if (!state.me) return openAuth('register');
  const prev = state.me.theme || CG.stored() || 'classic';
  const d = edit ? { ...edit.raw } : { name, from: '', cat: 'anime', mode: 'dark', accent: '#E0508F', accent2: '#E9B530', font: 'Unbounded', pattern: 'dots', photo: null };
  let image = null, colors = [], saved = false;
  const o = openOverlay(sheet(edit ? 'Мой персонаж' : 'Свой персонаж', `
    <p class="muted" style="margin-bottom:14px">Загрузите фото своего косплея — сайт возьмёт из него цвета и оденется в стиль вашего персонажа. Фото станет обложкой вашего профиля и карточки персонажа.</p>
    <form class="form" id="tmF" novalidate>
      <div class="tm-top"><label for="tm-ph" class="tm-photo" id="tm-pv">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : `${ic.image}<span>Фото косплея</span>`}</label>
        <input type="file" id="tm-ph" accept="image/*" hidden><div class="tm-card" id="tm-card"></div></div>
      <div class="row"><div class="field"><label for="tm-n">Персонаж</label><input class="input" id="tm-n" name="name" maxlength="60" required value="${esc(d.name)}" placeholder="Например, Синобу Кочо"></div>
        <div class="field"><label for="tm-f">Произведение</label><input class="input" id="tm-f" name="from" maxlength="80" value="${esc(d.from)}" placeholder="Например, Клинок, рассекающий демонов"></div></div>
      <p class="hint" id="tm-hint" hidden></p>
      <div class="field"><label for="tm-c">Раздел</label><select class="input" id="tm-c" name="cat">${Object.entries(CG.CATS).map(([k, v]) => `<option value="${k}" ${k === d.cat ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><span class="label">Главный цвет</span><div class="sw-row" id="tm-a"></div></div>
      <div class="field"><span class="label">Второй цвет</span><div class="sw-row" id="tm-a2"></div></div>
      <div class="field"><span class="label">Фон</span><div class="chips" id="tm-m"><button type="button" class="chip" data-m="dark">Тёмный</button><button type="button" class="chip" data-m="light">Светлый</button></div></div>
      <div class="field"><span class="label">Шрифт заголовков</span><div class="chips" id="tm-fo">${CG.FONTS.map((f) => `<button type="button" class="chip" data-fo="${esc(f)}" style="font-family:'${esc(f)}'">${esc(f)}</button>`).join('')}</div></div>
      <div class="field"><span class="label">Узор</span><div class="chips" id="tm-pa"></div></div>
      ${edit?.status === 'public' ? '<p class="hint">Персонаж в общем каталоге. После правок он снова пройдёт проверку.</p>'
        : `<label class="check"><input type="checkbox" id="tm-sub" ${edit?.status === 'pending' ? 'checked' : ''}> Предложить в общий каталог</label>
      <p class="hint">После проверки модератором персонаж появится у всех в выборе стиля — с вашим фото и подписью «Косплей: @${esc(state.me.username)}».</p>`}
      <p class="error" id="tmErr" role="alert" hidden></p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary lg" style="flex:1" type="submit">${edit ? 'Сохранить' : 'Создать и включить'}</button>
        ${edit ? '<button type="button" class="btn ghost danger" id="tmDel">Удалить</button>' : ''}</div>
    </form>`, 'wide'), { onClose: () => { CG.remove('my-preview'); if (!saved) CG.apply(prev); } });

  const swRow = (el, key) => {
    const list = [...new Set([...colors, d[key]].map((c) => c.toLowerCase()))];
    el.innerHTML = list.map((c) => `<button type="button" class="sw ${c === d[key].toLowerCase() ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Цвет ${c}"></button>`).join('')
      + `<label class="sw sw-pick" aria-label="Свой цвет"><input type="color" value="${d[key]}">${ic.palette}</label>`;
    $$('[data-c]', el).forEach((b) => (b.onclick = () => { d[key] = b.dataset.c; refresh(); }));
    $('input[type=color]', el).oninput = (e) => { d[key] = e.target.value; refresh(true); };
  };
  const refresh = (live) => {
    d.name = $('#tm-n', o).value.trim(); d.from = $('#tm-f', o).value.trim(); d.cat = $('#tm-c', o).value;
    d.bg = bgFor(d);
    const t = CG.add({ ...d, id: 'my-preview', name: d.name || 'Ваш персонаж', photo: image || d.photo, by: state.me.username, mine: true });
    CG.apply('my-preview');
    $('#tm-card', o).innerHTML = charCard(t, true);
    if (!live) { swRow($('#tm-a', o), 'accent'); swRow($('#tm-a2', o), 'accent2'); }
    $$('[data-m]', o).forEach((b) => b.classList.toggle('on', b.dataset.m === d.mode));
    $$('[data-fo]', o).forEach((b) => b.classList.toggle('on', b.dataset.fo === d.font));
    $('#tm-pa', o).innerHTML = CG.PATTERNS.map((pt) => `<button type="button" class="chip pat ${pt === d.pattern ? 'on' : ''}" data-pa="${pt}"><i style="background:${CG.pattern({ accent: d.accent, pattern: pt }, 0.6)}"></i>${PAT_NAMES[pt]}</button>`).join('');
    $$('[data-pa]', o).forEach((b) => (b.onclick = () => { d.pattern = b.dataset.pa; refresh(); }));
    const same = CG.THEMES.find((x) => !x.custom && d.name && x.name.toLowerCase() === d.name.toLowerCase());
    const hint = $('#tm-hint', o);
    hint.hidden = !same;
    if (same) hint.textContent = `«${same.name}» уже есть в каталоге. Опубликуйте косплей и отметьте этого персонажа — самое популярное фото попадёт на его карточку. А свою тему с вашими цветами всё равно можно сделать здесь.`;
  };
  $$('[data-m]', o).forEach((b) => (b.onclick = () => { d.mode = b.dataset.m; refresh(); }));
  $$('[data-fo]', o).forEach((b) => (b.onclick = () => { d.font = b.dataset.fo; refresh(); }));
  ['#tm-n', '#tm-f'].forEach((k) => ($(k, o).oninput = () => refresh(true)));
  $('#tm-c', o).onchange = () => refresh(true);
  $('#tm-ph', o).onchange = async (e) => {
    try {
      image = await readImage(e.target.files[0], 1200);
      $('#tm-pv', o).innerHTML = `<img src="${image}" alt="">`;
      const pal = await photoPalette(image);
      colors = pal.colors;
      if (colors[0]) { d.accent = colors[0]; d.accent2 = colors[1] || CG.mix(colors[0], '#FFFFFF', 0.45); }
      d.mode = pal.dark ? 'dark' : 'light';
      refresh();
      toast('Цвета взяты из фото — можно поменять');
    } catch (x) { toast(x.message); }
  };
  $('#tmDel', o)?.addEventListener('click', confirmTwice(async () => {
    await api('/themes/' + edit.id, { method: 'DELETE' });
    CG.remove(edit.id);
    saved = true;
    closeOverlay();
    if ((state.me.theme || CG.stored()) === edit.id) await saveTheme('classic', true); else CG.apply(prev);
    toast('Персонаж удалён');
    route();
  }, 'Нажмите ещё раз — персонаж удалится'));
  $('#tmF', o).onsubmit = async (e) => {
    e.preventDefault();
    refresh(true);
    const err = $('#tmErr', o), btn = e.target.querySelector('[type=submit]');
    err.hidden = true;
    if (!d.name) { showErr(err, 'Напишите, какой это персонаж'); return; }
    if (!image && !d.photo) { showErr(err, 'Загрузите фото своего косплея'); return; }
    const body = { name: d.name, from: d.from, cat: d.cat, mode: d.mode, bg: d.bg, accent: d.accent, accent2: d.accent2, font: d.font, pattern: d.pattern, submit: !!$('#tm-sub', o)?.checked };
    if (image) body.image = image;
    btn.disabled = true;
    try {
      const r = edit ? await api('/themes/' + edit.id, { method: 'PATCH', body }) : await api('/themes', { body });
      CG.remove('my-preview');
      const t = CG.add(r.theme);
      saved = true;
      closeOverlay();
      await saveTheme(t.id);
      toast(r.theme.status === 'pending' ? `«${t.name}» включён и отправлен на проверку` : `Стиль «${t.name}» включён`);
      if (location.hash.startsWith('#/settings') || location.hash.startsWith('#/u/')) route();
    } catch (x) { showErr(err, x.message); btn.disabled = false; }
  };
  refresh();
}

/* ================= оверлеи (листы) ================= */
let overlayCb = null;
let skipPop = false;
// Окна: фокус переходит внутрь, Tab не уходит за пределы окна, после закрытия фокус
// возвращается на кнопку, которая окно открыла
let overlayOpener = null;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function focusIntoOverlay(o) {
  const dlg = o.querySelector('[role=dialog]') || o.firstElementChild;
  if (!dlg) return;
  if (!dlg.hasAttribute('tabindex')) dlg.setAttribute('tabindex', '-1');
  const auto = dlg.querySelector('[autofocus]');
  (auto || dlg).focus({ preventScroll: true });
}
function openOverlay(html, { onClose, full } = {}) {
  closeMenu();
  const o = $('#overlay');
  const wasOpen = !o.hidden;
  if (!wasOpen) overlayOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (wasOpen && overlayCb) { const cb = overlayCb; overlayCb = null; cb(); }
  o.innerHTML = html;
  o.className = 'overlay' + (full ? ' full' : '');
  o.hidden = false;
  document.body.style.overflow = 'hidden';
  overlayCb = onClose || null;
  o.onclick = (e) => { if (e.target === o || e.target.closest('[data-close]')) closeOverlay(); };
  if (!wasOpen) history.pushState({ cgOverlay: 1, ...S.historyKey() }, '');
  requestAnimationFrame(() => { if (!o.hidden && !o.contains(document.activeElement)) focusIntoOverlay(o); });
  return o;
}
function closeOverlay({ fromPop = false, silent = false } = {}) {
  const o = $('#overlay');
  if (o.hidden) return;
  o.hidden = true;
  o.innerHTML = '';
  document.body.style.overflow = '';
  clearTimeout(state.timers.story);
  const cb = overlayCb;
  overlayCb = null;
  if (cb) cb();
  if (!fromPop && !silent && history.state?.cgOverlay) { skipPop = true; history.back(); }
  if (overlayOpener?.isConnected) overlayOpener.focus({ preventScroll: true });
  overlayOpener = null;
}
window.addEventListener('popstate', () => {
  if (skipPop) { skipPop = false; return; }
  if (!$('#overlay').hidden) closeOverlay({ fromPop: true });
  closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('#overlay').hidden) closeOverlay(); else closeMenu(); }
  // Tab внутри открытого окна ходит по кругу
  if (e.key === 'Tab' && !$('#overlay').hidden) {
    const items = $$(FOCUSABLE, $('#overlay')).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !$('#overlay').contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
const sheet = (title, body, cls = '') =>
  `<div class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grab"></div>
    <div class="sh-head"><h2>${esc(title)}</h2><button class="iconbtn" data-close aria-label="Закрыть">${ic.close}</button></div>
    <div class="sh-body">${body}</div></div>`;

/* ================= шапка, меню, навигация ================= */
// Разделы. На компьютере (боковая колонка) показываются с иконками: сначала разделы сайта, ниже — личное (own: true).
// Пункты с rail: true есть только в колонке — на телефоне и планшете это иконки в шапке и пункты меню профиля
const NAV = [
  { k: '', href: '#/', label: 'Главная', icon: 'home' },
  { k: 'process', href: '#/process', label: 'Мастерская', icon: 'needle' },
  { k: 'events', href: '#/events', label: 'Мероприятия', icon: 'calendar' },
  { k: 'people', href: '#/people', label: 'Люди', icon: 'users' },
  { k: 'forum', href: '#/forum', label: 'Форум', icon: 'forum' },
  { k: 'market', href: '#/market', label: 'Барахолка и прокат', icon: 'tag', rail: true },
  { k: 'search', href: '#/search', label: 'Поиск', icon: 'search', rail: true, own: true },
  { k: 'messages', href: '#/messages', label: 'Сообщения', icon: 'mail', rail: true, own: true, count: () => state.unreadDm },
  { k: 'notifications', href: '#/notifications', label: 'Уведомления', icon: 'bell', rail: true, own: true, count: () => state.unread },
];
const curKey = () => { const k = (location.hash.slice(2).split(/[/?]/)[0]) || ''; return k === 'chat' ? 'messages' : k; };
const badge = (n) => (n ? `<span class="badge num">${n > 99 ? '99+' : n}</span>` : '');

// Не трогаем разметку, если она не изменилась: аватар и иконки не мигают при каждом переходе
function setHtml(el, html) { if (el.cgHtml !== html) { el.innerHTML = html; el.cgHtml = html; } }
function renderChrome() {
  const k = curKey();
  const me = state.me;
  // пока сервер не ответил, а в прошлый раз человек входил — разделы уже на месте, вместо профиля заготовка
  const wait = !me && state.meUnknown && S.signedHint();
  if (!state.meUnknown) S.setSignedHint(!!me);
  S.setOwner(me?.id);
  document.body.classList.toggle('signed', !!me || wait);
  // гостю разделы не показываем: всё внутри сайта — после входа
  $('#topNav').innerHTML = me || wait
    ? NAV.map((n, i) => `<a href="${n.href}" class="${n.k === k ? 'active' : ''}${n.rail ? ' rail-only' : ''}${n.own && !NAV[i - 1].own ? ' own-first' : ''}"${n.k === k ? ' aria-current="page"' : ''}>${ic[n.icon]}<span>${n.label}</span>${n.count ? badge(n.count()) : ''}</a>`).join('')
      + `<button class="btn rail-only rail-create" data-act="create">${ic.plus}Опубликовать</button>`
    : '';
  setHtml($('#headerActions'), wait ? '<span class="me-btn" aria-hidden="true"><i class="skel" style="width:32px;height:32px"></i></span>' : me
    ? `<a class="iconbtn" href="#/search" aria-label="Поиск">${ic.search}</a>
       <a class="iconbtn desk-only" href="#/messages" aria-label="Сообщения">${ic.mail}${badge(state.unreadDm)}</a>
       <a class="iconbtn" href="#/notifications" aria-label="Уведомления">${ic.bell}${badge(state.unread)}</a>
       <button class="iconbtn plus desk-only" data-act="create" aria-label="Опубликовать">${ic.plus}</button>
       <button class="me-btn" id="meBtn" aria-haspopup="true" aria-label="Меню профиля: ${esc(me.name)}">${ava(me, 32)}<span class="me-t"><b>${esc(me.name)}</b><span>@${esc(me.username)}</span></span><span class="me-more">${ic.more}</span></button>`
    : `<button class="iconbtn lang-btn" data-act="lang" aria-label="Язык: ${esc(CGLang.name(CGLang.current()))}">${ic.globe}<span class="lang-code notranslate" translate="no">${CGLang.current().split('-')[0].toUpperCase()}</span></button><button class="btn ghost sm" data-act="login">Войти</button><button class="btn primary sm hide-xs" data-act="register">Регистрация</button>`);
  const bn = $('#bottomNav');
  bn.hidden = !me && !wait;
  setHtml(bn, !me && !wait ? '' : `
    <a href="#/" class="${k === '' ? 'active' : ''}"${k === '' ? ' aria-current="page"' : ''}>${ic.home}<span>Главная</span></a>
    <a href="#/process" class="${k === 'process' ? 'active' : ''}"${k === 'process' ? ' aria-current="page"' : ''}>${ic.needle}<span>Мастерская</span></a>
    <button class="create" data-act="create"><span class="pl">${ic.plus}</span><span>Создать</span></button>
    <a href="#/events" class="${k === 'events' ? 'active' : ''}"${k === 'events' ? ' aria-current="page"' : ''}>${ic.calendar}<span>Мероприятия</span></a>
    <a href="#/messages" class="${k === 'messages' ? 'active' : ''}"${k === 'messages' ? ' aria-current="page"' : ''}>${ic.mail}<span>Сообщения</span>${badge(state.unreadDm)}</a>`);
  if (me || wait) moveMark($('#topNav'), 'nav');
  const mb = $('#meBtn');
  if (mb) mb.onclick = (e) => { e.stopPropagation(); if ($('#menuRoot').innerHTML) closeMenu(); else openMenu(); };
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function openMenu() {
  const me = state.me;
  if (!me) return;
  const t = themeOf(me);
  const canInstall = !isStandalone() && (state.installEvt || isIOS());
  $('#menuRoot').innerHTML = `<div class="menu-scrim mob-only" data-mclose></div>
  <nav class="menu" aria-label="Меню профиля"><div class="grab mob-only"></div>
    <div class="mh">${ava(me, 44)}<div style="min-width:0"><b>${esc(me.name)}</b><span>@${esc(me.username)}</span></div></div>
    <a href="${userLink(me)}">${ic.user}Мой профиль</a>
    <a href="#/orders">${ic.bag}Заказы</a>
    <a href="#/saved">${ic.save}Сохранённое</a>
    <div class="sep mob-only"></div>
    <a href="#/forum" class="mob-only">${ic.forum}Форум</a>
    <a href="#/people" class="mob-only">${ic.users}Люди</a>
    <a href="#/market" class="mob-only">${ic.tag}Барахолка и прокат</a>
    <a href="#/places" class="mob-only">${ic.pin}Локации для съёмок</a>
    <div class="sep"></div>
    <button class="mi" data-act="picker">${ic.palette}Выбор темы<span class="r notranslate" translate="no">${esc(charName(t))}</span></button>
    <a href="#/settings">${ic.gear}Настройки профиля</a>
    <a href="#/safety">${ic.shield}Безопасность и приватность</a>
    <a href="#/plans">${ic.verified}Подписка: ${planOf(state.me).name}</a>
    <button class="mi" data-act="lang">${ic.globe}Язык<span class="r notranslate" translate="no">${esc(CGLang.name(CGLang.current()))}</span></button>
    ${canInstall ? `<button class="mi" data-act="install">${ic.phone}Установить приложение</button>` : ''}
    ${isMod(me) ? `<a href="#/admin">${ic.shield}Админ-панель</a>` : ''}
    <div class="sep"></div>
    <button class="mi" data-act="logout">${ic.logout}Выйти</button>
  </nav>`;
}
function closeMenu() { const m = $('#menuRoot'); if (m) m.innerHTML = ''; }
// «К содержимому»: с клавиатуры можно перейти к странице, минуя навигацию (адрес при этом не меняется)
$('#skipMain')?.addEventListener('click', () => { view().focus(); view().scrollIntoView(); });

document.addEventListener('click', (e) => {
  if ($('#menuRoot').innerHTML && (e.target.closest('[data-mclose], .menu a') || !e.target.closest('.menu, #meBtn'))) closeMenu();
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act;
  closeMenu();
  if (a === 'create') requireAuth(() => openCreate());
  if (a === 'create-story') requireAuth(() => openCreate('story'));
  if (a === 'create-process') requireAuth(() => openCreate('process'));
  if (a === 'create-video') requireAuth(() => openVideoCreate());
  if (a === 'login') openAuth('login');
  if (a === 'register') openAuth('register');
  if (a === 'logout') logout();
  if (a === 'picker') openPicker();
  if (a === 'mychar') requireAuth(() => openThemeMaker());
  if (a === 'install') install();
  if (a === 'lang') openLang();
});

/* ================= язык ================= */
function openLang() {
  const cur = CGLang.current();
  const o = openOverlay(sheet('Язык', `<div class="lang-note">
      <p>Cosplaygram написан на русском. Остальные языки — <b>машинный перевод Google Переводчика</b>: текст интерфейса отправляется в Google и переводится автоматически, поэтому возможны неточности. Переводы не проверены носителями языка, в том числе казахский.</p>
      <p>Не переводятся: имена персонажей и названия произведений (показываем официальные международные), публикации и комментарии участников (рядом есть ссылка «Перевести»), личные сообщения и чаты — они не отправляются в Google.</p>
      ${cur !== 'ru' ? '<button type="button" class="btn sm" data-lang-orig>Показать оригинал на русском</button>' : ''}</div>
    <input class="input" id="lgQ" type="search" placeholder="Найти язык" aria-label="Найти язык" style="margin-bottom:10px">
    <div class="lang-list notranslate" translate="no" id="lgL" role="list">${CGLang.LANGS.map(([c, n, r]) => `<button type="button" role="listitem" class="lang-item ${c === cur ? 'on' : ''}" data-lang="${c}" lang="${c}" aria-current="${c === cur}" data-s="${esc((n + ' ' + r + ' ' + c).toLowerCase())}"><b>${esc(n)}</b><span>${esc(r)}${c === 'ru' ? ', оригинал' : ', машинный перевод'}</span>${c === cur ? ic.check : ''}</button>`).join('')}</div>`));
  $('#lgQ', o).oninput = (e) => { const t = e.target.value.trim().toLowerCase(); $$('.lang-item', o).forEach((b) => (b.hidden = !!t && !b.dataset.s.includes(t))); };
  $$('.lang-item', o).forEach((b) => (b.onclick = () => { if (b.dataset.lang !== cur) CGLang.set(b.dataset.lang); else closeOverlay(); }));
  $('[data-lang-orig]', o)?.addEventListener('click', () => CGLang.set('ru'));
  if (!isMobile()) setTimeout(() => $('#lgQ', o)?.focus(), 80);
}

// Полоса над страницей, когда включён машинный перевод: что переведено и как вернуть оригинал
function renderMtNotice() {
  if ($('#mtBar')) return;
  if (LANG === 'ru') return renderLangOffer();
  const bar = document.createElement('div');
  bar.id = 'mtBar';
  bar.className = 'mt-bar';
  bar.setAttribute('role', 'note');
  bar.innerHTML = `<span>Страница переведена автоматически (Google Переводчик). Названия, публикации и личные сообщения показаны как написаны.</span>
    <span class="mt-acts"><button type="button" class="btn sm ghost" data-act="lang">Подробнее</button><button type="button" class="btn sm" data-mt-orig>Оригинал на русском</button></span>`;
  $('#view').before(bar);
  $('[data-mt-orig]', bar).onclick = () => CGLang.set('ru');
}
// Браузер на другом языке: предлагаем перевод, но не включаем сами — текст интерфейса уходит в Google
function renderLangOffer() {
  const code = CGLang.suggested?.();
  if (!code) return;
  const bar = document.createElement('div');
  bar.id = 'mtBar';
  bar.className = 'mt-bar';
  bar.setAttribute('role', 'note');
  bar.innerHTML = `<span>Перевести сайт на <b class="notranslate" translate="no" lang="${esc(code)}">${esc(CGLang.name(code))}</b>? Перевод делает Google Переводчик: текст интерфейса будет отправлен в Google. Публикации и личные сообщения не переводятся.</span>
    <span class="mt-acts"><button type="button" class="btn sm ghost" data-lo-no>Остаться на русском</button><button type="button" class="btn sm" data-lo-yes>Перевести</button></span>`;
  $('#view').before(bar);
  $('[data-lo-yes]', bar).onclick = () => CGLang.set(code);
  $('[data-lo-no]', bar).onclick = () => { CGLang.keepRussian(); bar.remove(); };
}

async function install() {
  if (state.installEvt) {
    state.installEvt.prompt();
    const r = await state.installEvt.userChoice.catch(() => null);
    if (r?.outcome === 'accepted') toast('Cosplaygram установлен');
    state.installEvt = null;
    return;
  }
  openOverlay(sheet('Установить на телефон', `<ol class="stack" style="padding-left:20px;margin:0">
      <li>На iPhone откройте сайт в Safari, на Android — в Chrome.</li>
      <li>iPhone: нажмите «Поделиться» внизу экрана. Android: меню ⋮ вверху.</li>
      <li>Выберите «На экран Домой» или «Установить приложение».</li></ol>
      <p class="hint" style="margin-top:14px">Cosplaygram появится на экране как обычное приложение.</p>`));
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installEvt = e; });

/* ================= вход и регистрация ================= */
function requireAuth(fn) { if (state.me) return fn(); openAuth('register', fn); }
// Перед созданием профиля: возрастное правило, что увидят другие, согласие с правилами.
// Флажки обязательны и на сервере (requireConsent). Дату рождения не спрашиваем.
const consentBlock = (p) => `<details class="visibility"><summary>Что увидят другие участники</summary>
    <p>Профиль и работы видят только участники Cosplaygram: гостям без аккаунта сайт закрыт. Город скрыт. Напрямую в личку пишут взаимные подписчики, остальные — через «Запросы».</p>
    <p>Не видно никому: почта и пароль. Личные сообщения видят только собеседники. Всё это можно изменить в настройках, в разделе «Безопасность и приватность».</p></details>
  <div class="consent" role="group" aria-label="Подтверждения">
    <label class="check"><input type="checkbox" name="ageOk" id="${p}-age" required> <span>Мне есть 14 лет</span></label>
    <label class="check"><input type="checkbox" name="termsOk" id="${p}-terms" required> <span>Принимаю <a href="/terms" target="_blank" rel="noopener">правила</a> и <a href="/privacy" target="_blank" rel="noopener">политику конфиденциальности</a></span></label>
    <p class="hint">Cosplaygram для тех, кому есть 14 лет. Если вам меньше, пожалуйста, не создавайте профиль.</p>
  </div>`;
// Проверка формы до отправки: отмечаем неверные поля и ставим фокус на первое
function validateForm(form, rules) {
  let first = null;
  const msgs = [];
  for (const [sel, test, msg] of rules) {
    const el = form.querySelector(sel);
    if (!el) continue;
    const ok = test(el.type === 'checkbox' ? el.checked : String(el.value || '').trim());
    el.setAttribute('aria-invalid', String(!ok));
    if (!ok) { msgs.push(msg); first ||= el; }
  }
  first?.focus();
  return msgs;
}
// Ник так, как он хранится: строчными буквами, без пробелов по краям и без «@»
const asUsername = (v) => String(v || '').trim().toLowerCase().replace(/^@/, '');
const SIGNUP_RULES = [
  ['[name=email]', (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Укажите почту, например name@mail.ru'],
  ['[name=username]', (v) => /^@?[a-zA-Z0-9_.]{3,30}$/.test(v), 'Ник: от 3 до 30 символов — латиница, цифры, точка или _'],
  ['[name=password]', (v) => v.length >= 8, 'Пароль должен быть не короче 8 символов'],
  ['[name=ageOk]', (v) => v, 'Подтвердите, что вам есть 14 лет'],
  ['[name=termsOk]', (v) => v, 'Примите правила и политику конфиденциальности'],
];

const pwField = (id, name, ac, ph) =>
  `<div class="pw"><input class="input" id="${id}" type="password" name="${name}" autocomplete="${ac}" required placeholder="${ph}">
   <button type="button" class="iconbtn" data-eye="${id}" aria-label="Показать пароль" aria-pressed="false" aria-controls="${id}">${ic.eye}</button></div>`;
function bindEyes(root) {
  $$('[data-eye]', root).forEach((b) => (b.onclick = () => {
    const i = $('#' + b.dataset.eye, root);
    const show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    b.innerHTML = show ? ic.eyeOff : ic.eye;
    b.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    b.setAttribute('aria-pressed', String(show));
  }));
}

// Гостю вход и регистрация — всегда на приветственном экране (pageWelcome). Кнопки «Войти»/«Регистрация»
// и requireAuth ведут туда же; after — что сделать после входа (по умолчанию вернуться на страницу, где был человек).
function openAuth(mode = 'login', after) {
  if (state.me) return after?.();
  if (after) state.authAfter = after;
  const next = state.authNext || safeNext(location.hash);
  const h = `#/${mode === 'register' ? 'register' : 'login'}${next ? '?next=' + encodeURIComponent(next) : ''}`;
  if (location.hash === h) route(); else location.hash = h;
}
const STYLE_NEUTRAL = 'Оформление — классическое. Персонажа можно выбрать потом, это необязательно.';
// Что сделать после входа: действие, ради которого просили войти, или страница, с которой человек пришёл
function afterAuth() {
  const a = state.authAfter, next = state.authNext;
  state.authAfter = null;
  state.authNext = '';
  if (a) { location.hash = next || '#/'; setTimeout(a, 300); } else if (next) location.hash = next; else { history.replaceState(history.state, '', '#/'); route(); }
}
// Форма входа или регистрации на втором шаге. Регистрация короткая: остальное — в настройках.
function renderAuthPanel(panel, mode) {
  const reg = mode === 'register';
  // стиль показываем, только если человек сам выбрал персонажа; иначе — нейтральное оформление
  const st = CG.stored();
  const own = st && CG.has(st) && !isBaseTheme(st) ? CG.get(st) : null;
  panel.innerHTML = `
    <form class="form" id="authForm" novalidate>
      ${reg ? `<div class="field"><label for="au-mail">Почта</label><input class="input" id="au-mail" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" required placeholder="name@mail.ru">
        <p class="hint">Для входа. Другие участники её не видят.</p></div>` : ''}
      <div class="field"><label for="au-user">${reg ? 'Ник' : 'Почта или ник'}</label><input class="input" id="au-user" name="username" autocomplete="${reg ? 'nickname' : 'username'}" autocapitalize="none" autocorrect="off" spellcheck="false" required placeholder="${reg ? 'например, aru.cos' : 'name@mail.ru или aru.cos'}">
        ${reg ? '<p class="hint">Латиницей, от 3 символов: буквы, цифры, точка или _.</p>' : ''}</div>
      <div class="field"><label for="au-pass">Пароль</label>${pwField('au-pass', 'password', reg ? 'new-password' : 'current-password', reg ? 'Не короче 8 символов' : '')}</div>
      ${reg ? `<div class="row"><div class="field"><label for="au-kind">Кто вы</label><select class="input" id="au-kind" name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select></div>
        <div class="field"><label for="au-country">Страна</label><select class="input" id="au-country" name="country" autocomplete="country">${countryOptions(C.guess())}</select></div></div>
        <p class="hint" id="auStyle">${own ? `Оформление: «${nt(charName(own))}» — вы выбрали этот стиль раньше. <button type="button" class="link-btn" id="auStyleReset">Сбросить</button>` : STYLE_NEUTRAL}</p>
        ${consentBlock('au')}` : ''}
      <p class="error" id="authErr" role="alert" hidden></p>
      <button class="btn primary lg block" type="submit">${reg ? 'Зарегистрироваться' : 'Войти'}</button>
      ${reg ? '' : '<p class="wl-forgot"><a class="link" href="#/forgot">Забыли пароль?</a></p>'}
    </form>`;
  bindEyes(panel);
  $('#auStyleReset', panel)?.addEventListener('click', () => {
    CG.store('classic');
    CG.apply('classic');
    $('#auStyle', panel).textContent = STYLE_NEUTRAL;
  });
  $('#authForm', panel).onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    const err = $('#authErr', panel);
    const problems = validateForm(e.target, reg ? SIGNUP_RULES : [
      ['[name=username]', (v) => v.length > 0, 'Укажите почту или ник'],
      ['[name=password]', (v) => v.length > 0, 'Введите пароль'],
    ]);
    if (problems.length) return showErr(err, problems.join('. ') + '.');
    const body = Object.fromEntries(new FormData(e.target));
    body.username = asUsername(body.username);
    if (reg) { body.ageOk = true; body.termsOk = true; body.email = String(body.email || '').trim().toLowerCase(); body.theme = own ? own.id : ''; }
    btn.disabled = true;
    try {
      const { user } = await api(reg ? '/register' : '/login', { body });
      state.me = user;
      toast(reg ? `Аккаунт создан. Вы вошли как ${user.name}` : `Вы вошли как ${user.name}`);
      if (reg) state.onboard = !state.authNext && !state.authAfter;
      await afterLogin();
      afterAuth();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
    }
  };
}

/* ----- вход через Google и Telegram ----- */
const PROV = { google: 'Google', telegram: 'Telegram' };
let providersP = null;
const getProviders = () => (providersP ||= api('/auth/providers', { keep: true }).catch(() => { providersP = null; return {}; }));
const loadScript = (src) => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = src; s.async = true; s.onload = ok;
  s.onerror = () => { s.remove(); fail(new Error('Не удалось загрузить кнопку входа')); };
  document.head.appendChild(s);
});
const social = { after: null };
let gsiP = null;
function loadGsi(clientId) {
  return (gsiP ||= loadScript('https://accounts.google.com/gsi/client').then(() => {
    window.google.accounts.id.initialize({
      client_id: clientId, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
      callback: (r) => socialAuth('google', { credential: r.credential }),
    });
  }).catch((e) => { gsiP = null; throw e; }));
}
window.cgTg = (user) => socialAuth('telegram', user);
let tgP = null;
const loadTg = () => (tgP ||= loadScript('https://telegram.org/js/telegram-widget.js?22').catch((e) => { tgP = null; throw e; }));
const TG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.9 4.4 18.7 19.6c-.2 1.1-.9 1.4-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.2-8.3c.4-.4-.1-.6-.6-.2L6.1 13.2 1.2 11.7c-1.1-.3-1.1-1.1.2-1.6l19.1-7.4c.9-.3 1.7.2 1.4 1.7z"/></svg>';

// Полная «G» по фирменному стилю Google (в самой кнопке Google она рисуется обрезанной)
const G_ICON = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
// Внизу настоящая кнопка Google, она принимает нажатие; сверху наше оформление, сквозь которое клик проходит
const googleBtn = (verb) => `<div class="soc-btn" data-g><div class="g-real notranslate" translate="no"></div><span class="g-face" aria-hidden="true">${G_ICON}<span>${verb} через Google</span></span></div>`;

// Кнопки Google и Telegram в контейнере box. only — какие показать (в настройках — ещё не привязанные)
async function mountSocial(box, { after = null, only = null, verb = 'Войти' } = {}) {
  const pv = await getProviders();
  const want = (k) => pv[k] && (!only || only.includes(k));
  if (!box?.isConnected || (!want('google') && !want('telegram'))) return false;
  social.after = after;
  box.hidden = false;
  const w = Math.max(220, Math.min(400, box.clientWidth || 320));
  box.innerHTML = `${want('google') ? googleBtn(verb) : ''}${want('telegram') ? `<button type="button" class="tg-btn notranslate" translate="no" data-tg style="width:${w}px">${TG_ICON}<span>${verb} через Telegram</span></button>` : ''}`;
  if (want('telegram')) {
    // своя кнопка вместо виджета Telegram: открывает то же окно входа, но без чёрной рамки вокруг
    const b = $('[data-tg]', box);
    loadTg().catch(() => {});
    b.onclick = async () => {
      if (!window.Telegram?.Login?.auth) { try { await loadTg(); } catch { return toast('Telegram не загрузился. Проверьте интернет и попробуйте ещё раз.'); } }
      social.after = after;
      window.Telegram.Login.auth({ bot_id: pv.telegramId, request_access: 'write', lang: 'ru' }, (user) => { if (user) socialAuth('telegram', user); });
    };
  }
  if (want('google')) {
    const el = $('[data-g]', box);
    try {
      await loadGsi(pv.google);
      const lang = window.CGLang ? CGLang.current() : 'ru';
      window.google.accounts.id.renderButton($('.g-real', el), { type: 'standard', theme: 'outline', size: 'large', shape: 'rectangular', logo_alignment: 'center', text: 'continue_with', locale: lang, width: w });
    } catch { el.remove(); }
  }
  return true;
}

async function socialAuth(provider, body) {
  try {
    const r = await api('/auth/' + provider, { body });
    if (r.signup) return openSocialSignup(r.signup, social.after);
    state.me = r.user;
    if (r.linked) { toast(`Готово — теперь можно входить через ${PROV[provider]}`); return route(); }
    closeOverlay();
    toast(`Вы вошли как ${r.user.name}`);
    await afterLogin();
    const a = social.after;
    social.after = null;
    if (a) a(); else route();
  } catch (e) { toast(e.message); }
}

// Первый вход через Google/Telegram: выбрать ник — и профиль готов
function openSocialSignup(s, after) {
  const o = openOverlay(sheet('Почти готово', `
    <p class="muted" style="margin-bottom:12px">Вы вошли через ${PROV[s.provider] || s.provider}. Осталось выбрать ник — по нему вас будут находить. Пароль не нужен.</p>
    <p class="age-note"><b>Регистрация с 14 лет.</b> Если вам меньше 14, создать аккаунт нельзя.</p>
    <form class="form" id="sgF" novalidate>
      ${photoField('sg-ph', s.avatar, s.avatar ? `Фото из ${PROV[s.provider] || 'аккаунта'} — можно поменять` : 'Необязательно — можно добавить потом')}
      <div class="field"><label for="sg-user">Ник</label><input class="input" id="sg-user" name="username" value="${esc(s.username || '')}" autocapitalize="none" autocorrect="off" spellcheck="false" required maxlength="30">
        <p class="hint">Латиницей, от 3 символов: буквы, цифры, точка или _.</p></div>
      <div class="field"><label for="sg-name">Имя <span class="muted">(необязательно)</span></label><input class="input" id="sg-name" name="name" value="${esc(s.name || '')}" maxlength="60" placeholder="Как вас называть"></div>
      ${kindPick('cosplayer', 'sg-kind')}
      <div class="field"><label for="sg-spec">Ваше лучшее качество <span class="muted">(необязательно)</span></label><input class="input" id="sg-spec" name="specialty" maxlength="60" placeholder="Необязательно">
        <p class="hint">Крафт, вигмейкинг, грим, сценическое выступление, макияж и т. д.</p></div>
      <div class="row"><div class="field"><label for="sg-country">Страна</label><select class="input" id="sg-country" name="country">${countryOptions(C.guess())}</select></div>
        <div class="field"><label for="sg-city">Город <span class="muted">(необязательно)</span></label><input class="input" id="sg-city" name="city" placeholder="Необязательно"></div></div>
      ${consentBlock('sg')}
      <p class="error" id="sgErr" role="alert" hidden></p>
      <button class="btn primary lg block" type="submit">Зарегистрироваться</button>
    </form>`));
  let avatar = null;
  bindPhoto(o, 'sg-ph', (d) => (avatar = d));
  $('#sgF', o).onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    const err = $('#sgErr', o);
    const problems = validateForm(e.target, SIGNUP_RULES.filter(([sel]) => !/email|password/.test(sel)));
    if (problems.length) return showErr(err, problems.join('. ') + '.');
    const body = Object.fromEntries(new FormData(e.target));
    body.username = asUsername(body.username);
    body.ageOk = true;
    body.termsOk = true;
    body.ticket = s.ticket;
    body.theme = CG.stored() && !isBaseTheme(CG.stored()) ? CG.stored() : '';
    if (avatar) body.avatar = avatar;
    btn.disabled = true;
    try {
      const { user } = await api('/auth/complete', { body });
      state.me = user;
      closeOverlay();
      toast(`Аккаунт создан. Вы вошли как ${user.name}`);
      state.onboard = !after;
      await afterLogin();
      if (after) after(); else route();
    } catch (ex) { showErr(err, ex.message); btn.disabled = false; }
  };
}

async function afterLogin() {
  await refreshMe();
  if (!state.me) return;
  await loadThemes();
  await ensureTheme(state.me.theme);
  if (state.me.theme) { CG.apply(state.me.theme); CG.store(state.me.theme); nextOnboard(); }
  else if (CG.stored() && !isBaseTheme(CG.stored())) { await saveTheme(CG.stored(), true); nextOnboard(); }
  // персонаж необязателен: без выбора сайт остаётся в стиле Cosplaygram, сменить можно в меню в любой момент
  else { await saveTheme('classic', true); nextOnboard(); }
}
// После регистрации (и выбора персонажа) — предложить, на кого подписаться
function nextOnboard() {
  if (!state.onboard) return;
  state.onboard = false;
  setTimeout(() => openFollowSuggest(true), 700);
}

/* ----- фото профиля при регистрации ----- */
const photoField = (id, src, hint) => `<div class="ph-pick">
    <label for="${id}" class="ph-ava" id="${id}-p" aria-label="Выбрать фото профиля">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer">` : ic.image}</label>
    <div class="stack" style="gap:4px;min-width:0"><span class="label">Фото профиля</span>
      <label for="${id}" class="btn sm" style="align-self:flex-start">${ic.image}${src ? 'Сменить фото' : 'Выбрать фото'}</label>
      <span class="hint">${esc(hint)}</span></div>
    <input type="file" id="${id}" accept="image/*" hidden></div>`;
// Перетаскивание файлов с компьютера на поле выбора
function bindDrop(el, onFiles) {
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('over'); onFiles(e.dataTransfer.files); };
}
function bindPhoto(root, id, cb) {
  $('#' + id, root).onchange = async (e) => {
    try {
      const d = await readImage(e.target.files[0], 480);
      $('#' + id + '-p', root).innerHTML = `<img src="${d}" alt="">`;
      cb(d);
    } catch (x) { toast(x.message); }
  };
}

/* ----- рекомендации: на кого подписаться ----- */
async function toggleFollow(b) {
  b.disabled = true;
  try {
    const r = await api(`/users/${encodeURIComponent(b.dataset.fol)}/follow`, { method: 'POST' });
    b.classList.toggle('on', r.following);
    b.textContent = r.following ? 'Вы подписаны' : 'Подписаться';
  } catch (e) { toast(e.message); }
  b.disabled = false;
}
function bindFollow(root) {
  $$('[data-fol]', root).forEach((b) => (b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); toggleFollow(b); }));
}
const suggItem = (u) => `<div class="item sugg-item"><a href="${userLink(u)}" data-close>${ava(u, 46)}</a>
  <span style="min-width:0;flex:1"><a href="${userLink(u)}" data-close><h3>${esc(u.name)}${vmark(u)}</h3></a>
    <span class="meta">@${esc(u.username)} · ${esc(u.reason)}</span></span>
  <button class="btn sm" data-fol="${esc(u.username)}">Подписаться</button></div>`;
const suggCard = (u) => `<div class="sugg-card"><a href="${userLink(u)}">${ava(u, 64)}<b>${esc(u.name)}${vmark(u)}</b><span class="meta">${esc(u.reason)}</span></a>
  <button class="btn sm" data-fol="${esc(u.username)}">Подписаться</button></div>`;
async function openFollowSuggest(onboarding = false) {
  let r;
  try { r = await api('/suggestions?limit=15'); } catch { return; }
  if (!r.users.length) { if (!onboarding) toast('Пока некого посоветовать — вы подписаны на всех'); return; }
  const o = openOverlay(sheet(onboarding ? 'На кого подписаться' : 'Рекомендации', `
    <p class="muted" style="margin-bottom:12px">${onboarding ? 'Подпишитесь на косплееров — их' : 'Их'} новые работы будут в ленте «Подписки».</p>
    <div class="list">${r.users.map(suggItem).join('')}</div>
    <div class="row" style="gap:8px;margin-top:16px;flex-wrap:wrap"><button class="btn" id="sgAll">Подписаться на всех</button>
      <button class="btn primary" data-close style="flex:1">${onboarding ? 'Готово' : 'Закрыть'}</button></div>`));
  bindFollow(o);
  $('#sgAll', o).onclick = async (e) => {
    e.currentTarget.disabled = true;
    for (const b of $$('[data-fol]', o)) if (!b.classList.contains('on')) await toggleFollow(b);
    toast('Вы подписались');
  };
}
const SUGG_KEY = 'cg-sugg-hide';
const suggHidden = () => { try { return Date.now() - Number(localStorage.getItem(SUGG_KEY) || 0) < 7 * 864e5; } catch { return false; } };

async function logout() {
  await api('/logout', { method: 'POST' }).catch(() => {});
  S.wipe();
  state.me = null;
  state.unread = state.unreadDm = 0;
  toast('Вы вышли из аккаунта');
  if (location.hash && location.hash !== '#/') location.hash = '#/'; else route();
}

async function refreshMe() {
  try {
    const r = await api('/me', { keep: true });
    state.me = r.user;
    state.meUnknown = false;
    state.unread = r.unread || 0;
    state.unreadDm = r.unreadDm || 0;
    state.requests = r.requests || 0;
  } catch (e) { state.meError = e; } // связи нет: это не «гость», вход не показываем
  renderChrome();
}
async function refreshBadges() {
  try {
    const r = await api('/me', { keep: true });
    const changed = r.unread !== state.unread || r.unreadDm !== state.unreadDm || (r.requests || 0) !== state.requests;
    state.unread = r.unread || 0;
    state.unreadDm = r.unreadDm || 0;
    state.requests = r.requests || 0;
    if (changed) renderChrome();
  } catch {}
}

/* ================= карточки и просмотр ================= */
const likeBtn = (p) => `<button class="like ${p.liked ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}" aria-label="Нравится">${ic.heart}<span class="num" data-likes="${p.id}">${p.likeCount}</span></button>`;
const saveBtn = (p) => `<button class="iconbtn save ${p.saved ? 'on' : ''}" data-save="${p.id}" aria-pressed="${p.saved}" aria-label="${p.saved ? 'Убрать из сохранённого' : 'Сохранить'}">${ic.save}</button>`;
// Подпись к работе — как бирка: персонаж, откуда он, кто сделал и сколько часов ушло
const sourceLine = (p) => {
  const work = p.fandom && p.fandom !== p.character ? nt(p.fandom) : '';
  const kind = p.source ? SOURCES[p.source] : '';
  return work && kind ? `${work}, ${kind.toLowerCase()}` : work || kind;
};
const hoursText = (h) => (h ? `<span class="num nb">${h} ч работы</span>` : '');
// Бирка на фото: что это за публикация. У обычного фото бирки нет, у нескольких фото — их число
function photoTags(p) {
  if (p.video) return `<span class="ptag tl">Видео</span><span class="vbadge">${ic.play}<span class="num">${mmss(p.video.duration)}</span></span>`;
  const n = p.slides.length;
  if (p.kind === 'process') return `<span class="ptag tl">Процесс${n > 1 ? `, <span class="num">${n}</span> ${plural(n, 'шаг', 'шага', 'шагов')}` : ''}</span>`;
  return n > 1 ? `<span class="ptag tr"><span class="num">${n}</span> фото</span>` : '';
}
const openLabel = (p) => `${p.video ? `Видео ${mmss(p.video.duration)}` : p.kind === 'process' ? 'Процесс' : 'Открыть'}: ${esc(p.character || 'публикация')}`;
const authorLink = (a, size = 20) => `<a class="au" href="${userLink(a)}">${ava(a, size)}<span>${esc(a.username)}</span></a>`;
// сколько места фото занимает на экране — по этому браузер выбирает размер файла
const PIC = '(max-width: 560px) 50vw, (max-width: 1240px) 33vw, 300px';
function card(p, i) {
  const big = i % 9 === 0;
  const a = p.author || {};
  const src = sourceLine(p);
  return `<article class="card" data-post="${p.id}">
    <button class="card-img" data-open="${p.id}" aria-label="${openLabel(p)}">
      <img ${S.srcAttrs(p.slides[0]?.image, big ? '(max-width: 560px) 100vw, (max-width: 1240px) 66vw, 600px' : PIC, esc)} alt="" ${i < 3 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">${photoTags(p)}
    </button>
    <div class="card-h"><h2 class="card-t notranslate" translate="no">${esc(p.character || 'Без названия')}</h2>${likeBtn(p)}</div>
    ${src ? `<p class="card-f">${src}</p>` : ''}
    <div class="card-m">${authorLink(a)}${hoursText(p.hours)}</div>
  </article>`;
}
// Плитка без подписи: поиск и сохранённое
const tile = (p) => `<button class="tile" data-open="${p.id}" aria-label="${openLabel(p)}"><img ${S.srcAttrs(p.slides[0]?.image, PIC, esc)} alt="" loading="lazy" decoding="async">${p.video ? `<span class="vbadge">${ic.play}<span class="num">${mmss(p.video.duration)}</span></span>` : p.slides.length > 1 ? `<span class="ptag tr"><span class="num">${p.slides.length}</span></span>` : ''}</button>`;
// Работа в портфолио профиля: фото и подпись под ним; автор известен, поэтому его здесь нет
const workTile = (p) => `<article class="work" data-post="${p.id}">
  <button class="card-img" data-open="${p.id}" aria-label="${openLabel(p)}"><img ${S.srcAttrs(p.slides[0]?.image, PIC, esc)} alt="" loading="lazy" decoding="async">${photoTags(p)}</button>
  <h3 class="work-t notranslate" translate="no">${esc(p.character || 'Без названия')}</h3>
  <p class="card-f">${[sourceLine(p), p.hours ? `<span class="num nb">${p.hours} ч</span>` : ''].filter(Boolean).join(' · ')}</p>
</article>`;
// Лист процесса в мастерской: обложка, полное название, этапы с фото или описание ролика, автор
function procCard(p) {
  const a = p.author || {};
  const n = p.slides.length;
  const steps = !p.video && n > 1 ? p.slides.slice(0, 4) : [];
  const kind = p.video ? `${ic.video}<span class="num">Видео, ${mmss(p.video.duration)}</span>`
    : `${ic.layers}<span class="num">${n > 1 ? `Фото по шагам, ${n} ${plural(n, 'шаг', 'шага', 'шагов')}` : 'Фото процесса'}</span>`;
  const meta = [sourceLine(p), hoursText(p.hours)].filter(Boolean).join(' · ');
  return `<article class="proc" data-post="${p.id}">
    <button class="card-img" data-open="${p.id}" tabindex="-1" aria-hidden="true"><img ${S.srcAttrs(p.slides[0]?.image, PIC, esc)} alt="" loading="lazy" decoding="async">${p.video ? `<span class="vbadge">${ic.play}<span class="num">${mmss(p.video.duration)}</span></span>` : ''}</button>
    <div class="proc-b">
      <p class="proc-k">${kind}</p>
      <h2 class="proc-t notranslate" translate="no"><button type="button" data-open="${p.id}">${esc(p.character || 'Без названия')}</button></h2>
      ${meta ? `<p class="card-f">${meta}</p>` : ''}
      ${steps.length ? `<ol class="proc-steps">${steps.map((x, i) => `<li><img src="${esc(S.thumb(x.image, 160))}" alt="" loading="lazy" decoding="async"><span>${x.caption ? esc(x.caption) : `Шаг ${i + 1}`}</span></li>`).join('')}</ol>
        ${n > steps.length ? `<p class="proc-more small muted">и ещё <span class="num">${n - steps.length}</span> ${plural(n - steps.length, 'шаг', 'шага', 'шагов')}</p>` : ''}`
        : p.caption ? `<p class="proc-cap ugc notranslate" translate="no">${esc(p.caption)}</p>` : ''}
      <div class="card-m">${authorLink(a, 24)}${likeBtn(p)}</div>
    </div>
  </article>`;
}

// Число сменяется с коротким сдвигом: больше — снизу вверх, меньше — сверху вниз
function rollNumber(el, n) {
  const up = n > Number(el.textContent);
  el.textContent = n;
  if (!reducedMotion()) el.animate([{ transform: `translateY(${up ? 60 : -60}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
const liking = new Set();
function drawLike(id, liked, count) {
  $$(`[data-like="${id}"]`).forEach((x) => {
    if (x.classList.contains('on') !== liked) { x.classList.remove('pop'); void x.offsetWidth; if (liked) x.classList.add('pop'); }
    x.classList.toggle('on', liked);
    x.setAttribute('aria-pressed', String(liked));
    const lbl = $('.vt', x);
    if (lbl) lbl.textContent = liked ? 'Голос учтён' : 'Голосовать';
  });
  $$(`[data-likes="${id}"]`).forEach((x) => { if (+x.textContent !== count) rollNumber(x, count); });
}
// Отметка меняется сразу, сервер подтверждает. Не получилось — возвращаем как было
async function toggleLike(id) {
  if (liking.has(id)) return;
  liking.add(id);
  const b = $(`[data-like="${id}"]`), n = $(`[data-likes="${id}"]`);
  const was = !!b?.classList.contains('on'), count = +(n?.textContent || 0);
  if (b) drawLike(id, !was, Math.max(0, count + (was ? -1 : 1)));
  try {
    const r = await api(`/posts/${id}/like`, { method: 'POST' });
    drawLike(id, r.liked, r.likeCount);
    return r;
  } catch (e) { if (b) drawLike(id, was, count); throw e; } finally { liking.delete(id); }
}
function bindCards(root) {
  $$('[data-open]', root).forEach((b) => (b.onclick = () => openPost(b.dataset.open)));
  $$('[data-like]', root).forEach((b) => (b.onclick = () => requireAuth(() => toggleLike(b.dataset.like).catch((e) => toast(e.message)))));
  $$('[data-save]', root).forEach((b) => (b.onclick = () => requireAuth(async () => {
    try {
      const r = await api(`/posts/${b.dataset.save}/save`, { method: 'POST' });
      $$(`[data-save="${b.dataset.save}"]`).forEach((x) => { x.classList.toggle('on', r.saved); x.setAttribute('aria-pressed', String(r.saved)); });
      toast(r.saved ? 'Сохранено в «Сохранённое»' : 'Убрано из сохранённого');
    } catch (e) { toast(e.message); }
  })));
}

function carousel(p) {
  const n = p.slides.length;
  const step = p.slides.some((s) => s.caption);
  return `<div class="carousel ${step ? 'has-step' : ''}" data-i="0" data-n="${n}">
    <div class="track">${p.slides.map((s, i) => `<div class="slide"><img src="${esc(s.image)}" alt="${esc(p.character || 'Фото')}, фото ${i + 1}" draggable="false">${
      s.caption ? `<div class="step">${p.kind === 'process' ? `<b>Шаг ${i + 1} из ${n}</b>` : ''}${esc(s.caption)}</div>` : ''}</div>`).join('')}</div>
    ${n > 1 ? `<button class="nav prev" aria-label="Предыдущее фото" hidden>‹</button><button class="nav next" aria-label="Следующее фото">›</button>
      <div class="dots">${p.slides.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}
    <div class="heart">${ic.heart}</div>
  </div>`;
}
function bindCarousel(c, onDouble) {
  const n = +c.dataset.n;
  const track = $('.track', c);
  const go = (to) => {
    const i = Math.max(0, Math.min(n - 1, to));
    c.dataset.i = i;
    track.style.transform = `translateX(-${i * 100}%)`;
    if ($('.prev', c)) { $('.prev', c).hidden = i === 0; $('.next', c).hidden = i === n - 1; }
    $$('.dots i', c).forEach((x, j) => x.classList.toggle('on', j === i));
  };
  $('.prev', c)?.addEventListener('click', () => go(+c.dataset.i - 1));
  $('.next', c)?.addEventListener('click', () => go(+c.dataset.i + 1));
  let x0 = null, y0 = 0, last = 0, swiping = false;
  c.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; swiping = false; }, { passive: true });
  c.addEventListener('touchmove', (e) => {
    if (x0 === null || n < 2) return;
    const dx = e.touches[0].clientX - x0;
    if (!swiping && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.touches[0].clientY - y0)) { swiping = true; track.style.transition = 'none'; }
    if (swiping) track.style.transform = `translateX(calc(-${+c.dataset.i * 100}% + ${dx}px))`;
  }, { passive: true });
  c.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    track.style.transition = '';
    if (swiping) { go(+c.dataset.i + (Math.abs(dx) > 50 ? (dx < 0 ? 1 : -1) : 0)); return; }
    const t = Date.now();
    if (t - last < 320) { onDouble(); last = 0; } else last = t;
  });
  c.addEventListener('dblclick', onDouble);
  return go;
}

const commentHtml = (c, p) => {
  const can = state.me && (state.me.id === c.authorId || state.me.id === p.authorId || isMod(state.me));
  return `<div class="comment">${ava(c.author, 30)}<div class="t"><a href="${userLink(c.author)}"><b>${esc(c.author?.username)}</b></a><span ${ugcAttr}>${esc(c.text)}</span>
    <div class="small muted">${ago(c.createdAt)}</div></div>
    ${can ? `<button class="iconbtn" data-delc="${c.id}" aria-label="Удалить комментарий">${ic.trash}</button>` : ''}
    ${state.me && state.me.id !== c.authorId ? `<button class="iconbtn sm" data-report="comment:${c.id}" aria-label="Пожаловаться на комментарий">${ic.flag}</button>` : ''}</div>`;
};

function detailHtml(p, page, extra = {}) {
  const own = state.me && (state.me.id === p.authorId || isMod(state.me));
  const src = p.source ? SOURCES[p.source] : '';
  const sub = [p.fandom, src && src.toLowerCase() !== String(p.fandom).toLowerCase() ? src : ''].filter(Boolean).join(' · ');
  return `<div class="detail" ${page ? '' : 'role="dialog" aria-modal="true"'} aria-label="${esc(p.character || 'Публикация')}">
    ${p.video ? videoHtml(p) : carousel(p)}
    <div class="side">
      <div class="top">${page ? `<a class="iconbtn" href="#/" aria-label="В ленту">${ic.back}</a>` : ''}
        <div style="flex:1;min-width:0">${who(p.author, ago(p.createdAt))}</div>
        <button class="iconbtn" data-share aria-label="Поделиться">${ic.share}</button>
        ${own ? `<button class="iconbtn" data-edit aria-label="Изменить">${ic.edit}</button><button class="iconbtn" data-delpost aria-label="Удалить">${ic.trash}</button>`
          : `<button class="iconbtn" data-report="post:${p.id}" aria-label="Пожаловаться">${ic.flag}</button>`}
        ${page ? '' : `<button class="iconbtn" data-close aria-label="Закрыть">${ic.close}</button>`}
      </div>
      <div class="scroll">
        <div><div class="title notranslate" translate="no">${esc(p.character || 'Без названия')}</div>${sub ? `<div class="muted small" style="margin-top:4px">${esc(sub)}</div>` : ''}
          ${p.charId && CG.get(p.charId).id === p.charId ? `<a class="chip tag" style="margin-top:8px" href="#/?char=${p.charId}">Все косплеи: ${nt(charName(CG.get(p.charId)))}</a>` : ''}</div>
        ${p.video ? `<div class="small muted"><span data-views="${p.id}">${viewsText(p.viewCount || 0)}</span> · видео ${mmss(p.video.duration)}</div>` : ''}
        ${p.video?.track ? trackCredit(p.video.track) : ''}
        ${lookBlock(extra)}
        ${p.caption ? `<div><p ${ugcAttr} style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(p.caption)}</p>${mtLink(p.caption)}</div>` : ''}
        ${tagChips(p.tags)}
        ${p.materials.length ? `<div class="chips wrap">${p.materials.map((m) => `<a class="chip tag" href="#/search?q=${encodeURIComponent(m)}">${esc(m)}</a>`).join('')}</div>` : ''}
        ${p.hours ? tape(p.hours) : ''}
        <div class="hr"></div>
        <div id="cmts" class="stack" style="gap:12px">${p.comments.map((c) => commentHtml(c, p)).join('') || '<p class="muted small" id="noC">Пока без комментариев. Спросите про материалы или технику.</p>'}</div>
      </div>
      <div class="bar">${likeBtn(p)}<button class="iconbtn" data-focusc aria-label="Комментировать">${ic.comment}</button><span class="grow"></span>${saveBtn(p)}</div>
      <form class="cform" id="cForm"><input class="input" name="text" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Комментарий" aria-label="Комментарий">
        <button class="btn primary" aria-label="Отправить комментарий">${ic.send}</button></form>
    </div></div>`;
}

function bindDetail(root, p) {
  const c = $('.carousel', root);
  // у видео вместо листалки — плеер; стрелки клавиатуры перематывает сам плеер
  const stopVideo = p.video ? bindVideo(root, p) : null;
  const go = !c ? () => {} : bindCarousel(c, () => {
    const h = $('.heart', c);
    h.classList.remove('go'); void h.offsetWidth; h.classList.add('go');
    const b = $(`[data-like="${p.id}"]`, root);
    if (b && !b.classList.contains('on')) toggleLike(p.id).catch((e) => toast(e.message));
  });
  const keys = (e) => {
    if (!c || e.target.closest('input, textarea, video')) return;
    if (e.key === 'ArrowRight') go(+c.dataset.i + 1);
    if (e.key === 'ArrowLeft') go(+c.dataset.i - 1);
  };
  document.addEventListener('keydown', keys);
  bindCards(root);
  bindReports(root);
  $('[data-share]', root).onclick = () => share(`#/p/${p.id}`, p.character);
  $('[data-focusc]', root).onclick = () => $('#cForm input', root).focus();
  $('[data-edit]', root)?.addEventListener('click', () => openEdit(p));
  $('[data-delpost]', root)?.addEventListener('click', confirmTwice(async () => {
    await api('/posts/' + p.id, { method: 'DELETE' });
    toast('Публикация удалена');
    closeOverlay({ silent: true });
    if (curKey() === 'p') location.hash = '#/'; else route();
  }, 'Нажмите ещё раз, чтобы удалить публикацию'));
  const forgetC = S.keepText($('#cForm input', root), 'comment:' + p.id);
  $('#cForm', root).onsubmit = (e) => {
    e.preventDefault();
    requireAuth(async () => {
      const inp = e.target.elements.text;
      const text = inp.value.trim();
      if (!text) return;
      try {
        const { comment } = await api(`/posts/${p.id}/comments`, { body: { text } });
        inp.value = '';
        forgetC();
        $('#noC', root)?.remove();
        $('#cmts', root).insertAdjacentHTML('beforeend', commentHtml(comment, p));
        bindDelComments(root);
        bindReports($('#cmts', root));
        $('#cmts', root).lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (err) { toast(err.message); }
    });
  };
  bindDelComments(root);
  return () => { document.removeEventListener('keydown', keys); stopVideo?.(); };
}
function bindDelComments(root) {
  $$('[data-delc]', root).forEach((b) => (b.onclick = confirmTwice(async () => {
    await api('/comments/' + b.dataset.delc, { method: 'DELETE' });
    b.closest('.comment').remove();
    toast('Комментарий удалён');
  }, 'Нажмите ещё раз, чтобы удалить комментарий')));
}

async function openPost(id) {
  let p, extra;
  try { ({ post: p, ...extra } = await api('/posts/' + id)); } catch (e) { return toast(e.message); }
  let off = null;
  const o = openOverlay(detailHtml(p, false, extra), { full: true, onClose: () => off?.() });
  off = bindDetail(o, p);
}
async function pagePost(id) {
  let p, extra;
  try { ({ post: p, ...extra } = await api('/posts/' + id)); }
  catch (e) { if (!isGone(e)) throw e; view().innerHTML = '<div class="empty"><h2>Публикация не найдена</h2><p>Возможно, автор её удалил.</p><a class="btn" href="#/">В ленту</a></div>'; return; }
  view().innerHTML = `<div class="page-detail">${detailHtml(p, true, extra)}</div>`;
  state.cleanup = bindDetail(view(), p);
}

function confirmTwice(fn, msg) {
  return async function (e) {
    const b = e.currentTarget;
    if (b.dataset.armed !== '1') {
      b.dataset.armed = '1';
      toast(msg);
      setTimeout(() => delete b.dataset.armed, 3200);
      return;
    }
    delete b.dataset.armed;
    try { await fn(); } catch (err) { toast(err.message); }
  };
}

// Кнопки «Пожаловаться» (data-report="тип:id") открывают форму жалобы из safety.js
function bindReports(root) {
  $$('[data-report]', root).forEach((b) => (b.onclick = () => { const [type, id] = b.dataset.report.split(':'); openReport(type, id); }));
}

/* ================= создание и редактирование ================= */
const charDatalist = () => `<datalist id="charList">${CG.THEMES.filter((t) => t.cat).map((t) => `<option value="${esc(t.name)}">${esc(t.from)}</option>`).join('')}</datalist>`;
const CAT_TO_SOURCE = { anime: 'anime', manga: 'manga', book: 'book', film: 'film', game: 'game' };
const findChar = (name) => CG.THEMES.find((t) => t.cat && t.name.toLowerCase() === String(name || '').trim().toLowerCase());
function bindCharInput(root, hint) {
  const inp = $('[name=character]', root);
  const sync = () => {
    const t = findChar(inp.value);
    root.dataset.charId = t ? t.id : '';
    if (t) {
      $('#cr-src', root).value = CAT_TO_SOURCE[t.cat];
      const fa = $('[name=fandom]', root);
      if (fa && !fa.value) fa.value = t.from;
      if (hint) hint.textContent = `Персонаж из каталога: ${charName(t)}, ${charWork(t)}. Фото появится на его карточке.`;
    } else if (hint) hint.textContent = 'Если персонаж есть в каталоге, ваше фото появится на его карточке.';
  };
  inp.addEventListener('input', sync);
  sync();
}
const sourceSelect = (val = '') => `<select class="input" id="cr-src" name="source">
  <option value="">Не указано</option>${Object.entries(SOURCES).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${v}</option>`).join('')}</select>`;

function openCreate(kind = 'costume') {
  const shots = [];
  const o = openOverlay(sheet('Новая публикация', `<form class="form" id="crF" novalidate>
      <div class="seg" role="tablist">
        <button type="button" data-kind="costume">Костюм</button>
        <button type="button" data-kind="process">Процесс</button>
        <button type="button" data-kind="video">Видео</button>
        <button type="button" data-kind="story">История</button>
      </div>
      <p class="hint" id="crHint"></p>
      <label class="drop" id="drop" for="crFiles">${ic.image}<b>Добавить фото</b><span class="small">С телефона или компьютера</span></label>
      <input type="file" id="crFiles" accept="image/*" multiple hidden>
      <div class="shots" id="shots"></div>
      <div id="postF" class="form">
        <div class="field"><label for="cr-ch">Персонаж или название образа</label><input class="input" id="cr-ch" name="character" maxlength="80" list="charList" autocomplete="off" placeholder="Начните вводить: Мику, Годжо, Эльза…">
          ${charDatalist()}<span class="hint" id="crChHint">Если персонаж есть в каталоге, ваше фото появится на его карточке.</span></div>
        <div class="row"><div class="field"><label for="cr-src">Откуда персонаж</label>${sourceSelect()}</div>
          <div class="field"><label for="cr-fa">Произведение</label><input class="input" id="cr-fa" name="fandom" maxlength="80" placeholder="Название аниме, фильма…"></div></div>
        <div class="field"><label for="cr-ca">Описание</label><textarea class="input" id="cr-ca" name="caption" maxlength="2200" placeholder="Что было самым сложным? Чем гордитесь?"></textarea></div>
        <div class="row"><div class="field"><label for="cr-ma">Материалы через запятую</label><input class="input" id="cr-ma" name="materials" maxlength="300" placeholder="EVA 10 мм, бархат"></div>
          <div class="field" style="flex:0 1 130px"><label for="cr-ho">Часов работы</label><input class="input num" id="cr-ho" name="hours" type="number" inputmode="numeric" min="0" max="5000" placeholder="40"></div></div>
      </div>
      <div id="storyF" class="field" hidden><label for="cr-st">Подпись</label><input class="input" id="cr-st" name="text" maxlength="120" placeholder="Крашу шлем, день 3"></div>
      <p class="error" id="crE" role="alert" hidden></p>
      <button class="btn primary lg block" type="submit" id="crB">Опубликовать</button>
    </form>`));
  const draw = () => {
    $('#shots', o).innerHTML = shots.map((s, i) => `<div class="shot"><img src="${s.image}" alt="Фото ${i + 1}">
      ${kind === 'process' ? `<input class="input" data-cap="${i}" value="${esc(s.caption)}" maxlength="300" placeholder="Шаг ${i + 1}: что происходит?" aria-label="Подпись к шагу ${i + 1}">` : `<span class="small muted">${i ? 'Фото ' + (i + 1) : 'Обложка'}</span>`}
      <span class="ctrls">${i ? `<button type="button" class="iconbtn" data-up="${i}" aria-label="Переместить выше">${ic.up}</button>` : ''}
      <button type="button" class="iconbtn" data-rm="${i}" aria-label="Убрать фото ${i + 1}">${ic.close}</button></span></div>`).join('');
    $$('[data-cap]', o).forEach((inp) => inp.addEventListener('input', () => (shots[+inp.dataset.cap].caption = inp.value)));
    $$('[data-rm]', o).forEach((b) => (b.onclick = () => { shots.splice(+b.dataset.rm, 1); draw(); }));
    $$('[data-up]', o).forEach((b) => (b.onclick = () => { const i = +b.dataset.up; [shots[i - 1], shots[i]] = [shots[i], shots[i - 1]]; draw(); }));
    const max = kind === 'story' ? 1 : 10;
    $('#drop', o).hidden = shots.length >= max;
    $('#crFiles', o).multiple = kind !== 'story';
  };
  const setKind = (k) => {
    // видео — отдельная форма: файл ролика, обложка, образ, теги и музыка
    if (k === 'video') { closeOverlay({ silent: true }); openVideoCreate(); return; }
    kind = k;
    $$('[data-kind]', o).forEach((b) => b.classList.toggle('on', b.dataset.kind === k));
    $('#postF', o).hidden = k === 'story';
    $('#storyF', o).hidden = k !== 'story';
    $('#crHint', o).textContent = k === 'process' ? 'Добавьте фото по порядку (до 10) и подпишите каждый шаг.'
      : k === 'story' ? 'Одно фото незаконченной работы. История пропадёт через сутки.' : 'До 10 фото. Первое станет обложкой.';
    if (k === 'story') shots.splice(1);
    draw();
  };
  const add = async (files) => {
    const limit = kind === 'story' ? 1 : 10;
    const list = [...files];
    if (list.length > limit - shots.length) toast(`Можно добавить ещё ${limit - shots.length} фото`);
    for (const f of list.slice(0, limit - shots.length)) {
      try { shots.push({ image: await readImage(f), caption: '' }); } catch (e) { toast(e.message); }
    }
    draw();
  };
  $$('[data-kind]', o).forEach((b) => (b.onclick = () => setKind(b.dataset.kind)));
  bindCharInput($('#crF', o), $('#crChHint', o));
  $('#crFiles', o).onchange = (e) => { add(e.target.files); e.target.value = ''; };
  bindDrop($('#drop', o), add);
  $('#crF', o).onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#crE', o);
    err.hidden = true;
    if (!shots.length) { showErr(err, 'Добавьте хотя бы одно фото'); return; }
    const b = $('#crB', o);
    b.disabled = true;
    b.textContent = 'Загружаем…';
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      if (kind === 'story') {
        await api('/stories', { body: { image: shots[0].image, text: fd.text } });
        toast('История опубликована');
      } else {
        await api('/posts', { body: { ...fd, kind, slides: shots, charId: $('#crF', o).dataset.charId || '' } });
        toast('Опубликовано');
        loadChars(true);
      }
      forget();
      closeOverlay({ silent: true });
      const target = kind === 'process' ? '#/process' : '#/';
      if ((location.hash || '#/') === target) route(); else location.hash = target;
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      b.disabled = false;
      b.textContent = 'Опубликовать';
    }
  };
  setKind(kind);
  const forget = S.keepForm($('#crF', o), 'create', { lost: 'Фото нужно выбрать заново.' });
}

function openEdit(p) {
  const o = openOverlay(sheet('Изменить публикацию', `<form class="form" id="edF">
    <div class="field"><label for="ed-ch">Персонаж или название образа</label><input class="input" id="ed-ch" name="character" maxlength="80" list="charList" autocomplete="off" value="${esc(p.character)}">${charDatalist()}<span class="hint" id="edHint"></span></div>
    <div class="row"><div class="field"><label for="cr-src">Откуда персонаж</label>${sourceSelect(p.source)}</div>
      <div class="field"><label for="ed-fa">Произведение</label><input class="input" id="ed-fa" name="fandom" maxlength="80" value="${esc(p.fandom)}"></div></div>
    <div class="field"><label for="ed-ca">Описание</label><textarea class="input" id="ed-ca" name="caption" maxlength="2200">${esc(p.caption)}</textarea></div>
    <div class="row"><div class="field"><label for="ed-ma">Материалы через запятую</label><input class="input" id="ed-ma" name="materials" maxlength="300" value="${esc(p.materials.join(', '))}"></div>
      <div class="field" style="flex:0 1 130px"><label for="ed-ho">Часов работы</label><input class="input num" id="ed-ho" name="hours" type="number" inputmode="numeric" min="0" max="5000" value="${p.hours || ''}"></div></div>
    ${p.kind === 'process' ? p.slides.map((s, i) => `<div class="field"><label for="ed-c${i}">Шаг ${i + 1}</label><input class="input" id="ed-c${i}" data-step="${i}" maxlength="300" value="${esc(s.caption)}"></div>`).join('') : ''}
    <p class="error" id="edE" role="alert" hidden></p>
    <button class="btn primary lg block">Сохранить изменения</button></form>`));
  bindCharInput($('#edF', o), $('#edHint', o));
  $('#edF', o).onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.charId = $('#edF', o).dataset.charId || '';
    if (p.kind === 'process') body.captions = $$('[data-step]', o).map((x) => x.value);
    try {
      await api('/posts/' + p.id, { method: 'PATCH', body });
      toast('Изменения сохранены');
      loadChars(true);
      closeOverlay({ silent: true });
      await route();
      if (curKey() !== 'p') openPost(p.id);
    } catch (err) { showErr($('#edE', o), err.message); }
  };
}

/* ================= истории ================= */
function seenMap() { try { return JSON.parse(localStorage.getItem('cg-seen') || '{}'); } catch { return {}; } }
async function wipRow() {
  const { groups } = await api('/stories');
  state.groups = groups;
  const seen = seenMap();
  if (!groups.length) return `<div class="wip-none"><button class="btn sm ghost" data-act="create-story">${ic.plus}Показать работу в процессе</button></div>`;
  return `<div class="wip" aria-label="Истории участников">
    <button class="wip-item add" data-act="create-story" aria-label="Добавить работу в процессе"><span class="ring"><span class="add">${ic.plus}</span></span><span class="n">Добавить</span></button>
    ${groups.map((g, i) => `<button class="wip-item ${seen[g.author.id] === g.items.at(-1).id ? 'seen' : ''}" data-story="${i}" aria-label="Работа в процессе: ${esc(g.author.username)}">
      <span class="ring"><img src="${esc(S.thumb(g.items.at(-1).image, 160))}" alt="" loading="lazy" decoding="async"></span><span class="n">${esc(g.author.username)}</span></button>`).join('')}</div>`;
}
function openStory(gi, ii = 0) {
  const g = state.groups[gi];
  if (!g) return closeOverlay();
  const s = g.items[ii];
  if (ii === g.items.length - 1) {
    const m = seenMap();
    m[g.author.id] = s.id;
    try { localStorage.setItem('cg-seen', JSON.stringify(m)); } catch {}
  }
  const o = openOverlay(`<div class="story" role="dialog" aria-modal="true" aria-label="Работа в процессе: ${esc(g.author.username)}">
    <img src="${esc(s.image)}" alt="">
    <div class="bars">${g.items.map((_, i) => `<span class="bar"><i style="width:${i < ii ? 100 : 0}%"></i></span>`).join('')}</div>
    <a class="sh" href="${userLink(g.author)}">${ava(g.author, 32)}<b>${esc(g.author.username)}</b><span class="small" style="opacity:.85">${ago(s.createdAt)}</span></a>
    ${s.text ? `<div class="txt">${esc(s.text)}</div>` : ''}
    <button class="zone l" aria-label="Назад"></button><button class="zone r" aria-label="Дальше"></button>
    <button class="iconbtn x" data-close aria-label="Закрыть">${ic.close}</button></div>`, {
    full: true,
    onClose: () => $$('[data-story]').forEach((b) => { const gg = state.groups[+b.dataset.story]; if (gg && seenMap()[gg.author.id] === gg.items.at(-1).id) b.classList.add('seen'); }),
  });
  const next = () => (ii + 1 < g.items.length ? openStory(gi, ii + 1) : gi + 1 < state.groups.length ? openStory(gi + 1) : closeOverlay());
  const prev = () => (ii > 0 ? openStory(gi, ii - 1) : gi > 0 ? openStory(gi - 1) : null);
  $('.zone.r', o).onclick = next;
  $('.zone.l', o).onclick = prev;
  const bar = $$('.bar i', o)[ii];
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(() => { bar.style.transition = 'width 5s linear'; bar.style.width = '100%'; });
  else bar.style.width = '100%';
  clearTimeout(state.timers.story);
  state.timers.story = setTimeout(next, 5000);
}

/* ================= стартовый экран ================= */
// Экран входа для гостя: сверху заставка (splash.js), под ней вход — сначала кнопки сервисов,
// почта на втором шаге. На телефоне кнопки внизу, под большим пальцем. Фотографий людей и масок нет.
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const welcomeHash = (mode, { mail = false } = {}) => {
  const q = new URLSearchParams();
  if (state.authNext) q.set('next', state.authNext);
  if (mail) q.set('by', 'mail');
  return `#/${mode}${q.size ? '?' + q : ''}`;
};
// Шаг 1 — способ входа, шаг 2 — форма с почтой и паролем. Если вход через сервисы не настроен, форма открывается сразу
async function pageWelcome(mode, { notice = '', mail = false } = {}) {
  const reg = mode === 'register';
  const pv = await getProviders();
  const social = !!(pv.google || pv.telegram);
  const step = social && !mail ? 1 : 2;
  const was = Number($('.wl')?.dataset.step || 0);
  const splashFrom = $('.wl-splash')?.getBoundingClientRect();
  view().innerHTML = `<section class="wl" data-step="${step}">
    ${CGSplash.html()}
    <div class="wl-panel">
      <div class="wl-brand"><h1 class="notranslate" translate="no">Cosplaygram</h1></div>
      ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}
      ${step === 2 && social ? `<a class="wl-back" href="${welcomeHash(mode)}">${ic.back}Другие способы</a>` : ''}
      ${reg ? '<p class="wl-age"><b>Регистрация с 14 лет.</b> Если вам меньше 14, создать аккаунт нельзя.</p>' : ''}
      <div id="wlPanel">${step === 1 ? `<div class="social" id="socBox"></div>
        <a class="btn block" id="wlMail" href="${welcomeHash(mode, { mail: true })}">${ic.letter}${reg ? 'Зарегистрироваться по почте' : 'Войти по почте'}</a>` : ''}</div>
      <p class="wl-swap">${reg ? 'Уже есть аккаунт?' : 'Ещё нет аккаунта?'} <a id="wlSwap" href="${welcomeHash(reg ? 'login' : 'register')}">${reg ? 'Войти' : 'Зарегистрироваться'}</a></p>
      <nav class="wl-links" aria-label="Документы и язык"><a href="/privacy" target="_blank" rel="noopener">Конфиденциальность</a><a href="/terms" target="_blank" rel="noopener">Условия</a><a href="/rules" target="_blank" rel="noopener">Правила сообщества</a><a href="/support" target="_blank" rel="noopener">Поддержка</a><button type="button" class="link-btn" data-act="lang">Язык: ${esc(CGLang.name(CGLang.current()))}</button></nav>
    </div>
  </section>`;
  const splash = $('.wl-splash');
  state.cleanup = CGSplash.mount(splash, { spin: step === 1 });
  if (step === 1) mountSocial($('#socBox'), { after: afterAuth, verb: reg ? 'Зарегистрироваться' : 'Войти' });
  else {
    renderAuthPanel($('#wlPanel'), mode);
    if (!isMobile()) $(reg ? '#au-mail' : '#au-user')?.focus({ preventScroll: true });
  }
  // вперёд — въезд справа, назад — слева; заставка переезжает на новое место, а не появляется заново
  if (was && was !== step && !reducedMotion()) {
    const to = splash.getBoundingClientRect();
    if (splashFrom?.width && to.width) splash.animate([{ transformOrigin: '0 0', transform: `translate(${splashFrom.left - to.left}px, ${splashFrom.top - to.top}px) scale(${splashFrom.width / to.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
    $('#wlPanel').animate([{ transform: `translateX(${step > was ? 28 : -28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/* ================= лента ================= */
const FILTERS = [['', 'Все'], ['following', 'Подписки'], ['near', 'Моя страна'], ['process', 'Процесс'], ['video', 'Видео'], ['anime', 'Аниме'], ['manga', 'Манга'], ['book', 'Книги'], ['film', 'Фильмы'], ['game', 'Игры'], ['original', 'Ориджинал']];
function feedQuery(f, before) {
  const q = new URLSearchParams();
  if (f.startsWith('char:')) q.set('char', f.slice(5));
  else if (f === 'following') q.set('mode', 'following');
  else if (f === 'process') q.set('kind', 'process');
  else if (f === 'video') q.set('kind', 'video');
  else if (f === 'near') q.set('country', state.me?.country || '');
  else if (f) q.set('source', f);
  if (before) q.set('before', before);
  return '/feed?' + q;
}
const monthLabel = (m) => { const s = String(m || '').replace(/\s*г\.?$/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };
// Часы работы — отрезок сантиметровой ленты: чем дольше шили, тем он длиннее (целая лента — 150 часов)
const tape = (hours) => `<span class="tape" role="img" aria-label="${hours} ${plural(hours, 'час', 'часа', 'часов')} работы">
  <span class="tape-l" style="--len:${Math.max(24, Math.min(100, Math.round(hours / 1.5)))}%"><b class="num">${hours}</b></span><small><span class="tp-full">${plural(hours, 'час', 'часа', 'часов')} работы</span><span class="tp-short">ч</span></small></span>`;
const votes = (n) => `<b class="num">${n}</b> ${plural(n, 'голос', 'голоса', 'голосов')}`;
// Костюм месяца — узкая полоса над лентой: лидер голосования и следующие места. Лента остаётся главной
function spotlight(top, month) {
  const p = top[0];
  if (!p) return '';
  return `<section class="month" aria-label="Костюм месяца">
    <button class="mo-pic" data-open="${p.id}" tabindex="-1" aria-hidden="true"><img src="${esc(S.thumb(p.slides[0]?.image, 480))}" alt=""></button>
    <div class="mo-body">
      <p class="mo-kick">Костюм месяца, ${esc(monthLabel(month).toLowerCase())}</p>
      <h2 class="mo-name notranslate" translate="no"><button type="button" data-open="${p.id}">${esc(p.character)}</button></h2>
      <div class="mo-meta">${authorLink(p.author || {}, 20)}${p.hours ? tape(p.hours) : ''}</div>
      <div class="mo-acts"><button class="btn primary sm like ${p.liked ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}">${ic.heart}<span class="vt">${p.liked ? 'Голос учтён' : 'Голосовать'}</span></button>
        <span class="votes muted">${votes(p.score)}</span></div>
    </div>
    ${top.length > 1 ? `<ol class="mo-rank" start="2" aria-label="Следующие места">${top.slice(1).map((x, i) => `<li><button data-open="${x.id}"><span class="pl num">${i + 2}</span><img src="${esc(S.thumb(x.slides[0]?.image, 160))}" alt="" loading="lazy" decoding="async"><span class="t notranslate" translate="no">${esc(x.character)}</span><span class="v num" aria-label="${x.score} ${plural(x.score, 'голос', 'голоса', 'голосов')}">${x.score}</span></button></li>`).join('')}</ol>` : ''}
    </section>`;
}

async function pageFeed(params) {
  const charF = params.get('char') && CG.get(params.get('char')).id === params.get('char') ? params.get('char') : '';
  if (charF) return pageCharFeed(charF);
  if (params.get('tag')) return pageTagFeed(params.get('tag'));
  const f = FILTERS.some(([k]) => k === params.get('f')) ? params.get('f') : '';
  const [wip, { posts }, contest, { events }, sugg] = await Promise.all([
    wipRow().catch(() => ''), api(feedQuery(f)), f ? { top: [] } : api('/contest').catch(() => ({ top: [] })), f ? { events: [] } : api('/events').catch(() => ({ events: [] })),
    state.me && !f && !suggHidden() ? api('/suggestions?limit=10').catch(() => ({ users: [] })) : { users: [] },
  ]);
  const showSugg = sugg.users.length > 0 && sugg.following < 30;
  const next = events.find((e) => e.date >= todayLocal());
  const label = FILTERS.find(([k]) => k === f)[1];
  const empty = {
    following: ['Здесь будут работы тех, на кого вы подписаны', 'Подпишитесь на косплееров и мастеров — их публикации соберутся здесь.', '<a class="btn" href="#/people">Найти людей</a>'],
    near: ['В вашей стране пока нет публикаций', 'Опубликуйте свою работу — она появится здесь.', '<button class="btn primary" data-act="create">Опубликовать</button>'],
    process: ['Пока нет пошаговых публикаций', 'Покажите, как вы делали свой костюм.', '<button class="btn primary" data-act="create-process">Показать процесс</button>'],
    video: ['Пока нет видео о создании костюмов', 'Снимите, как шьёте или красите, и покажите другим.', '<button class="btn primary" data-act="create-video">Опубликовать видео</button>'],
  }[f] || [f ? `Пока нет работ в разделе «${label}»` : 'Пока нет публикаций', 'Опубликуйте свою работу — она появится здесь.', '<button class="btn primary" data-act="create">Опубликовать</button>'];
  // Рекомендации стоят внутри ленты, после первых работ: первый экран остаётся за фотографиями
  const suggHtml = showSugg ? `<section class="sugg" id="sugg"><div class="sugg-h"><h2>На кого подписаться</h2>
      <span class="row-acts"><button class="btn sm ghost" id="sgMore">Показать всех</button><button class="iconbtn" id="sgHide" aria-label="Скрыть рекомендации">${ic.close}</button></span></div>
      <div class="sugg-row">${sugg.users.map(suggCard).join('')}</div></section>` : '';
  view().innerHTML = `
    <h1 class="sr-only">Лента работ</h1>
    ${wip}
    ${f ? '' : spotlight(contest.top, contest.month)}
    ${next ? `<a class="next-ev" href="#/events/${next.id}"><span class="k">Ближайшее мероприятие</span><span class="d"><b class="num">${+next.date.slice(8)}</b> ${MONTHS[+next.date.slice(5, 7) - 1]}</span><span class="t"><b>${esc(next.title)}</b><span>${[eventStatus(next, todayLocal()).text.toLowerCase(), esc(next.city), next.goingCount ? `идут ${next.goingCount}` : ''].filter(Boolean).join(', ')}</span></span>${ic.right}</a>` : ''}
    <div class="filters">${textTabs('Фильтр работ', FILTERS.filter(([k]) => (k !== 'near' || C.valid(state.me?.country)) && ((k !== 'process' && k !== 'video') || k === f)).map(([k, v]) => [`#/${k ? '?f=' + k : ''}`, k === 'near' ? C.name(state.me.country) : v, k === f]))}</div>
    ${posts.length ? `<div class="grid rhythm" id="cards">${posts.slice(0, 5).map(card).join('')}${suggHtml}${posts.slice(5).map((p, i) => card(p, i + 5)).join('')}</div><div class="more" id="more"></div>`
      : `${suggHtml}<div class="empty"><h2>${empty[0]}</h2><p>${empty[1]}</p>${empty[2]}</div>`}`;
  $$('[data-story]').forEach((b) => (b.onclick = () => openStory(+b.dataset.story)));
  bindCards(view());
  if (showSugg) {
    bindFollow($('#sugg'));
    $('#sgMore').onclick = () => openFollowSuggest(false);
    $('#sgHide').onclick = () => { try { localStorage.setItem(SUGG_KEY, String(Date.now())); } catch {} $('#sugg').remove(); toast('Скрыли на неделю'); };
  }
  if (posts.length >= 20) infinite(posts, f);
}
function infinite(posts, f) {
  const more = $('#more');
  let busy = false, done = false;
  const load = async () => {
    if (busy || done) return false;
    busy = true;
    let ok = true;
    more.innerHTML = '<span class="muted small">Загружаем…</span>';
    try {
      const r = await api(feedQuery(f, posts.at(-1).createdAt));
      const from = posts.length;
      posts.push(...r.posts);
      const wrap = document.createElement('div');
      wrap.innerHTML = r.posts.map((p, i) => card(p, from + i)).join('');
      bindCards(wrap);
      $('#cards').append(...wrap.children);
      if (r.posts.length < 20) { done = true; more.innerHTML = '<span class="muted small">Вы посмотрели всё</span>'; state.observer?.disconnect(); }
      else more.innerHTML = '';
    } catch { ok = false; more.innerHTML = '<button class="btn" id="moreB">Показать ещё</button>'; $('#moreB').onclick = load; }
    busy = false;
    return ok;
  };
  state.more = load;
  state.observer = new IntersectionObserver((en) => en[0].isIntersecting && load(), { rootMargin: '600px' });
  state.observer.observe(more);
}

async function pageCharFeed(id) {
  const t = CG.get(id);
  await loadChars();
  const { posts } = await api(feedQuery('char:' + id));
  view().innerHTML = `<div class="page-head"><div class="who"><span class="cd-art sm" style="${CG.styleAttr(t)}">${charIcon(t)}</span>
      <div><h1>${nt(charName(t))}</h1><p class="muted">${nt(charWork(t))}, ${posts.length} ${plural(posts.length, 'косплей', 'косплея', 'косплеев')} на Cosplaygram</p></div></div>
    <button class="btn primary" data-act="create">${ic.plus}Показать свой косплей</button></div>
    ${posts.length ? `<div class="grid">${posts.map(card).join('')}</div>` : `<div class="empty"><h2>Пока никто не показал косплей ${nt(charName(t))}</h2><p>Опубликуйте свой — фото появится на карточке персонажа.</p></div>`}`;
  bindCards(view());
}

// Мастерская — как это сделано: фото по шагам и видео о создании костюмов.
// Листы процесса идут в две колонки. Создать публикацию можно кнопками в шапке страницы — в одном месте
async function pageProcess(params = new URLSearchParams()) {
  const f = ['steps', 'video'].includes(params.get('f')) ? params.get('f') : '';
  const { posts } = await api('/feed?kind=' + (f === 'steps' ? 'process' : f === 'video' ? 'video' : 'making'));
  const tab = (k, t) => ['#/process' + (k ? '?f=' + k : ''), t, k === f];
  const invite = `<div class="empty"><h2>${f === 'video' ? 'Пока нет видео о создании костюмов' : 'Пока нет публикаций о процессе'}</h2>
    <p>${f === 'video' ? 'Снимите, как шьёте, клеите или красите. Ролик до трёх минут' : 'Выкройка, примерка, покраска, готовый костюм: по фото на шаг и пара слов к каждому'}</p></div>`;
  view().innerHTML = `<div class="page-head"><div><h1>Мастерская</h1><p class="muted">Как сделаны костюмы: фото по шагам и видео от выкройки до готовой работы</p></div>
    <div class="head-acts"><button class="btn primary" data-act="create-process">${ic.plus}Фото по шагам</button><button class="btn" data-act="create-video">${ic.video}Видео</button></div></div>
    <div class="filters">${textTabs('Что показать', [tab('', 'Всё'), tab('steps', 'Фото по шагам'), tab('video', 'Видео')])}</div>
    <div class="procs">${posts.map(procCard).join('') || invite}</div>`;
  bindCards(view());
}

/* ================= поиск и мастера ================= */
// Строка каталога людей: кто это, чем занимается и последние работы — их видно сразу, без перехода в профиль.
// Работы приходят с сервера только тем, кому открыт профиль
const personItem = (u) => {
  const works = u.portfolio || [];
  const facts = [u.priceFrom ? `<b class="num pf">${priceText(u.priceFrom)}</b>` : '', u.reviews ? rateText(u.rating, u.reviews) : '',
    u.followers != null ? `<span class="num">${u.followers}</span> ${plural(u.followers, 'подписчик', 'подписчика', 'подписчиков')}` : ''].filter(Boolean).join(' · ');
  return `<a class="item person ${works.length ? 'has-works' : ''}" href="${userLink(u)}">${ava(u, 56)}
    <span class="ps-b"><h2 class="h3">${esc(u.name)}${vmark(u)}</h2>
      <span class="meta kind-meta">${kindOf(u).icon}${kindOf(u).name}, @${esc(u.username)}</span>
      ${u.specialty || place(u) ? `<span class="meta">${[esc(u.specialty), place(u) ? `<span class="nb">${place(u)}</span>` : ''].filter(Boolean).join(' · ')}</span>` : ''}
      ${u.ordersOpen || facts ? `<span class="meta ps-f">${u.ordersOpen ? '<span class="pill accent">Принимает заказы</span>' : ''}${facts ? `<span>${facts}</span>` : ''}</span>` : ''}</span>
    ${works.length ? `<span class="pf-strip" aria-label="Работы: ${u.works || works.length}">${works.map((w) => `<img src="${esc(S.thumb(w.image, 160))}" alt="${esc(w.character || 'Работа')}" loading="lazy" decoding="async">`).join('')}${(u.works || 0) > works.length ? `<span class="pf-more num">+${u.works - works.length}</span>` : ''}</span>` : ''}</a>`;
};

async function pageSearch(params) {
  const q = params.get('q') || '';
  view().innerHTML = `<div class="narrow"><h1 class="sr-only">Поиск</h1><form id="sF" role="search" style="margin-bottom:12px"><input class="input" id="sq" type="search" enterkeyhint="search" value="${esc(q)}" placeholder="Материал, персонаж, мастер, город или страна" aria-label="Поиск"></form>
    <div class="chips" style="margin-bottom:22px">${['EVA', 'парик', 'вышивка', 'бархат', 'PLA', 'worbla', 'грим', 'линзы'].map((t) => `<a class="chip ${t.toLowerCase() === q.toLowerCase() ? 'on' : ''}" href="#/search?q=${encodeURIComponent(t)}">${t}</a>`).join('')}</div>
    <div id="sR"></div></div>`;
  $('#sF').onsubmit = (e) => { e.preventDefault(); const v = $('#sq').value.trim(); location.hash = '#/search' + (v ? '?q=' + encodeURIComponent(v) : ''); };
  if (!q) { if (!isMobile()) $('#sq').focus(); $('#sR').innerHTML = '<p class="muted">Введите слово или выберите подсказку.</p>'; return; }
  const { users, posts } = await api('/search?q=' + encodeURIComponent(q));
  $('#sR').innerHTML = (users.length ? `<div class="section"><h2 style="margin-bottom:6px">Люди</h2><div class="list">${users.slice(0, 8).map(personItem).join('')}</div></div>` : '') +
    (posts.length ? `<div class="section"><h2 style="margin-bottom:10px">Публикации · ${posts.length}</h2><div class="tiles">${posts.map(tile).join('')}</div></div>`
      : `<div class="empty"><h2>По запросу «${esc(q)}» ничего нет</h2><p>Попробуйте другое слово.</p></div>`);
  bindCards(view());
}

async function pagePeople(params) {
  const country = C.valid(params.get('country'));
  const city = params.get('city') || '';
  const onlyOrders = params.get('orders') === '1';
  const kind = KINDS[params.get('kind')] ? params.get('kind') : '';
  // у мастеров и фотографов: только с ценами / с портфолио и сортировка по цене
  const withPrice = params.get('price') === '1', withPf = params.get('pf') === '1', sort = params.get('sort') === 'price' ? 'price' : '';
  let users;
  try {
    ({ users } = await api('/users' + (kind ? '?kind=' + kind : '')));
  } catch (err) {
    view().innerHTML = `<div class="narrow"><div class="empty" role="alert"><h2>Каталог не загрузился</h2>
      <p>${esc(err.message)}</p><button class="btn" id="ppRetry">Повторить</button></div></div>`;
    $('#ppRetry').onclick = () => route();
    return;
  }
  const href = (o) => {
    const v = { kind, country, city, orders: onlyOrders, price: withPrice, pf: withPf, sort, ...o };
    const q = new URLSearchParams();
    if (v.kind) q.set('kind', v.kind);
    if (v.country) q.set('country', v.country);
    if (v.city) q.set('city', v.city);
    if (v.orders) q.set('orders', '1');
    if (v.price) q.set('price', '1');
    if (v.pf) q.set('pf', '1');
    if (v.sort) q.set('sort', v.sort);
    const s = q.toString();
    return '#/people' + (s ? '?' + s : '');
  };
  const inCountry = users.filter((u) => (!country || u.country === country) && (!onlyOrders || u.ordersOpen) && (!withPrice || u.priceFrom) && (!withPf || u.portfolio?.length));
  const kindTabs = textTabs('Роль', [[href({ kind: '', price: false, pf: false, sort: '' }), 'Все', !kind],
    ...Object.entries(KINDS).map(([k, v]) => [href({ kind: k, ...(SELLERS.includes(k) ? {} : { price: false, pf: false, sort: '', orders: false }) }), v.many, k === kind])]);
  const toggle = (on, o, text) => `<a class="chip ${on ? 'on' : ''}" href="${href(o)}"${on ? ' aria-current="true"' : ''}>${text}</a>`;
  // город — по всему каталогу (с выбранной страной — только её города), по числу участников
  const cityCount = {};
  for (const u of inCountry) if (u.city) cityCount[u.city] = (cityCount[u.city] || 0) + 1;
  const cities = Object.entries(cityCount).sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 14);
  view().innerHTML = `<div class="page-head"><div><h1>${kind ? KINDS[kind].many : 'Люди'}</h1><p class="muted">${kind ? KINDS[kind].sub : 'Косплееры, мастера, фотографы, организаторы и зрители'}</p></div>${state.me ? '<div class="head-acts"><button class="btn" id="ppSugg">Рекомендации</button></div>' : ''}</div>
    <div class="filters">${kindTabs}</div>
    <div class="fbar" role="group" aria-label="Поиск и фильтры">
      <label class="fsearch">${ic.search}<input class="input" id="pq" type="search" placeholder="Имя, ник или специальность" aria-label="Найти человека"></label>
      ${countrySelect(users.map((u) => u.country), country, (c) => href({ country: c, city: '' }))}
      ${cities.length > 1 ? navSelect('Город', [[href({ city: '' }), 'Все города', !city], ...cities.map((c) => [href({ city: c }), c, c === city])]) : ''}
      ${!kind || SELLERS.includes(kind) ? toggle(onlyOrders, { orders: !onlyOrders }, 'Принимают заказы') : ''}
      ${SELLERS.includes(kind) ? toggle(withPrice, { price: !withPrice }, 'С ценами') + toggle(withPf, { pf: !withPf }, 'С портфолио') + toggle(sort, { sort: sort ? '' : 'price', price: sort ? withPrice : true }, 'Сначала дешевле') : ''}
      ${kind === 'photographer' ? `<a class="chip" href="#/places">${ic.pin}Локации для съёмок</a>` : ''}</div>
    <div class="list people" id="pl"></div>`;
  const draw = () => {
    const t = $('#pq').value.trim().toLowerCase();
    const list = inCountry.filter((u) => (!city || u.city === city) && (!t || [u.name, u.username, u.specialty, u.city, C.name(u.country)].join(' ').toLowerCase().includes(t)));
    // цены в разных валютах не сравниваем: сначала тенге, внутри — по возрастанию
    if (sort) list.sort((a, b) => (a.priceFrom?.currency === b.priceFrom?.currency ? (a.priceFrom?.price || 1e12) - (b.priceFrom?.price || 1e12) : (a.priceFrom?.currency || 'ZZZ').localeCompare(b.priceFrom?.currency || 'ZZZ')));
    const filtered = kind || country || city || onlyOrders || withPrice || withPf;
    $('#pl').innerHTML = list.map(personItem).join('') || `<div class="empty"><p>${t
      ? `По запросу «${esc(t)}» никого не нашли. Проверьте написание или поищите по городу.`
      : `${kind ? KINDS[kind].many + ' с такими фильтрами' : 'Участники с такими фильтрами'} пока не зарегистрированы.`}</p>
      ${filtered ? '<a class="btn sm" href="#/people">Показать всех участников</a>' : ''}</div>`;
  };
  $('#pq').oninput = draw;
  if ($('#ppSugg')) $('#ppSugg').onclick = () => openFollowSuggest(false);
  draw();
}

/* ================= профиль ================= */
// Своя шапка профиля: загрузить, сменить или убрать
function bindCover(done) {
  const f = $('#cvF');
  // подпись-кнопка открывает выбор файла и с клавиатуры
  const pick = document.querySelector('label[for="cvF"]');
  if (pick) { pick.tabIndex = 0; pick.setAttribute('role', 'button'); pick.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f.click(); } }; }
  if (f) f.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const lbl = document.querySelector('label[for="cvF"]');
    lbl?.classList.add('busy');
    try {
      const image = await readImage(file, 1600);
      const { user } = await api('/me/cover', { body: { image } });
      state.me = user;
      toast('Шапка профиля обновлена');
      done();
    } catch (err) { toast(err.message); lbl?.classList.remove('busy'); }
  };
  const del = $('#cvDel');
  if (del) del.onclick = async () => {
    try {
      const { user } = await api('/me/cover', { method: 'DELETE' });
      state.me = user;
      toast('Шапка убрана');
      done();
    } catch (err) { toast(err.message); }
  };
}

// Строка прейскуранта мастера: что делает, срок и примечание, цена через отточие
function priceRow(x, canOrder) {
  const details = [x.days ? `${x.days} дн.` : '', x.note ? esc(x.note) : ''].filter(Boolean).join(', ');
  return `<li class="price-row">
    <span class="pr-t"><b>${esc(x.title)}</b>${details ? `<small>${details}</small>` : ''}</span>
    <span class="pr-lead" aria-hidden="true"></span>
    <span class="pr-p num">${priceText(x)}</span>
    ${canOrder ? `<button class="btn sm" data-order="${x.id}" aria-label="Заказать: ${esc(x.title)}">Заказать</button>` : ''}
  </li>`;
}

async function pageProfile(username) {
  let d;
  try { d = await api('/users/' + encodeURIComponent(username)); }
  catch (e) { if (!isGone(e)) throw e; view().innerHTML = '<div class="empty"><h2>Такого пользователя нет</h2><p>Возможно, он сменил ник или удалил профиль.</p><a class="btn" href="#/people">Все люди</a></div>'; return; }
  const { user: u, posts, stats } = d;
  const ach = d.achievements || [];
  const services = d.services || [], reviews = d.reviews || [], rating = d.rating || { count: 0 };
  let following = d.isFollowing;
  const mine = state.me?.id === u.id;
  const rel = d.relation || {};
  // Профиль открыт не всем: показываем только имя, фото и роль и честно объясняем почему
  if (d.locked && !mine) {
    view().innerHTML = `<div class="narrow"><header class="prof locked">${ava(u, 96)}<div class="nm"><h1>${esc(u.name)}${vmark(u)}</h1><p class="pr-id">@${esc(u.username)} ${kindPill(u)}</p></div></header>
      <div class="empty">${ic.lock}<h2>Профиль закрыт</h2><p>${d.locked === 'friends' ? 'Работы видят только взаимные подписчики. Подпишитесь — если человек подпишется в ответ, профиль откроется.' : 'Работы этого участника видны только зарегистрированным участникам Cosplaygram.'}</p>
        <div class="row" style="gap:8px;justify-content:center;flex-wrap:wrap">${state.me ? `<button class="btn ${following ? '' : 'primary'}" id="fol">${following ? 'Вы подписаны' : 'Подписаться'}</button><button class="btn ghost ic" id="uMore" aria-label="Ещё: без звука, блокировка, жалоба">${ic.more}</button>` : '<button class="btn primary" data-act="register">Зарегистрироваться</button><button class="btn" data-act="login">Войти</button>'}</div></div></div>`;
    $('#uMore')?.addEventListener('click', () => openUserActions(u, rel));
    $('#fol')?.addEventListener('click', async () => {
      try { const r = await api(`/users/${encodeURIComponent(u.username)}/follow`, { method: 'POST' }); following = r.following; $('#fol').textContent = following ? 'Вы подписаны' : 'Подписаться'; $('#fol').classList.toggle('primary', !following); }
      catch (e) { toast(e.message); }
    });
    return;
  }
  await ensureTheme(u.theme);
  const t = themeOf(u);
  const procN = posts.filter((p) => p.kind === 'process' || p.video).length;
  const stat = (n, one, few, many) => `<b class="num">${n}</b> ${plural(n, one, few, many)}`;
  const coverActs = mine ? `<label class="btn sm cv-btn" for="cvF">${ic.image}${u.cover ? 'Сменить шапку' : 'Поставить шапку'}</label><input type="file" id="cvF" accept="image/*" hidden>${u.cover ? `<button type="button" class="btn sm cv-btn" id="cvDel" aria-label="Убрать шапку">${ic.trash}</button>` : ''}` : '';
  // Шапка есть только у тех, кто загрузил свою картинку: одинаковых декоративных обложек нет.
  // Строчка под именем — цветом нити (темы) самого участника
  view().innerHTML = `
    ${u.cover ? `<div class="cover"><img class="cv-img" src="${esc(u.cover)}" alt="Шапка профиля ${esc(u.name)}">${mine ? `<div class="cv-acts">${coverActs}</div>` : ''}</div>` : ''}
    <header class="prof ${u.cover ? 'has-cover' : ''}" style="--thread:${esc(t.accent)}">${ava(u, 112)}
      <div class="nm"><h1>${esc(u.name)}${vmark(u)}</h1>
        <p class="pr-id">@${esc(u.username)} ${kindPill(u)} ${rolePill(u)} ${u.ordersOpen ? '<span class="pill accent">Принимает заказы</span>' : ''}</p>
        ${rating.count ? `<p class="small">${stars(rating.avg)} <b>${String(rating.avg).replace('.', ',')}</b> <span class="muted">· ${rating.count} ${plural(rating.count, 'отзыв', 'отзыва', 'отзывов')}</span></p>` : ''}</div>
      <div class="prof-acts">${mine
        ? `<a class="btn" href="#/settings">${ic.edit}Настроить профиль</a>${u.cover ? '' : coverActs.replace('btn sm cv-btn', 'btn')}<button class="btn ic" id="shP" aria-label="Поделиться профилем">${ic.share}</button>`
        : `<button class="btn ${following ? '' : 'primary'}" id="fol">${following ? 'Вы подписаны' : 'Подписаться'}</button><a class="btn" href="#/messages/${encodeURIComponent(u.username)}">${ic.mail}Написать</a><button class="btn ic" id="shP" aria-label="Поделиться профилем">${ic.share}</button><button class="btn ghost ic" id="uMore" aria-label="Ещё: без звука, блокировка, жалоба">${ic.more}</button>`}</div>
    </header>
    <div class="prof-info">
      ${u.specialty || place(u) ? `<p class="pr-what">${[esc(u.specialty), place(u)].filter(Boolean).join(' · ')}</p>` : ''}
      ${u.bio ? `<div><p ${ugcAttr} style="max-width:62ch">${esc(u.bio)}</p>${mtLink(u.bio)}</div>` : ''}
      ${Object.keys(SOCIAL).some((k) => u.socials?.[k]) ? `<div class="socials">${Object.entries(SOCIAL).filter(([k]) => u.socials?.[k]).map(([k, [n, base]]) => `<a class="btn sm" href="${esc(base + u.socials[k])}" target="_blank" rel="noopener">${ic.link}${n}</a>`).join('')}</div>` : ''}
      <ul class="stats"><li>${stat(stats.posts, 'работа', 'работы', 'работ')}</li><li id="folN">${stat(stats.followers, 'подписчик', 'подписчика', 'подписчиков')}</li><li>${stat(stats.following, 'подписка', 'подписки', 'подписок')}</li><li>${stat(stats.likes, 'отметка', 'отметки', 'отметок')}</li></ul>
    </div>
    ${rel.blocked ? '<p class="notice">Вы заблокировали этого человека: он не может писать вам, комментировать и подписываться. <button type="button" class="link-btn" id="unbHere">Разблокировать</button></p>' : rel.muted ? '<p class="notice">Без звука: уведомления от этого человека не приходят.</p>' : ''}
    ${u.ordersOpen || (isSeller(u) && services.length) || reviews.length ? `<section class="ach"><div class="ach-h"><h2>${ic.bag}Услуги и цены</h2>${mine ? '<a class="btn sm" href="#/settings">Изменить</a>' : u.ordersOpen ? '<button class="btn sm primary" data-order="">Заказать</button>' : ''}</div>
      ${!u.ordersOpen ? '<p class="muted small" style="margin-bottom:8px">Сейчас не принимает заказы.</p>' : ''}
      ${services.length ? `<ul class="price-list">${services.map((x) => priceRow(x, !mine && u.ordersOpen)).join('')}</ul>` : u.ordersOpen ? '<p class="muted small">Цены по договорённости — опишите задачу в заявке.</p>' : ''}
      ${reviews.length ? `<h3 style="margin:16px 0 8px">Отзывы · ${reviews.length}</h3><div class="ach-list">${reviews.map((v) => `<div class="review">${who(v.author, ago(v.createdAt), 30)}${stars(v.rating)}${v.title ? `<span class="muted small">Заказ: ${esc(v.title)}</span>` : ''}${v.text ? `<p>${esc(v.text)}</p>` : ''}</div>`).join('')}</div>` : ''}</section>` : ''}
    ${ach.length || (mine && u.kind !== 'fan') ? `<section class="ach"><div class="ach-h"><h2>${ic.trophy}Достижения${ach.length ? ' · ' + ach.length : ''}</h2>${mine ? `<button class="btn sm" id="addAch">${ic.plus}Добавить</button>` : ''}</div>
      ${ach.length ? `<div class="ach-list">${ach.map((a) => `<div class="ach-item"><span class="ai">${(ACH[a.kind] || ACH.other)[0]}</span><span class="at"><b>${esc(a.title || (ACH[a.kind] || ACH.other)[1])}</b><span>${esc(a.event)}${a.year ? ' · ' + esc(a.year) : ''}</span>${a.verified ? `<span class="ok-v">${ic.check}Подтверждено итогами на Cosplaygram</span>` : ''}</span>${mine && !a.verified ? `<button class="iconbtn" data-dach="${a.id}" aria-label="Удалить достижение">${ic.trash}</button>` : ''}</div>`).join('')}</div>`
        : '<p class="muted small">Призовые места, судейство и выступления на фестивалях. Пока ничего не добавлено.</p>'}</section>` : ''}
    <div class="tabs-line" role="group" aria-label="Что показать"><button class="on" data-f="all" aria-pressed="true">Работы · ${posts.length}</button><button data-f="process" aria-pressed="false">Процесс · ${procN}</button>${mine ? '<button data-f="saved" aria-pressed="false">Сохранённое</button>' : ''}</div>
    <div class="works" id="pG"></div>`;
  if (mine) bindCover(() => { if (curKey() === 'u') route(); });
  // Портфолио: первая работа крупнее, когда работ достаточно, чтобы сетка не развалилась. Сохранённое — чужие работы, поэтому с авторами
  const emptyText = (f) => (f === 'saved' ? ['Пока ничего не сохранено', 'Нажмите на закладку в публикации, и она появится здесь', '']
    : f === 'process' ? (mine ? ['Покажите, как вы делаете костюмы', 'Фото по шагам или короткое видео о работе', `<button class="btn" data-act="create-process">${ic.layers}Фото по шагам</button><button class="btn" data-act="create-video">${ic.video}Видео</button>`] : ['Публикаций о процессе пока нет', '', ''])
      : mine ? ['Здесь будет ваше портфолио', 'Добавьте фото костюма, и оно появится в ленте', `<button class="btn primary" data-act="create">${ic.plus}Опубликовать работу</button>`] : ['Публикаций пока нет', following ? '' : 'Подпишитесь, чтобы увидеть первую работу в своей ленте', '']);
  const fill = async (f) => {
    let list = posts;
    if (f === 'process') list = posts.filter((p) => p.kind === 'process' || p.video);
    if (f === 'saved') list = (await api('/saved')).posts;
    const g = $('#pG');
    g.className = f === 'saved' ? 'grid' : `works ${f === 'all' && list.length >= 5 ? 'lead' : list.length <= 3 ? 'few' : ''}`;
    g.innerHTML = list.map(f === 'saved' ? card : workTile).join('');
    $('#pE')?.remove();
    if (!list.length) { const [h, d, acts] = emptyText(f); g.insertAdjacentHTML('afterend', `<div class="empty" id="pE"><h2>${h}</h2>${d ? `<p>${d}</p>` : ''}${acts ? `<div class="row-acts">${acts}</div>` : ''}</div>`); }
    bindCards(g);
  };
  fill('all');
  $$('.tabs-line button').forEach((b) => (b.onclick = () => { $$('.tabs-line button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); moveMark($('.tabs-line'), 'profile'); fill(b.dataset.f); }));
  delete marks.profile;
  moveMark($('.tabs-line'), 'profile');
  bindReports(view());
  $('#uMore')?.addEventListener('click', () => requireAuth(() => openUserActions(u, rel)));
  $('#unbHere')?.addEventListener('click', () => unblock(u, () => route()));
  $('#shP').onclick = () => share(`#/u/${u.username}`, u.name);
  $('#addAch')?.addEventListener('click', openAchievement);
  $$('[data-order]').forEach((b) => (b.onclick = () => requireAuth(() => openOrder(u, services, b.dataset.order))));
  $$('[data-dach]').forEach((b) => (b.onclick = confirmTwice(async () => { await api('/me/achievements/' + b.dataset.dach, { method: 'DELETE' }); route(); }, 'Нажмите ещё раз, чтобы удалить')));
  $('#fol')?.addEventListener('click', () => requireAuth(async () => {
    try {
      const r = await api(`/users/${encodeURIComponent(u.username)}/follow`, { method: 'POST' });
      following = r.following;
      const b = $('#fol');
      b.textContent = following ? 'Вы подписаны' : 'Подписаться';
      b.classList.toggle('primary', !following);
      $('#folN').innerHTML = `<b class="num">${r.followers}</b> ${plural(r.followers, 'подписчик', 'подписчика', 'подписчиков')}`;
    } catch (e) { toast(e.message); }
  }));
}

async function pageSaved() {
  const { posts } = await api('/saved');
  view().innerHTML = `<div class="page-head"><div><h1>Сохранённое</h1><p class="muted">Работы и туториалы, к которым хотите вернуться. Видно только вам.</p></div></div>
    ${posts.length ? `<div class="tiles">${posts.map(tile).join('')}</div>` : '<div class="empty"><h2>Пока ничего не сохранено</h2><p>Нажмите на закладку в публикации, чтобы сохранить её.</p></div>'}`;
  bindCards(view());
}

/* ================= личные сообщения ================= */
// Сообщения — один раздел для всего общения, как в Instagram: общие чаты (мир, своя страна, срочная помощь)
// и личные переписки в одном списке. Две папки — «Чаты» и «Запросы»: в запросы попадают сообщения
// от тех, кого вы ещё не приняли. Написать можно любому пользователю — кнопка «Написать».
async function pageMessages(username, params = new URLSearchParams(), room = '') {
  let folder = params.get('f') === 'requests' && !room ? 'requests' : 'chats';
  view().innerHTML = `<h1 class="sr-only">${room ? 'Чат: ' + esc(roomName(room)) : 'Сообщения'}</h1><div class="msgr ${username || room ? 'in-thread' : ''}"><div class="convs" id="convs"><div class="skel" style="height:60px;margin:12px"></div></div>
    <section class="thread" id="thr">${username || room ? '' : `<div class="empty" style="margin:auto"><h2>Выберите переписку</h2><p>Откройте общий чат или личный диалог слева. Написать можно любому участнику — кнопка «Написать» над списком.</p></div>`}</section></div>`;
  let friendsHtml = '';
  const loadFriends = async () => {
    try {
      const { friends } = await api('/friends');
      friendsHtml = `<div class="friends"><div class="fr-head"><b>Друзья</b><span class="muted">взаимные подписки</span></div>
        ${friends.length ? `<div class="fr-row">${friends.map((f) => `<a class="fr ${f.username === username ? 'on' : ''}" href="#/messages/${encodeURIComponent(f.username)}" title="Написать ${esc(f.name)}">${ava(f, 52)}<span>${esc(f.name.split(' ')[0])}</span></a>`).join('')}</div>`
          : '<p class="muted fr-empty">Подпишитесь на других пользователей. Когда они подпишутся в ответ, они появятся здесь и им можно будет сразу написать.</p>'}</div>`;
    } catch {}
  };
  // запросы не ждут друг друга; данные собеседника берём сразу, пока грузится список
  const infoP = username && !room ? api(`/dm/${encodeURIComponent(username)}?after=${Date.now()}`) : null;
  infoP?.catch(() => {});
  let convs = [], shown = '';
  const convHtml = (c) => `<a class="conv ${c.user.username === username ? 'on' : ''}" href="#/messages/${encodeURIComponent(c.user.username)}${c.request ? '?f=requests' : ''}">${ava(c.user, 44)}
    <span class="t"><b>${esc(c.user.name)}${c.muted ? ` <span class="muted" aria-label="без звука">${ic.bell}</span>` : ''}<span>${ago(c.createdAt)}</span></b><p>${c.mine ? 'Вы: ' : ''}<span class="notranslate" translate="no">${esc(c.last)}</span></p></span>${(c.unread || c.unreadRequest) && c.user.username !== username ? `<span class="dotn">${c.unread || c.unreadRequest}</span>` : ''}</a>`;
  const drawConvs = () => {
    const box = $('#convs');
    if (!box) return;
    const chats = convs.filter((c) => !c.request), reqs = convs.filter((c) => c.request);
    const nReq = reqs.filter((c) => c.unreadRequest).length;
    const head = `<div class="cv-top"><b>Сообщения</b><button type="button" class="btn sm primary" data-new-dm>${ic.edit}Написать</button></div>`;
    const tabs = head + `<div class="dm-tabs" role="tablist" aria-label="Папки сообщений">
      <button type="button" role="tab" data-folder="chats" aria-selected="${folder === 'chats'}">Чаты</button>
      <button type="button" role="tab" data-folder="requests" aria-selected="${folder === 'requests'}">Запросы${reqs.length ? ` <span class="${nReq ? 'rq-n new' : 'rq-n'}">${reqs.length}</span>` : ''}</button></div>`;
    const body = folder === 'requests'
      ? `<p class="rq-note">Сообщения от тех, кого вы ещё не приняли. Пока вы не примете запрос, человек не узнает, что вы прочитали сообщение, и не сможет написать ещё.</p>
        ${reqs.map(convHtml).join('') || '<div class="empty"><h2>Запросов нет</h2><p>Если вам напишет человек, с которым вы не подписаны друг на друга, сообщение появится здесь.</p></div>'}
        <a class="rq-set" href="#/safety">Кто может вам писать</a>`
      : friendsHtml + roomsHtml(room) + `<h2 class="cv-h">Личные</h2>` + (chats.map(convHtml).join('')
        || `<div class="empty cv-empty"><p>Личных переписок пока нет. Написать можно любому участнику — кнопка «Написать» над списком.</p></div>`);
    const keep = box.querySelector('.conv-scroll')?.scrollTop || 0;
    box.innerHTML = tabs + `<div class="conv-scroll">${body}</div>`;
    box.querySelector('.conv-scroll').scrollTop = keep;
  };
  const loadConvs = async () => {
    if (shown && document.hidden) return;
    try {
      ({ conversations: convs } = await api('/dm'));
      // список перерисовываем, только если в нём что-то изменилось (время «5 мин назад» обновляем раз в минуту)
      const now = JSON.stringify(convs) + Math.floor(Date.now() / 60000);
      if (now !== shown) { shown = now; drawConvs(); }
    } catch (e) {
      if (shown || !$('#convs')) return;
      $('#convs').innerHTML = `<div class="cv-top"><b>Сообщения</b></div><div class="conv-scroll">${errorBox(e, 'cvRetry')}</div>`;
      $('#cvRetry').onclick = () => route();
    }
  };
  $('.msgr').addEventListener('click', (e) => { if (e.target.closest('[data-new-dm]')) openNewMessage(); });
  $('#convs').addEventListener('change', (e) => { if (e.target.id === 'roomPick' && e.target.value) location.hash = '#/chat?r=' + e.target.value; });
  $('#convs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-folder]');
    if (!t || t.dataset.folder === folder) return;
    folder = t.dataset.folder;
    history.replaceState(history.state, '', '#/messages' + (folder === 'requests' ? '?f=requests' : ''));
    if (username) location.hash = '#/messages' + (folder === 'requests' ? '?f=requests' : '');
    else drawConvs();
  });
  $('#convs').addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-folder]');
    if (!t || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const other = $('#convs').querySelector(`[data-folder="${t.dataset.folder === 'chats' ? 'requests' : 'chats'}"]`);
    other.focus(); other.click();
  });
  await Promise.all([loadFriends(), loadConvs()]).then(() => { if (shown) drawConvs(); });
  state.timers.convs = setInterval(loadConvs, 12000);
  $('#convs .conv.on')?.scrollIntoView({ block: 'nearest' });
  if (room) return openRoom(room);
  if (!username) return;
  let other, info;
  try { info = await infoP; other = info.user; }
  catch (e) {
    if (!isGone(e)) { $('#thr').innerHTML = `<div style="margin:auto">${errorBox(e, 'thRetry')}</div>`; $('#thRetry').onclick = () => route(); return; }
    $('#thr').innerHTML = '<div class="empty" style="margin:auto"><h2>Такого пользователя нет</h2><p>Возможно, он сменил ник или удалил профиль.</p></div>'; return; }
  if (other.id === state.me.id) { $('#thr').innerHTML = '<div class="empty" style="margin:auto"><h2>Это вы</h2><p>Себе написать нельзя.</p></div>'; return; }
  if (info.request && folder !== 'requests') { folder = 'requests'; drawConvs(); }
  const rel = info.relation || {};
  // Почему нельзя написать — показываем вместо поля ввода, а не после неудачной отправки
  const blockedNote = rel.blocked ? `<div class="notice">Вы заблокировали этого человека. <button type="button" class="link-btn" id="unbHere">Разблокировать</button></div>` : '';
  const whyNote = !rel.blocked && !info.canWrite && !info.request ? `<div class="notice">${esc(info.why)}</div>` : '';
  // Входящий запрос: вместо поля ввода — решение, как в Instagram
  const reqPanel = info.request && !rel.blocked ? `<div class="rq-panel" role="region" aria-label="Запрос на переписку">
      <p><b>${esc(other.name)}</b> хочет написать вам. Вы не подписаны друг на друга.</p>
      <p class="muted small">Если примете, @${esc(other.username)} сможет писать дальше и увидит, что вы прочитали сообщение. Если удалите — переписка пропадёт у вас, он об этом не узнает.</p>
      <div class="rq-acts"><button type="button" class="btn ghost" data-rq-act="block">Заблокировать</button><button type="button" class="btn" data-rq-act="clear">Удалить</button><button type="button" class="btn primary" data-rq-act="accept">Принять</button></div></div>` : '';
  const outNote = info.outgoingRequest && !rel.blocked ? `<p class="rq-out small muted">Вы не подписаны друг на друга: сообщение придёт как запрос. До его принятия можно отправить одно текстовое сообщение.</p>` : '';
  $('#thr').innerHTML = `<div class="th-head"><a class="iconbtn mob-only" href="#/messages${info.request ? '?f=requests' : ''}" aria-label="Все диалоги">${ic.back}</a><div style="min-width:0;flex:1">${who(other, other.specialty || other.city)}</div>${rel.muted ? `<span class="muted" title="Без звука" aria-label="Без звука">${ic.bell}</span>` : ''}<button type="button" class="iconbtn th-more" id="uMore" title="Настройки переписки" aria-label="Настройки переписки: тема, без звука, удалить, заблокировать, пожаловаться">${ic.more}</button></div>
    <div class="msgs" id="ml" aria-live="polite"></div>
    ${restrictionNotice()}${blockedNote}${whyNote}${reqPanel}${outNote}
    ${composerHtml({ placeholder: info.outgoingRequest ? 'Напишите первое сообщение' : 'Напишите сообщение…', max: 2000, hidden: !!(blockedNote || whyNote || reqPanel),
      noVoice: info.outgoingRequest ? 'Голосовые можно отправлять, когда собеседник примет ваш запрос. Сейчас напишите текстом.' : '' })}`;
  const clearChat = async () => {
    try {
      await api(`/dm/${encodeURIComponent(other.username)}/clear`, { method: 'POST' });
      closeOverlay({ silent: true });
      toast(info.request ? 'Запрос удалён' : 'Переписка удалена у вас');
      refreshBadges();
      location.hash = '#/messages' + (info.request ? '?f=requests' : '');
    } catch (err) { toast(err.message); }
  };
  const askClear = () => {
    const o = openOverlay(sheet(info.request ? 'Удалить запрос?' : 'Удалить переписку у себя?', `<ul class="what-list">
        <li>Сообщения пропадут только у вас. У @${esc(other.username)} всё останется, он об этом не узнает.</li>
        ${info.request ? '<li>Новых сообщений от него не будет, пока вы сами ему не напишете.</li>' : '<li>Если он напишет снова, переписка вернётся, но старые сообщения не появятся.</li>'}</ul>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn danger-solid" id="clOk">Удалить</button><button class="btn ghost" data-close>Отмена</button></div>`));
    $('#clOk', o).onclick = clearChat;
  };
  $('#uMore').onclick = () => openUserActions(other, rel, () => route(), { clear: askClear, request: info.request, profile: true,
    theme: info.request ? null : () => chatThemePicker($('#thr'), 'dm:' + other.username, true) });
  $('#unbHere')?.addEventListener('click', () => unblock(other, () => route()));
  $$('[data-rq-act]').forEach((b) => (b.onclick = async () => {
    const act = b.dataset.rqAct;
    if (act === 'block') return confirmBlock(other, () => { location.hash = '#/messages?f=requests'; });
    if (act === 'clear') return askClear();
    try {
      await api(`/dm/${encodeURIComponent(other.username)}/accept`, { method: 'POST' });
      toast('Запрос принят — переписка в «Чатах»');
      refreshBadges();
      history.replaceState(history.state, '', `#/messages/${encodeURIComponent(other.username)}`);
      route();
    } catch (err) { toast(err.message); }
  }));
  await threadLoop({
    kind: 'dm',
    load: (after) => api(`/dm/${encodeURIComponent(username)}?after=${after}`),
    send: async (body) => {
      const r = await api(`/dm/${encodeURIComponent(username)}`, { body });
      // запрос отправлен: до принятия больше писать нельзя — показываем это сразу
      if (r.request) setTimeout(() => route(), 400);
      return r;
    },
    mineOf: (m) => m.mine,
    // при открытии счётчики меняются, только если в переписке было непрочитанное
    after: (first) => { if (first && !convs.find((c) => c.user.username === username)?.unread) return; refreshBadges(); loadConvs(); },
    thr: $('#thr'),
    draft: 'dm:' + username,
  });
  if (!isMobile() && !$('#mf').hidden) $('#mt').focus({ preventScroll: true });
}

// Темы чата: общая на диалог (видят оба) и личная (видите только вы, она главнее общей)
const CHAT_THEMES = {
  classic: { name: 'Обычная', bg: '', mine: '', other: '' },
  kitsune: { name: 'Кицунэ', bg: 'radial-gradient(circle at 80% 0%, #3a0f1a, #0b0a0f 60%)', mine: '#ff2e4d', mineT: '#fff', other: '#211a22', otherT: '#f3efe8', dark: 1 },
  sakura: { name: 'Сакура', bg: 'linear-gradient(160deg, #fff0f4, #ffd9e4)', mine: '#e8507a', mineT: '#fff', other: '#ffffff', otherT: '#4a2230' },
  night: { name: 'Ночь', bg: 'linear-gradient(180deg, #0d1330, #1d1446)', mine: '#6c63ff', mineT: '#fff', other: '#262a52', otherT: '#e8e8ff', dark: 1 },
  neon: { name: 'Неон', bg: 'radial-gradient(circle at 20% 10%, #2b0b3d, #07060c 65%)', mine: 'linear-gradient(135deg, #ff2fd0, #7b2dff)', mineT: '#fff', other: '#1a1526', otherT: '#c9f7ff', dark: 1 },
  ocean: { name: 'Океан', bg: 'linear-gradient(180deg, #d7f3ff, #a9dcf5)', mine: '#0a84c6', mineT: '#fff', other: '#ffffff', otherT: '#0c3550' },
  forest: { name: 'Лес', bg: 'linear-gradient(180deg, #e3f1df, #c4dfbb)', mine: '#2f7d4a', mineT: '#fff', other: '#ffffff', otherT: '#1f3a26' },
  sunset: { name: 'Закат', bg: 'linear-gradient(170deg, #ffcf8a, #ff8a7a 55%, #b04a8c)', mine: '#7a1f5c', mineT: '#fff', other: 'rgba(255,255,255,.85)', otherT: '#4a1838' },
  lavender: { name: 'Лаванда', bg: 'linear-gradient(180deg, #f1ebff, #dcd0ff)', mine: '#7b5cd6', mineT: '#fff', other: '#ffffff', otherT: '#33265c' },
  mono: { name: 'Манга', bg: 'repeating-radial-gradient(circle at 0 0, #fff 0 6px, #f1f1f1 6px 7px)', mine: '#111', mineT: '#fff', other: '#fff', otherT: '#111', border: '#111' },
  gold: { name: 'Золото', bg: 'radial-gradient(circle at 50% 0%, #2c2312, #0d0b07 70%)', mine: 'linear-gradient(135deg, #f6d27a, #b8862e)', mineT: '#1d1505', other: '#231d12', otherT: '#f3e6c4', dark: 1 },
  ice: { name: 'Лёд', bg: 'linear-gradient(180deg, #f4fbff, #dceefa)', mine: 'linear-gradient(135deg, #64c8ff, #3a7bd5)', mineT: '#fff', other: '#ffffff', otherT: '#1b3550' },
};
function applyChatTheme(el, t) {
  if (!el) return;
  const id = (t && (t.mine || t.shared)) || '';
  el.dataset.themeState = JSON.stringify(t || {});
  const th = CHAT_THEMES[id];
  if (!th || !th.bg) { delete el.dataset.ct; ['--ct-bg', '--ct-mine', '--ct-mine-t', '--ct-other', '--ct-other-t', '--ct-border'].forEach((v) => el.style.removeProperty(v)); return; }
  el.dataset.ct = th.dark ? 'dark' : 'light';
  el.style.setProperty('--ct-bg', th.bg);
  el.style.setProperty('--ct-mine', th.mine);
  el.style.setProperty('--ct-mine-t', th.mineT);
  el.style.setProperty('--ct-other', th.other);
  el.style.setProperty('--ct-other-t', th.otherT);
  el.style.setProperty('--ct-border', th.border || 'transparent');
}
function chatThemePicker(thr, conv, canShare) {
  if (!state.me) return toast('Войдите, чтобы менять тему');
  let t = {};
  try { t = JSON.parse(thr.dataset.themeState || '{}'); } catch {}
  let scope = canShare ? (t.mine ? 'me' : 'all') : 'me';
  const sw = (id, th) => `<button type="button" class="ct-sw" data-ct-pick="${id}" aria-label="${th.name}"><span class="ct-prev" style="background:${th.bg || 'var(--surface)'}"><i style="background:${th.other || 'var(--surface-2)'};${th.border ? 'border:1px solid ' + th.border : ''}"></i><i style="background:${th.mine || 'var(--accent)'}"></i></span>${th.name}</button>`;
  const o = openOverlay(sheet('Тема чата', `
    ${canShare ? `<div class="seg ct-scope" role="radiogroup" aria-label="Для кого тема">
      <button type="button" role="radio" data-scope="all">Для нас обоих</button><button type="button" role="radio" data-scope="me">Только для меня</button></div>
      <p class="muted ct-hint"></p>` : '<p class="muted">Эту тему видите только вы. Остальные видят чат как обычно.</p>'}
    <div class="ct-grid">${Object.entries(CHAT_THEMES).map(([id, th]) => sw(id, th)).join('')}</div>`, 'ct-sheet'));
  const mark = () => {
    const cur = scope === 'all' ? t.shared || 'classic' : t.mine || '';
    o.querySelectorAll('[data-ct-pick]').forEach((b) => b.classList.toggle('on', b.dataset.ctPick === cur));
    o.querySelectorAll('[data-scope]').forEach((b) => { const on = b.dataset.scope === scope; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    const h = o.querySelector('.ct-hint');
    if (h) h.textContent = scope === 'all' ? 'Тема поменяется и у собеседника.' : t.mine ? 'Ваша тема главнее общей. Нажмите «Обычная», чтобы снова видеть общую.' : 'Эту тему увидите только вы, она будет главнее общей.';
  };
  mark();
  o.querySelector('.sh-body').onclick = async (e) => {
    const sc = e.target.closest('[data-scope]');
    if (sc) { scope = sc.dataset.scope; mark(); return; }
    const b = e.target.closest('[data-ct-pick]');
    if (!b) return;
    const id = b.dataset.ctPick === 'classic' ? '' : b.dataset.ctPick;
    try {
      const r = await api('/chat-theme', { body: { conv, theme: id, scope } });
      t = r.theme;
      applyChatTheme(thr, t);
      mark();
      toast(scope === 'all' ? 'Тема чата обновлена для вас обоих' : 'Тема чата обновлена');
    } catch (err) { toast(err.message); }
  };
}

// Реакции на сообщения, как в Instagram: двойное нажатие — ❤️, долгое нажатие или кнопка — выбор эмодзи
const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '👏'];
const REACT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8"/><circle cx="9" cy="10" r=".6" fill="currentColor"/><circle cx="15" cy="10" r=".6" fill="currentColor"/></svg>';
function reactsHtml(list) {
  return (list || []).map((x) => `<button type="button" class="rc ${x.mine ? 'mine' : ''}" data-rc="${esc(x.e)}" aria-label="${esc(x.e)} ${x.n}${x.mine ? ', ваша реакция' : ''}">${esc(x.e)}${x.n > 1 ? `<span>${x.n}</span>` : ''}</button>`).join('');
}
function drawReacts(ml, map) {
  for (const el of ml.querySelectorAll('.msg[data-mid]')) {
    const box = el.querySelector('.reacts');
    const html = reactsHtml(map[el.dataset.mid]);
    if (box && box.innerHTML !== html) box.innerHTML = html;
  }
}
async function sendReact(msgEl, emoji) {
  if (!state.me) return toast('Войдите, чтобы ставить реакции');
  const box = msgEl.querySelector('.reacts');
  const mine = box.querySelector('.rc.mine');
  const value = mine && mine.dataset.rc === emoji ? '' : emoji;
  try {
    const r = await api(`/messages/${encodeURIComponent(msgEl.dataset.mid)}/react`, { body: { emoji: value } });
    box.innerHTML = reactsHtml(r.reactions);
    if (value) { [...box.querySelectorAll('.rc')].find((b) => b.dataset.rc === value)?.classList.add('pop'); rememberEmoji(value); }
  } catch (err) { toast(err.message); }
}
// Полный выбор эмодзи (кнопка «+» в реакциях)
const EMOJI_CATS = [
  ['😀', 'Смайлы', '😀😃😄😁😆😅🤣😂🙂🙃🫠😉😊😇🥰😍🤩😘😗😚😙🥲😋😛😜🤪😝🤑🤗🤭🫢🫣🤫🤔🫡🤐🤨😐😑😶🫥😏😒🙄😬😮‍💨🤥😌😔😪🤤😴😷🤒🤕🤢🤮🤧🥵🥶🥴😵😵‍💫🤯🤠🥳🥸😎🤓🧐😕🫤😟🙁☹️😮😯😲😳🥺🥹😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀☠️💩🤡👹👺👻👽👾🤖😺😸😹😻😼😽🙀😿😾🙈🙉🙊'],
  ['👍', 'Жесты', '👋🤚🖐️✋🖖🫱🫲🫳🫴👌🤌🤏✌️🤞🫰🤟🤘🤙👈👉👆🖕👇☝️🫵👍👎✊👊🤛🤜👏🙌🫶👐🤲🤝🙏✍️💅🤳💪🦾🦵🦶👂👃🧠🫀👀👁️👅👄🫦'],
  ['❤️', 'Сердца', '❤️🧡💛💚💙💜🖤🤍🤎🩷🩵🩶❤️‍🔥❤️‍🩹💔❣️💕💞💓💗💖💘💝💟♥️💋💯💢💥💫💦💨🕳️💬💭💤✨⭐🌟🔥🎉🎊'],
  ['🎭', 'Косплей', '🎭🎨🧵🪡🧶👘👗👑💍👠👢🎀🪭🪮💄💇🦋🪽🗡️⚔️🛡️🏹🪄🔮📸🎥🎬🎤🎧🎮🕹️🎲🃏🀄🎴🏮⛩️🗾🍙🍡🍜🍣🍥🥟🍵🧋🎎🎏🎐'],
  ['🦊', 'Животные', '🦊🐱🐶🐰🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🐤🦆🦅🦉🦇🐺🐗🐴🦄🐝🪲🐛🦋🐌🐞🐢🐍🦎🐙🦑🦀🐠🐟🐬🐳🦈🐉🐲🦖🌸🌺🌻🌹🌷🌼💐🍀🌿🌵🌙☀️🌈⚡❄️☃️🌊'],
  ['🍕', 'Еда', '🍎🍊🍋🍌🍉🍇🍓🫐🍒🍑🥭🍍🥥🥝🍅🥑🍆🥕🌽🌶️🥐🍞🧀🥚🍳🥓🍗🍖🌭🍔🍟🍕🥪🌮🌯🥗🍝🍲🍛🍱🍤🍰🎂🧁🍩🍪🍫🍬🍭🍿☕🍺🥂🍷🧃🥤'],
  ['⚽', 'Разное', '⚽🏀🏐🎾🏓🥊🏆🥇🥈🥉🎯🎳🚗🚀✈️🛸🏠🏰🗼🎡🎢💻📱⌚📷💡📚✏️📌📎✂️🔒🔑🎁🎈🪅💰💎⏰⌛🔔📣✅❌⭕❓❗‼️⁉️💤🆗🆒🆕🔝🇰🇿🇷🇺🇺🇿🇰🇬🇯🇵🇰🇷🇨🇳🇺🇸🏳️‍🌈'],
];
const splitEmoji = (str) => [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(str)].map((x) => x.segment);
function recentEmoji() { try { return JSON.parse(localStorage.getItem('cg-emoji') || '[]').slice(0, 8); } catch { return []; } }
function rememberEmoji(e) {
  if (REACTIONS.includes(e)) return;
  try { localStorage.setItem('cg-emoji', JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, 8))); } catch {}
}
function openEmojiSheet(onPick, cur) {
  const rec = recentEmoji();
  const cats = rec.length ? [['🕘', 'Недавние', rec.join('')], ...EMOJI_CATS] : EMOJI_CATS;
  const o = openOverlay(sheet('Выберите реакцию', `
    <div class="em-tabs" role="tablist">${cats.map(([icon, name], i) => `<button type="button" role="tab" data-emtab="${i}" aria-label="${name}" title="${name}">${icon}</button>`).join('')}</div>
    <div class="em-body">${cats.map(([, name, list], i) => `<section data-emsec="${i}"><h3>${name}</h3><div class="em-grid">${splitEmoji(list).map((e) => `<button type="button" class="${e === cur ? 'on' : ''}" data-em="${esc(e)}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}</div></section>`).join('')}</div>`, 'em-sheet'));
  const body = o.querySelector('.em-body');
  const tabs = [...o.querySelectorAll('[data-emtab]')];
  const markTab = () => {
    const top = body.scrollTop + 10;
    let on = 0;
    o.querySelectorAll('[data-emsec]').forEach((sec, i) => { if (sec.offsetTop - body.offsetTop <= top) on = i; });
    tabs.forEach((t, i) => t.classList.toggle('on', i === on));
  };
  body.addEventListener('scroll', markTab, { passive: true });
  markTab();
  o.querySelector('.sh-body').onclick = (e) => {
    const t = e.target.closest('[data-emtab]');
    if (t) { const sec = o.querySelector(`[data-emsec="${t.dataset.emtab}"]`); body.scrollTo({ top: sec.offsetTop - body.offsetTop, behavior: 'smooth' }); return; }
    const b = e.target.closest('[data-em]');
    if (b) { closeOverlay(); onPick(b.dataset.em); }
  };
}
function closeReactPick() { $('.react-pick')?.remove(); }
function openReactPick(msgEl, byKeyboard = false) {
  closeReactPick();
  if (!state.me) return toast('Войдите, чтобы ставить реакции');
  const cur = msgEl.querySelector('.rc.mine')?.dataset.rc;
  const bar = document.createElement('div');
  bar.className = 'react-pick';
  bar.setAttribute('role', 'menu');
  const quick = [...new Set([...REACTIONS, ...recentEmoji()])];
  bar.innerHTML = `<div class="rp-scroll">${quick.map((e) => `<button type="button" role="menuitem" class="${e === cur ? 'on' : ''}" data-pick="${esc(e)}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}
    <button type="button" role="menuitem" class="rp-more" data-more aria-label="Все эмодзи"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>${messageActionsHtml(msgEl)}`;
  document.body.append(bar);
  bar.dataset.at = Date.now();
  const r = msgEl.querySelector('.bubble').getBoundingClientRect();
  const w = bar.offsetWidth, h = bar.offsetHeight;
  let x = msgEl.classList.contains('mine') ? r.right - w : r.left;
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  let y = r.top - h - 8;
  if (y < 8) y = r.bottom + 8;
  bar.style.left = x + 'px';
  bar.style.top = y + 'px';
  bar.onclick = (e) => {
    if (e.target.closest('[data-more]')) { closeReactPick(); return openEmojiSheet((em) => sendReact(msgEl, em), cur); }
    const act = e.target.closest('[data-mact]');
    if (act) { closeReactPick(); return messageAction(act.dataset.mact, msgEl); }
    const b = e.target.closest('[data-pick]');
    if (b) { closeReactPick(); sendReact(msgEl, b.dataset.pick); }
  };
  const sc = bar.querySelector('.rp-scroll');
  sc.addEventListener('scroll', () => sc.classList.toggle('end', sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 2), { passive: true });
  sc.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { sc.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  if (byKeyboard) bar.querySelector('button')?.focus({ preventScroll: true });
  setTimeout(() => {
    const off = (e) => { if (!bar.contains(e.target)) { closeReactPick(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
  });
  bar.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeReactPick(); msgEl.querySelector('[data-react]')?.focus(); } });
}
function bindReacts(ml) {
  let timer = null, lastTap = 0, lastEl = null, longFired = false;
  ml.addEventListener('click', (e) => {
    const msg = e.target.closest('.msg[data-mid]');
    if (!msg || msg.classList.contains('deleted')) return;
    if (e.target.closest('[data-react]')) return openReactPick(msg, e.detail === 0);
    const rc = e.target.closest('[data-rc]');
    if (rc) { if (rc.classList.contains('mine')) sendReact(msg, rc.dataset.rc); else openReactPick(msg); return; }
    if (!e.target.closest('.bubble') || longFired) { longFired = false; return; }
    const t = Date.now();
    if (lastEl === msg && t - lastTap < 320) { lastTap = 0; sendReact(msg, '❤️'); getSelection()?.removeAllRanges(); }
    else { lastTap = t; lastEl = msg; }
  });
  ml.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.bubble');
    if (!b || e.pointerType === 'mouse' || b.closest('.msg.deleted')) return;
    longFired = false;
    timer = setTimeout(() => { longFired = true; navigator.vibrate?.(10); openReactPick(b.closest('.msg')); }, 450);
  });
  const cancel = () => clearTimeout(timer);
  ml.addEventListener('pointerup', cancel);
  ml.addEventListener('pointercancel', cancel);
  ml.addEventListener('pointermove', (e) => { if (Math.abs(e.movementY) > 4 || Math.abs(e.movementX) > 4) cancel(); });
  ml.addEventListener('contextmenu', (e) => { if (e.target.closest('.bubble') && e.pointerType !== 'mouse' && longFired) e.preventDefault(); });
  // список ещё доезжает по инерции, когда панель уже открыли, — не закрываем её в тот же миг
  ml.addEventListener('scroll', () => { const bar = $('.react-pick'); if (bar && Date.now() - bar.dataset.at > 250) closeReactPick(); }, { passive: true });
}

// Общая лента сообщений для личных и чата: опрос раз в 3 секунды, отправка по Enter
/* ================= голосовые сообщения ================= */
// Запись — через MediaRecorder (микрофон спрашивает браузер), форма волны считается при записи
// и хранится вместе с сообщением. Играет одно голосовое за раз; следующее в ленте запускается само.
const VOICE_MAX = 120;
const VOICE_BARS = 48;
const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
const mmss = (sec) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function voiceHtml(v) {
  const peaks = (v.peaks || '').padEnd(VOICE_BARS, '2').slice(0, VOICE_BARS);
  const bars = [...peaks].map((d) => `<i style="--h:${18 + Number(d) * 9}%"></i>`).join('');
  return `<span class="vm" data-src="${esc(v.url)}" data-dur="${v.duration}"><button type="button" class="vm-play" aria-label="Слушать голосовое, ${mmss(v.duration)}">${ic.play}</button><span class="vm-wave" role="slider" tabindex="0" aria-label="Перемотка" aria-valuemin="0" aria-valuemax="${Math.round(v.duration)}" aria-valuenow="0">${bars}</span><span class="vm-t">${mmss(v.duration)}</span><button type="button" class="vm-rate" aria-label="Скорость воспроизведения">1×</button></span>`;
}
const player = { audio: null, el: null, rate: 1 };
function vmPaint(el, t) {
  const dur = Number(el.dataset.dur) || 1, p = Math.min(1, t / dur), bars = el.querySelectorAll('.vm-wave i');
  const n = Math.round(p * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < n));
  el.querySelector('.vm-t').textContent = player.el === el && t > 0 ? mmss(t) : mmss(dur);
  el.querySelector('.vm-wave').setAttribute('aria-valuenow', Math.round(t));
}
function vmStop() {
  const { audio, el } = player;
  if (audio) { audio.pause(); audio.src = ''; }
  if (el) { el.classList.remove('playing'); el.querySelector('.vm-play').innerHTML = ic.play; vmPaint(el, 0); }
  player.audio = null; player.el = null;
}
function vmPlay(el, at = 0) {
  if (player.el === el && player.audio) {
    if (player.audio.paused) player.audio.play().catch(() => {}); else player.audio.pause();
    return;
  }
  vmStop();
  const a = new Audio(el.dataset.src);
  a.playbackRate = player.rate;
  player.audio = a; player.el = el;
  const btn = el.querySelector('.vm-play');
  a.onplay = () => { el.classList.add('playing'); btn.innerHTML = ic.pause; btn.setAttribute('aria-label', 'Пауза'); };
  a.onpause = () => { el.classList.remove('playing'); btn.innerHTML = ic.play; btn.setAttribute('aria-label', 'Слушать голосовое'); };
  a.ontimeupdate = () => vmPaint(el, a.currentTime);
  a.onended = () => {
    vmStop();
    // следующее голосовое в той же ленте играет само, как в мессенджерах
    const all = [...document.querySelectorAll('.msgs .vm')];
    const next = all[all.indexOf(el) + 1];
    if (next && document.body.contains(next)) vmPlay(next);
  };
  a.onerror = () => { if (player.el === el) { vmStop(); toast('Не удалось воспроизвести запись'); } };
  if (at) a.addEventListener('loadedmetadata', () => { a.currentTime = at; }, { once: true });
  a.play().catch(() => {});
}
document.addEventListener('click', (e) => {
  const play = e.target.closest('.vm-play');
  if (play) { vmPlay(play.closest('.vm')); return; }
  const rate = e.target.closest('.vm-rate');
  if (rate) {
    player.rate = player.rate === 1 ? 1.5 : player.rate === 1.5 ? 2 : 1;
    document.querySelectorAll('.vm-rate').forEach((b) => (b.textContent = `${player.rate}×`));
    if (player.audio) player.audio.playbackRate = player.rate;
    return;
  }
  const wave = e.target.closest('.vm-wave');
  if (wave) {
    const el = wave.closest('.vm'), r = wave.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * Number(el.dataset.dur);
    if (player.el === el && player.audio) player.audio.currentTime = t; else vmPlay(el, t);
  }
});
document.addEventListener('keydown', (e) => {
  const wave = e.target.closest?.('.vm-wave');
  if (!wave || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const el = wave.closest('.vm');
  if (player.el !== el || !player.audio) return vmPlay(el);
  player.audio.currentTime = Math.max(0, player.audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
});
window.addEventListener('hashchange', () => { vmStop(); recorder.cancel?.(); });

// Запись. Кнопка микрофона видна, пока поле ввода пустое; во время записи вместо поля — полоса записи
const recorder = {};
function pickVoiceType() {
  return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}
function bindVoiceRecorder(form, onSend) {
  const ta = form.querySelector('textarea');
  const mic = form.querySelector('.mic-btn');
  if (!mic) return;
  form.classList.add('can-voice');
  // голосовое сейчас нельзя (запрос, старый браузер) — кнопка остаётся и объясняет, почему
  const noVoice = mic.dataset.noVoice || (!canRecord() ? 'Этот браузер не умеет записывать голос. Откройте cosplaygram.com в Safari или Chrome — не во встроенном браузере Instagram или Telegram.' : '');
  if (noVoice) {
    const sync0 = () => form.classList.toggle('has-text', !!ta.value.trim());
    ta.addEventListener('input', sync0); sync0();
    mic.addEventListener('click', () => toast(noVoice));
    return;
  }
  const sync = () => form.classList.toggle('has-text', !!ta.value.trim());
  ta.addEventListener('input', sync);
  sync();
  const bar = document.createElement('div');
  bar.className = 'rec-bar';
  bar.hidden = true;
  bar.innerHTML = `<button type="button" class="rec-cancel" title="Отменить запись (Esc)">${ic.trash}<span>Отмена</span></button><span class="rec-dot" aria-hidden="true"></span><span class="rec-time" aria-live="off">0:00</span><span class="rec-live" aria-hidden="true"></span><span class="rec-hint">Идёт запись</span>`;
  ta.after(bar);
  let st = null;
  const finish = async (send) => {
    if (!st) return;
    const s = st; st = null;
    clearInterval(s.tick); cancelAnimationFrame(s.raf);
    const blob = await new Promise((res) => {
      if (s.rec.state === 'inactive') return res(null);
      s.rec.onstop = () => res(new Blob(s.chunks, { type: (s.rec.mimeType || s.type || 'audio/webm').split(';')[0] }));
      s.rec.stop();
    });
    s.stream.getTracks().forEach((t) => t.stop());
    s.ctx?.close().catch(() => {});
    form.classList.remove('recording'); bar.hidden = true; ta.hidden = false;
    recorder.cancel = null;
    const duration = (performance.now() - s.t0) / 1000;
    if (!send || !blob) return;
    if (duration < 1) return toast('Слишком короткая запись. Нажмите микрофон и говорите');
    // форма волны: 48 значений громкости, приведённых к 0–9
    const src = s.levels.length ? s.levels : [0];
    const peaks = Array.from({ length: VOICE_BARS }, (_, i) => {
      const a = Math.floor((i * src.length) / VOICE_BARS), b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / VOICE_BARS));
      return Math.max(...src.slice(a, b));
    });
    const top = Math.max(...peaks) || 1;
    const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    mic.disabled = true;
    try { await onSend({ voice: { data, duration: Math.min(duration, VOICE_MAX), peaks: peaks.map((p) => Math.round((p / top) * 9)).join('') } }); }
    catch (err) { toast(err.message); }
    finally { mic.disabled = false; }
  };
  const start = async () => {
    if (st) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (err) {
      return toast(err?.name === 'NotAllowedError' ? 'Нет доступа к микрофону. Разрешите его для cosplaygram.com в настройках браузера' : 'Микрофон не найден или занят другой программой');
    }
    vmStop();
    const type = pickVoiceType();
    const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    st = { stream, rec, type, chunks: [], levels: [], t0: performance.now() };
    rec.ondataavailable = (e) => e.data.size && st?.chunks.push(e.data);
    rec.start(250);
    // уровень громкости для живой полоски и для формы волны
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize), live = bar.querySelector('.rec-live');
      live.innerHTML = '<i></i>'.repeat(24);
      const bars = [...live.children];
      let lastSample = 0;
      st.ctx = ctx;
      const draw = (t) => {
        if (!st) return;
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const x of buf) sum += ((x - 128) / 128) ** 2;
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        if (t - lastSample > 100) { st.levels.push(lvl); lastSample = t; bars.push(bars.shift()); live.append(bars[bars.length - 1]); bars[bars.length - 1].style.setProperty('--h', `${12 + lvl * 88}%`); }
        st.raf = requestAnimationFrame(draw);
      };
      st.raf = requestAnimationFrame(draw);
    } catch {}
    const timeEl = bar.querySelector('.rec-time');
    timeEl.textContent = '0:00';
    st.tick = setInterval(() => {
      const sec = (performance.now() - st.t0) / 1000;
      timeEl.textContent = mmss(sec);
      if (sec >= VOICE_MAX) { toast('Достигнут предел — 2 минуты. Отправляем'); finish(true); }
    }, 250);
    form.classList.add('recording'); ta.hidden = true; bar.hidden = false;
    form.querySelector('.send-btn')?.focus(); // Enter — отправить, Esc — отменить
    recorder.cancel = () => finish(false);
  };
  mic.addEventListener('click', start);
  bar.querySelector('.rec-cancel').addEventListener('click', () => { finish(false); ta.focus(); });
  form.addEventListener('keydown', (e) => { if (st && e.key === 'Escape') { e.preventDefault(); finish(false); ta.focus(); } });
  form.addEventListener('submit', (e) => { if (st) { e.preventDefault(); e.stopImmediatePropagation(); finish(true); } }, true);
}

// Поле ввода внизу переписки. Справа — одна большая кнопка: пока поле пустое, это «Голосовое»,
// когда что-то написано — «Отправить» (как в Telegram и Instagram). noVoice — почему голосовое сейчас нельзя
function composerHtml({ placeholder, max, hidden = false, noVoice = '' }) {
  return `<form class="composer" id="mf" ${hidden ? 'hidden' : ''}><textarea class="input" id="mt" rows="1" maxlength="${max}" enterkeyhint="send" placeholder="${esc(placeholder)}" aria-label="Сообщение"></textarea>
    <button type="button" class="cmp-btn mic-btn" title="Нажмите, чтобы записать голосовое" ${noVoice ? `data-no-voice="${esc(noVoice)}"` : ''}>${ic.mic}<span>Голосовое</span></button><button class="cmp-btn send-btn" title="Отправить">${ic.send}<span>Отправить</span></button></form>`;
}
// «Просмотрено» под последним своим сообщением, которое собеседник уже открыл (как в Instagram)
function markSeen(ml, seenAt) {
  const mine = [...ml.querySelectorAll('.msg.mine:not(.deleted)')];
  const last = mine[mine.length - 1];
  const want = last && seenAt && Number(last.dataset.at) <= seenAt ? last : null;
  const cur = ml.querySelector('.seen');
  if (cur && cur.previousElementSibling === want) return;
  cur?.remove();
  if (want) want.insertAdjacentHTML('afterend', '<div class="seen">Просмотрено</div>');
}
async function threadLoop({ kind, load, send, mineOf, authorOf, after, thr, draft }) {
  const ml = $('#ml');
  ml.dataset.kind = kind;
  let last = 0, lastDay = '', firstAfter = true;
  const add = (msgs) => {
    const fresh = msgs.filter((m) => m.createdAt > last);
    if (!fresh.length) return false;
    $('#mEmpty')?.remove();
    const atBottom = ml.scrollHeight - ml.scrollTop - ml.clientHeight < 90;
    let html = '';
    for (const m of fresh) {
      const dl = dayLabel(m.createdAt);
      if (dl !== lastDay) { html += `<div class="day">${dl}</div>`; lastDay = dl; }
      const a = authorOf?.(m);
      const mine = mineOf(m);
      // data-* нужны меню сообщения (safety.js): чьё сообщение и где оно
      const meta = `data-at="${m.createdAt}" data-mid="${esc(m.id)}" data-kind="${kind}" data-mine="${mine ? 1 : 0}" data-uid="${esc(m.authorId || '')}" data-uname="${esc(a?.username || '')}"`;
      const body = m.deleted ? `<i>${m.deletedBy === 'mod' ? 'Удалено модератором' : 'Сообщение удалено'}</i>` : m.voice ? voiceHtml(m.voice) : esc(m.text);
      html += `<div class="msg ${mine ? 'mine' : ''} ${m.deleted ? 'deleted' : ''} ${m.voice && !m.deleted ? 'voice' : ''}" ${meta}>${a ? `<a href="${userLink(a)}">${ava(a, 28)}</a>` : ''}<div class="mcol"><div translate="no" class="notranslate bubble">${a ? `<span class="w">${esc(a.name)}</span>` : ''}${body}<time>${hhmm(m.createdAt)}</time></div><div class="reacts"></div></div>${state.me && !m.deleted ? `<button type="button" class="react-btn" data-react aria-label="Реакция и действия">${REACT_ICON}</button>` : ''}</div>`;
    }
    ml.insertAdjacentHTML('beforeend', html);
    last = Math.max(last, ...fresh.map((m) => m.createdAt));
    if (atBottom || !ml.dataset.init) ml.scrollTop = ml.scrollHeight;
    ml.dataset.init = 1;
    return true;
  };
  const quiet = () => `<div class="empty" id="mEmpty" style="margin:auto"><p>${$('#mf')?.hidden || !state.me ? 'Сообщений пока нет.' : 'Здесь пока тихо. Напишите сообщение или запишите голосовое — кнопка справа внизу.'}</p></div>`;
  let busy = false, loaded = false;
  const poll = async () => {
    // прошлый запрос ещё идёт или вкладка не видна — лишний не отправляем
    if (busy || !document.body.contains(ml) || (loaded && document.hidden)) return;
    busy = true;
    try {
      const r = await load(last);
      const got = add(r.messages);
      // удалённые после показа: заменяем текст отметкой
      for (const id of r.gone || []) markDeleted(ml.querySelector(`.msg[data-mid="${CSS.escape(id)}"]`));
      if (r.reactions) drawReacts(ml, r.reactions);
      if (r.theme && thr && JSON.stringify(r.theme) !== thr.dataset.themeState) applyChatTheme(thr, r.theme);
      if ('seenAt' in r) markSeen(ml, r.seenAt);
      if (!loaded) { loaded = true; if (!last && $('#mEmpty')) ml.innerHTML = quiet(); }
      if ((got || firstAfter) && after) after(firstAfter);
      firstAfter = false;
    } catch {} finally { busy = false; }
  };
  // поле ввода работает сразу, не дожидаясь истории: ранний текст не теряется
  const ta = $('#mt');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#mf').requestSubmit(); } });
  const sync = () => $('#mf').classList.toggle('has-text', !!ta.value.trim());
  const forget = draft ? S.keepText(ta, draft) : () => {};
  if (ta.value) { grow(); sync(); }
  $('#mf').onsubmit = async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    ta.value = '';
    grow(); sync();
    try {
      const r = await send({ text });
      if (!ta.value) forget();
      if (loaded) add([r.message]); // история ещё грузится — сообщение придёт вместе с ней
      ml.scrollTop = ml.scrollHeight;
    } catch (err) { ta.value = text + (ta.value ? '\n' + ta.value : ''); grow(); sync(); toast(err.message); }
  };
  if (state.me) bindVoiceRecorder($('#mf'), async (body) => {
    const r = await send(body);
    if (loaded) add([r.message]); // история ещё грузится — сообщение придёт вместе с ней
    ml.scrollTop = ml.scrollHeight;
  });
  bindReacts(ml);
  await poll();
  if (!last && loaded) ml.innerHTML = quiet();
  if (!loaded) ml.innerHTML = '<div class="empty" id="mEmpty" role="status" style="margin:auto"><p>Сообщения не загрузились. Пробуем ещё раз…</p></div>';
  clearInterval(state.timers.thread);
  state.timers.thread = setInterval(poll, 3000);
}

/* ================= чат ================= */
// Комнаты: общая на весь мир, срочная помощь и по одной на каждую страну
const ROOMS = { general: 'Общий', help: 'Срочная помощь', ...Object.fromEntries(C.LIST.map(([c, n]) => [c.toLowerCase(), `${C.flag(c)} ${n}`])) };
const roomName = (k) => (ROOMS[k] || '').replace(/^[^\p{L}\s]+\s/u, ''); // без флага или значка в начале
const roomIcon = (k) => (k === 'help' ? '#' : k === 'general' ? ic.globe : C.flag(k.toUpperCase()));
const ROOM_NOTE = { general: 'Все участники со всего мира', help: 'Срочно: найти мастера, материалы, помощь с костюмом' };
const roomNote = (k) => ROOM_NOTE[k] || 'Участники из этой страны';
// Общие чаты в списке сообщений: мировой, своя страна, срочная помощь и выбор другой страны
function roomsHtml(active) {
  const mine = state.me?.country?.toLowerCase();
  const keys = [...new Set(['general', mine, active, 'help'].filter((k) => ROOMS[k]))];
  return `<h2 class="cv-h">Общие чаты</h2>${keys.map((k) => `<a class="conv room-row ${k === active ? 'on' : ''}" href="#/chat?r=${k}"${k === active ? ' aria-current="page"' : ''}>
      <span class="ava room-ava" style="--s:44px" aria-hidden="true">${roomIcon(k)}</span><span class="t"><b>${esc(roomName(k))}</b><p>${esc(roomNote(k))}</p></span></a>`).join('')}
    <label class="sr-only" for="roomPick">Чат другой страны</label><select class="input room-pick" id="roomPick"><option value="">Чат другой страны…</option>${C.sorted().map(([c, n]) => `<option value="${c.toLowerCase()}">${C.flag(c)} ${n}</option>`).join('')}</select>`;
}
// Общий чат в правой части раздела «Сообщения»
async function openRoom(room) {
  try { localStorage.setItem('cg-room', room); } catch {}
  $('#thr').innerHTML = `<div class="th-head"><a class="iconbtn mob-only" href="#/messages" aria-label="Все переписки">${ic.back}</a>
      <span class="ava room-ava" style="--s:36px" aria-hidden="true">${roomIcon(room)}</span><div style="min-width:0;flex:1"><b>${esc(roomName(room))}</b><span class="muted small" style="display:block">Общий чат · ${esc(roomNote(room))}</span></div>
      <button type="button" class="iconbtn th-more" id="rMore" title="Настройки чата" aria-label="Настройки чата: тема, правила">${ic.more}</button></div>
    <div class="msgs" id="ml" aria-live="polite"></div>
    ${restrictionNotice()}<p class="chat-rules small muted">Этот чат видят все участники. Не публикуйте адрес, телефон и другие личные данные. <a class="link" href="/rules" target="_blank" rel="noopener">Правила</a></p>
    ${composerHtml({ placeholder: `Напишите в чат «${roomName(room)}»…`, max: 1000 })}`;
  await threadLoop({
    kind: 'message',
    load: (after) => api(`/chat/${room}?after=${after}`),
    send: (body) => api(`/chat/${room}`, { body }),
    mineOf: (m) => state.me && m.authorId === state.me.id,
    authorOf: (m) => (state.me && m.authorId === state.me.id ? null : m.author),
    thr: $('#thr'),
    draft: 'room:' + room,
  });
  $('#rMore').onclick = () => {
    const o = openOverlay(sheet(roomName(room), `<div class="act-list">
      <button type="button" class="act" data-ra="theme">${ic.palette}<span><b>Тема чата</b><span class="opt-d">Цвет фона и сообщений. Видите только вы.</span></span></button>
      <a class="act" href="/rules" target="_blank" rel="noopener">${ic.link}<span><b>Правила общения</b><span class="opt-d">Что нельзя писать и как пожаловаться</span></span></a>
      <p class="muted small" style="padding:8px 4px 0">Чтобы пожаловаться на сообщение или ответить реакцией, нажмите на сообщение (на телефоне — подержите палец).</p></div>`));
    $('[data-ra=theme]', o).onclick = () => { closeOverlay({ silent: true }); chatThemePicker($('#thr'), 'room:' + room, false); };
  };
  if (!isMobile()) $('#mt').focus({ preventScroll: true });
}
// Старые ссылки #/chat?r=… ведут в тот же раздел «Сообщения»
function pageChat(params) {
  let room = params.get('r');
  if (!ROOMS[room]) { try { room = localStorage.getItem('cg-room'); } catch {} }
  if (!ROOMS[room]) room = 'general';
  return pageMessages('', new URLSearchParams(), room);
}
// «Новое сообщение»: найти любого пользователя по имени или нику — косплеера, мастера, фотографа, зрителя
function openNewMessage() {
  const o = openOverlay(sheet('Новое сообщение', `<div class="field"><label for="nmQ">Кому</label>
      <input class="input" id="nmQ" type="search" autocomplete="off" placeholder="Имя или ник пользователя" enterkeyhint="search"></div>
    <p class="muted small nm-hint">Написать можно любому пользователю. Если вы не подписаны друг на друга, сообщение придёт ему в «Запросы».</p>
    <div class="list nm-list" id="nmL" aria-live="polite"></div>`, 'nm-sheet'));
  const inp = $('#nmQ', o), box = $('#nmL', o);
  const row = (u) => `<a class="item" href="#/messages/${encodeURIComponent(u.username)}">${ava(u, 40)}<span style="min-width:0;flex:1"><b>${esc(u.name)}</b><span class="meta" style="display:block">@${esc(u.username)}${u.specialty ? ' · ' + esc(u.specialty) : ''}</span></span></a>`;
  let friends = null, seq = 0;
  const show = async () => {
    const term = inp.value.trim();
    const my = ++seq;
    try {
      if (!term) {
        friends ??= (await api('/friends')).friends;
        if (my !== seq) return;
        box.innerHTML = friends.length ? `<p class="cv-h" style="padding:4px 0">Друзья</p>${friends.map(row).join('')}` : '<p class="muted small">Начните вводить имя или ник.</p>';
        return;
      }
      const { users } = await api('/search?q=' + encodeURIComponent(term));
      if (my !== seq) return;
      const list = users.filter((u) => u.id !== state.me.id);
      box.innerHTML = list.map(row).join('') || `<p class="muted small">Никого не нашли по запросу «${esc(term)}». Проверьте ник — он есть в профиле после @.</p>`;
    } catch (err) { box.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  };
  let t;
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(show, 220); });
  box.addEventListener('click', (e) => { if (e.target.closest('a')) closeOverlay({ silent: true }); });
  show();
  setTimeout(() => inp.focus(), 50);
}

/* ================= уведомления ================= */
const NTEXT = { theme_ok: 'одобрил(а) вашего персонажа — теперь он в общем каталоге', theme_no: 'не одобрил(а) вашего персонажа для общего каталога — он остался у вас', order: 'отправил(а) вам заявку на заказ', order_accepted: 'принял(а) ваш заказ в работу', order_declined: 'отклонил(а) ваш заказ', order_done: 'отметил(а) заказ выполненным — оставьте отзыв', order_cancelled: 'отменил(а) заказ', order_deadline: 'изменил(а) срок выполнения заказа', review: 'оставил(а) отзыв о вашей работе', like: 'отметил(а) вашу работу', comment: 'прокомментировал(а) вашу работу', follow: 'подписался(-ась) на вас', reply: 'ответил(а) в вашей теме' };
async function pageNotifications() {
  const { items } = await api('/notifications');
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Уведомления</h1></div></div>
    <div class="list">${items.map((n) => {
      // уведомления от Cosplaygram: безопасность аккаунта и решения модераторов
      if (SYS_NOTES[n.type]) return `<a class="item sys-note" href="${n.type.startsWith('sec_link') || n.type === 'sec_unlinked' ? '#/settings' : '#/safety'}"><span class="ava sys" style="--s:42px" aria-hidden="true">${ic.shield}</span>
        <span style="min-width:0" class="${n.read ? '' : 'unread'}"><b>Cosplaygram</b> ${SYS_NOTES[n.type]}<span class="meta" style="display:block">${ago(n.createdAt)}</span></span><span></span></a>`;
      // новости мероприятия, за которым человек попросил следить
      if (n.type === 'event') return `<a class="item" href="${n.eventTitle ? '#/events/' + n.eventId : '#/events'}"><span class="ava sys" style="--s:42px" aria-hidden="true">${ic.calendar}</span>
        <span style="min-width:0" class="${n.read ? '' : 'unread'}"><b>${esc(n.eventTitle || 'Мероприятие')}</b>: ${eventNewsText(n.note) || 'есть изменения'}<span class="meta" style="display:block">${ago(n.createdAt)}</span></span><span></span></a>`;
      const inner = `${ava(n.actor, 42)}<span style="min-width:0" class="${n.read ? '' : 'unread'}"><b>${esc(n.actor?.name)}</b> ${NTEXT[n.type] || ''}${n.threadTitle ? ` «${esc(n.threadTitle)}»` : ''}<span class="meta" style="display:block">${ago(n.createdAt)}</span></span>
        ${n.postImage ? `<img class="thumb" src="${esc(S.thumb(n.postImage, 160))}" alt="" loading="lazy" decoding="async">` : '<span></span>'}`;
      return n.postId ? `<button class="item" data-open="${n.postId}">${inner}</button>` : `<a class="item" href="${n.type === 'review' ? userLink(state.me) : n.type.startsWith('order') ? '#/orders' : n.threadId ? '#/forum/' + n.threadId : userLink(n.actor)}">${inner}</a>`;
    }).join('') || '<div class="empty"><h2>Пока тихо</h2><p>Здесь появятся отметки, комментарии, подписки, ответы на форуме и новости мероприятий, за которыми вы следите.</p></div>'}</div></div>`;
  bindCards(view());
  if (state.unread) { await api('/notifications/read', { method: 'POST' }).catch(() => {}); state.unread = 0; renderChrome(); }
}

/* ================= форум ================= */
const CATS = { materials: 'Материалы', sewing: 'Пошив', props: 'Реквизит и броня', wigs: 'Парики и грим', photo: 'Фотосъёмка', other: 'Разное' };
async function pageForum(params) {
  const cat = params.get('c') || '';
  const country = C.valid(params.get('country'));
  const { threads } = await api('/forum');
  const list = threads.filter((t) => (!cat || t.category === cat) && (!country || t.country === country));
  const fq = (o) => { const q = new URLSearchParams(); if (o.cat) q.set('c', o.cat); if (o.country) q.set('country', o.country); const s = q.toString(); return '#/forum' + (s ? '?' + s : ''); };
  // рядом с разделом — сколько в нём тем (с учётом выбранной страны)
  const inCountry = threads.filter((t) => !country || t.country === country);
  const tabText = (name, n) => `${name}${n ? ` <span class="n num">${n}</span>` : ''}`;
  view().innerHTML = `<div class="forum"><div class="page-head"><div><h1>Форум</h1><p class="muted">Где купить материалы, кто поможет с пошивом, с кем снять фотосет</p></div>
    <div class="head-acts"><button class="btn primary" id="nt">${ic.plus}Новая тема</button></div></div>
    <div class="filters">${textTabs('Раздел форума', [[fq({ country }), tabText('Все', inCountry.length), !cat], ...Object.entries(CATS).map(([k, v]) => [fq({ cat: k, country }), tabText(v, inCountry.filter((t) => t.category === k).length), cat === k])])}</div>
    ${new Set(threads.map((t) => t.country).filter(Boolean)).size > 1 || country ? `<div class="fbar">${countrySelect(threads.map((t) => t.country), country, (c) => fq({ cat, country: c }))}</div>` : ''}
    <div class="list topics">${list.map((t) => `<a class="item topic" href="#/forum/${t.id}">${ava(t.author, 40)}
      <span class="tp-b"><h2 class="h3 notranslate" translate="no">${esc(t.title)}</h2>
      <span class="meta">${[cat ? '' : CATS[t.category], place(t), `@${esc(t.author?.username)}`, ago(t.lastAt)].filter(Boolean).join(' · ')}</span></span>
      <span class="count-b ${t.replyCount ? '' : 'zero'}"><b class="num">${t.replyCount}</b>${plural(t.replyCount, 'ответ', 'ответа', 'ответов')}</span></a>`).join('')
      || forumEmpty(threads.length, cat, country, fq)}</div></div>`;
  $('#nt').onclick = () => requireAuth(openNewThread);
  $$('[data-ex]').forEach((b) => (b.onclick = () => requireAuth(() => openNewThread(FORUM_EXAMPLES[b.dataset.ex]))));
}
// Примеры вопросов для пустого форума. Это подсказки, а не темы: по нажатию открывается форма
// с заполненным заголовком, тема появится только после того, как участник сам её отправит.
const FORUM_EXAMPLES = [
  { category: 'materials', title: 'Где купить worbla или EVA-пену в моём городе?' },
  { category: 'sewing', title: 'Как подогнать готовую выкройку под свои мерки?' },
  { category: 'props', title: 'Чем покрасить реквизит из EVA, чтобы краска не трескалась?' },
  { category: 'wigs', title: 'Как уложить парик с объёмными шипами и чтобы он держал форму?' },
  { category: 'photo', title: 'Ищу фотографа для косплей-фотосета: что обсудить заранее?' },
];
function forumEmpty(total, cat, country, fq) {
  if (total) return `<div class="empty"><h2>В этом разделе пока нет тем</h2><p>Темы есть в других разделах или странах.</p><a class="btn sm" href="${fq({})}">Показать все темы</a></div>`;
  const ex = FORUM_EXAMPLES.map((x, i) => [x, i]).filter(([x]) => !cat || x.category === cat);
  return `<div class="empty forum-empty"><h2>Форум только открылся</h2>
    <p>Тем пока нет. Задайте первый вопрос — ответят участники, которые уже шили, клеили и снимали.</p>
    ${ex.length ? `<p class="small muted">Например, можно спросить:</p><ul class="ex-list">${ex.map(([x, i]) => `<li><button type="button" class="link-btn" data-ex="${i}">${esc(x.title)}</button></li>`).join('')}</ul>` : ''}
    <p class="small muted">Нажмите на пример — откроется форма с готовым заголовком. Тема появится, только когда вы её отправите.</p></div>`;
}
function openNewThread(preset = {}) {
  const o = openOverlay(sheet('Новая тема', `<form class="form" id="ntF">
    <div class="row"><div class="field"><label for="nt-c">Раздел</label><select class="input" id="nt-c" name="category">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${preset.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="nt-co">Страна</label><select class="input" id="nt-co" name="country">${countryOptions(state.me?.country || '', 'Весь мир')}</select></div></div>
    <div class="field"><label for="nt-ci">Город</label><input class="input" id="nt-ci" name="city" value="${esc(state.me?.city || '')}" maxlength="40" placeholder="Необязательно"></div>
    <div class="field"><label for="nt-t">Вопрос</label><input class="input" id="nt-t" name="title" required maxlength="140" placeholder="Где купить worbla в моём городе?" value="${esc(preset.title || '')}"></div>
    <div class="field"><label for="nt-b">Подробности</label><textarea class="input" id="nt-b" name="body" required maxlength="4000" placeholder="Что ищете, сроки, бюджет"></textarea></div>
    <p class="error" id="ntE" role="alert" hidden></p><button class="btn primary lg block">Создать тему</button></form>`));
  const forget = preset.title ? () => {} : S.keepForm($('#ntF', o), 'thread');
  $('#ntF', o).onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { thread } = await api('/forum', { body: Object.fromEntries(new FormData(e.target)) });
      forget();
      closeOverlay({ silent: true });
      location.hash = '#/forum/' + thread.id;
    } catch (err) { showErr($('#ntE', o), err.message); }
  };
}
async function pageThread(id) {
  let t;
  try { ({ thread: t } = await api('/forum/' + id)); }
  catch (e) { if (!isGone(e)) throw e; view().innerHTML = '<div class="empty"><h2>Тема не найдена</h2><a class="btn" href="#/forum">Ко всем темам</a></div>'; return; }
  const own = state.me && (state.me.id === t.authorId || isMod(state.me));
  view().innerHTML = `<article class="narrow">
    <a href="#/forum" class="btn ghost sm" style="margin:0 0 10px -8px">${ic.back}Все темы</a>
    <span class="cat" style="display:block">${CATS[t.category]}${place(t) ? ' · ' + place(t) : ''}</span>
    <h1 style="margin:6px 0 14px;font-size:clamp(1.4rem,4vw,1.9rem)" class="notranslate" translate="no">${esc(t.title)}</h1>
    <div style="display:flex;align-items:center;gap:6px"><div style="flex:1;min-width:0">${who(t.author, ago(t.createdAt))}</div>
      <button class="iconbtn" id="shT" aria-label="Поделиться">${ic.share}</button>
      ${own ? `<button class="iconbtn" id="dT" aria-label="Удалить тему">${ic.trash}</button>` : `<button class="iconbtn" data-report="thread:${t.id}" aria-label="Пожаловаться">${ic.flag}</button>`}</div>
    <div style="margin:16px 0 22px"><p ${ugcAttr} style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.body)}</p>${mtLink(t.title + '\n\n' + t.body)}</div>
    <h2>${t.replies.length} ${plural(t.replies.length, 'ответ', 'ответа', 'ответов')}</h2>
    <div>${t.replies.map((r) => `<div class="reply">${ava(r.author, 34)}<div style="min-width:0;flex:1"><a href="${userLink(r.author)}"><b>${esc(r.author?.name)}</b></a> <span class="small muted">${ago(r.createdAt)}</span><p ${ugcAttr}>${esc(r.text)}</p></div>${state.me && state.me.id !== r.authorId ? `<button class="iconbtn sm" data-report="reply:${r.id}" aria-label="Пожаловаться на ответ">${ic.flag}</button>` : ''}</div>`).join('')}</div>
    ${restrictionNotice()}<form class="form" id="rF" style="margin-top:14px"><label class="label" for="r-t">Ваш ответ</label>
      <textarea class="input" id="r-t" name="text" maxlength="2000" placeholder="Подскажите, где найти, или предложите помощь"></textarea>
      <button class="btn primary" style="align-self:flex-start">Ответить</button></form></article>`;
  bindReports(view());
  $('#shT').onclick = () => share(`#/forum/${t.id}`, t.title);
  const forget = S.keepText($('#r-t'), 'reply:' + id);
  $('#rF').onsubmit = (e) => {
    e.preventDefault();
    const text = $('#r-t').value.trim();
    if (!text) return toast('Напишите ответ');
    requireAuth(async () => {
      try { await api(`/forum/${id}/replies`, { body: { text } }); forget(); if (curKey() !== 'forum' || !location.hash.includes(id)) return; await route(); window.scrollTo(0, document.body.scrollHeight); } catch (err) { toast(err.message); }
    });
  };
  $('#dT')?.addEventListener('click', confirmTwice(async () => {
    await api('/forum/' + id, { method: 'DELETE' });
    toast('Тема удалена');
    location.hash = '#/forum';
  }, 'Нажмите ещё раз, чтобы удалить тему'));
}

/* ================= мероприятия ================= */
const TYPES = { festival: 'Фестиваль', contest: 'Соревнование', battle: 'Баттл', shoot: 'Съёмка', event: 'Ивент', party: 'Вечеринка', meetup: 'Сходка', workshop: 'Мастер-класс' };
const RULES = { fixed: ['Правила окончательные', 'Регламент утверждён и меняться не будет.'], may_change: ['Возможны изменения', 'Организатор может поменять детали — следите за обновлениями.'],
  preliminary: ['Предварительная программа', 'Программа ещё уточняется.'] };
// Заявки участников и билеты: что известно на сейчас
const APPLY = { '': 'Не указано', soon: 'Ещё не открыты', open: 'Открыты', closed: 'Закрыты' };
const TICKETS = { '': 'Не указано', soon: 'Ещё не продаются', open: 'В продаже', closed: 'Распроданы' };
// Чего посетители ещё ждут от мероприятия. По этому списку решаем, предлагать ли уведомление
function eventWaits(e, st) {
  if (st.past || e.status === 'cancelled') return [];
  const is = (...t) => t.includes(e.type);
  return [
    (e.apply === 'soon' || (!e.apply && is('festival', 'contest', 'battle'))) && 'заявки',
    (e.tickets === 'soon' || (!e.tickets && is('festival', 'party'))) && 'билеты',
    !e.startTime && 'время',
    !e.schedule.length && is('festival', 'contest', 'battle', 'event', 'workshop') && 'расписание',
  ].filter(Boolean);
}
const watchText = (on, waits) => (on ? ic.check + 'Сообщим об изменениях' : ic.bell + (waits.some((w) => w === 'заявки' || w === 'билеты') ? 'Сообщить, когда откроют' : 'Сообщить об изменениях'));
const watchBtn = (e, st) => {
  const waits = eventWaits(e, st);
  // автору не нужно: он меняет мероприятие сам
  if (e.authorId && e.authorId === state.me?.id) return '';
  if (!waits.length && (!e.watching || st.past)) return '';
  return `<button class="btn sm ${e.watching ? 'on' : ''}" data-watch="${e.id}" aria-pressed="${!!e.watching}">${watchText(e.watching, waits)}</button>`;
};
// Что изменилось — для уведомления: «открылся приём заявок, появилось расписание»
const EV_NEWS = { apply: 'открылся приём заявок', tickets: 'билеты поступили в продажу', reg: 'открылась регистрация', date: 'изменилась дата', time: 'объявлено время', schedule: 'появилось расписание', postponed: 'мероприятие перенесено', cancelled: 'мероприятие отменено' };
const eventNewsText = (note) => String(note || '').split(',').map((k) => EV_NEWS[k]).filter(Boolean).join(', ');
const EV_STATUS = { '': 'По датам (автоматически)', open: 'Регистрация открыта', closed: 'Регистрация закрыта', postponed: 'Перенесено', cancelled: 'Отменено' };
const PLACES = ['Гран-при', '1 место', '2 место', '3 место', 'Спецприз', 'Победитель'];
function downloadIcs(e) {
  const d = e.date.replace(/-/g, '');
  const nd = new Date((e.dateMode === 'range' ? e.dateEnd : e.date) + 'T00:00:00'); nd.setDate(nd.getDate() + 1);
  const end = `${nd.getFullYear()}${String(nd.getMonth() + 1).padStart(2, '0')}${String(nd.getDate()).padStart(2, '0')}`;
  // со временем — событие в часах (местное время площадки), без времени — на весь день
  const tm = (t) => t.replace(':', '') + '00';
  const endT = e.endTime || (e.startTime && e.durationMin ? (() => { const m = +e.startTime.slice(0, 2) * 60 + +e.startTime.slice(3) + e.durationMin; return m < 1440 ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : ''; })() : '');
  const span = e.startTime && e.dateMode !== 'range'
    ? [`DTSTART:${d}T${tm(e.startTime)}`, endT ? `DTEND:${d}T${tm(endT)}` : `DURATION:PT2H`]
    : [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`];
  const x = (s) => String(s || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cosplaygram//RU', 'BEGIN:VEVENT', `UID:${e.id}@cosplaygram`, `DTSTAMP:${stamp}`,
    ...span, `SUMMARY:${x(e.title)}`, `LOCATION:${x([e.place, e.city, C.name(e.country)].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${x([e.note, e.link].filter(Boolean).join(' '))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'cosplaygram-event.ics';
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const MONTHS_FULL = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
// «12 декабря 2026, сб»; даты мероприятий хранятся без времени — время уточняется у организатора
const fullDate = (iso) => { const d = new Date(iso + 'T12:00:00'); return `${d.getDate()} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}, ${WEEKDAYS[d.getDay()]}`; };
// Статус мероприятия словами — чтобы архив нельзя было спутать с предстоящим.
// Учитывает гибкие даты (по последней возможной), многодневные события и статус от организатора
function eventStatus(e, today) {
  const last = e.lastDate || e.date;
  if (e.status === 'cancelled') return { past: last < today, off: true, cls: 'off', text: 'Отменено' };
  if (last < today) return { past: true, text: 'Прошло' };
  if (e.status === 'postponed') return { past: false, off: true, cls: 'warn', text: 'Перенесено' };
  if (e.date <= today && e.dateMode !== 'options') return { past: false, cls: 'live', text: e.dateMode === 'range' ? 'Идёт сейчас' : 'Сегодня' };
  const days = Math.round((Date.parse(e.date) - Date.parse(today)) / 864e5);
  const soon = days === 1 ? 'Завтра' : `Через ${days} ${plural(days, 'день', 'дня', 'дней')}`;
  return { past: false, text: e.dateMode === 'options' ? 'Дата уточняется' : soon };
}
const shortDate = (iso) => `${+iso.slice(8)} ${MONTHS_FULL[+iso.slice(5, 7) - 1]}`;
// Когда: точная дата, диапазон «12–14 декабря» или варианты «12, 13 или 19 декабря»
function whenText(e) {
  if (e.dateMode === 'range' && e.dateEnd) {
    const same = e.date.slice(0, 7) === e.dateEnd.slice(0, 7);
    return same ? `${+e.date.slice(8)}–${+e.dateEnd.slice(8)} ${MONTHS_FULL[+e.date.slice(5, 7) - 1]} ${e.date.slice(0, 4)}` : `${shortDate(e.date)} — ${shortDate(e.dateEnd)} ${e.dateEnd.slice(0, 4)}`;
  }
  if (e.dateMode === 'options' && e.dateOptions?.length) {
    const all = [e.date, ...e.dateOptions];
    return `Одна из дат: ${all.slice(0, -1).map(shortDate).join(', ')} или ${shortDate(all.at(-1))}`;
  }
  return fullDate(e.date);
}
const durText = (min) => { const h = Math.floor(min / 60), m = min % 60; return [h ? `${h} ч` : '', m ? `${m} мин` : ''].filter(Boolean).join(' '); };
// Время и продолжительность: «12:00–18:00 · 6 ч» или «с 12:00, около 3 ч»
function timeText(e) {
  if (!e.startTime) return e.durationMin ? `Продолжительность ${durText(e.durationMin)}` : '';
  if (e.endTime) {
    let d = (+e.endTime.slice(0, 2) * 60 + +e.endTime.slice(3)) - (+e.startTime.slice(0, 2) * 60 + +e.startTime.slice(3));
    if (d <= 0) d += 1440;
    return `${e.startTime}–${e.endTime}${e.dateMode === 'range' ? ' каждый день' : ` · ${durText(d)}`}`;
  }
  return `с ${e.startTime}${e.durationMin ? `, около ${durText(e.durationMin)}` : ''}`;
}
const seatsLeft = (e) => (e.capacity ? Math.max(0, e.capacity - e.goingCount) : Infinity);
// Можно ли записаться: статус организатора и лимит мест
function canJoin(e, st) {
  if (st.past || e.status === 'cancelled' || e.status === 'postponed') return { ok: false, why: '' };
  if (e.status === 'closed') return { ok: false, why: 'Регистрация закрыта' };
  if (seatsLeft(e) <= 0) return { ok: false, why: 'Мест нет' };
  return { ok: true };
}
const seatsText = (e) => (e.capacity ? `${e.goingCount} из ${e.capacity} ${plural(e.capacity, 'места', 'мест', 'мест')} занято` : '');
// Текст заметки: ссылки показываем коротко (имя сайта), без меток отслеживания; остальной текст — как есть
function linkifyNote(text) {
  return String(text || '').split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const url = CGUrls.stripTracking(part.replace(/[.,;:!?)]+$/, ''));
    return url ? `<a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(CGUrls.displayHost(url))}</a>` : esc(part);
  }).join('');
}

// Кнопка «Пойду» — это и регистрация: лимит мест и закрытая регистрация проверяются на сервере
const goBtn = (e, st) => {
  const j = canJoin(e, st);
  if (st.past || e.status === 'cancelled' || e.status === 'postponed') return '';
  if (!j.ok && !e.going) return `<span class="btn sm" aria-disabled="true">${j.why}</span>`;
  return `<button class="btn sm ${e.going ? 'on' : ''}" data-go="${e.id}" aria-pressed="${!!e.going}">${e.going ? ic.check + 'Я пойду' : 'Пойду'} · <span class="num">${e.goingCount}${e.capacity ? ' / ' + e.capacity : ''}</span></button>`;
};
function bindEventActions(root, events, after = () => route()) {
  $$('[data-ics]', root).forEach((b) => (b.onclick = () => downloadIcs(events.find((e) => e.id === b.dataset.ics))));
  $$('[data-go]', root).forEach((b) => (b.onclick = () => requireAuth(async () => {
    const e = events.find((x) => x.id === b.dataset.go);
    try {
      const r = await api(`/events/${b.dataset.go}/going`, { method: 'POST' });
      Object.assign(e, { going: r.going, goingCount: r.goingCount });
      b.classList.toggle('on', r.going);
      b.setAttribute('aria-pressed', String(r.going));
      b.innerHTML = `${r.going ? ic.check + 'Я пойду' : 'Пойду'} · <span class="num">${r.goingCount}${r.capacity ? ' / ' + r.capacity : ''}</span>`;
      $$(`[data-seats="${e.id}"]`, root).forEach((x) => (x.textContent = seatsText(e)));
      if (r.going) toast(e.capacity ? 'Вы записаны. Добавьте мероприятие в календарь, чтобы не забыть' : 'Вы идёте. Добавьте мероприятие в календарь, чтобы не забыть');
    } catch (x) { toast(x.message); }
  })));
  $$('[data-watch]', root).forEach((b) => (b.onclick = () => requireAuth(async () => {
    const e = events.find((x) => x.id === b.dataset.watch);
    try {
      e.watching = (await api(`/events/${e.id}/watch`, { body: { on: !e.watching } })).watching;
      b.classList.toggle('on', e.watching);
      b.setAttribute('aria-pressed', String(e.watching));
      b.innerHTML = watchText(e.watching, eventWaits(e, eventStatus(e, todayLocal())));
      toast(e.watching ? 'Пришлём уведомление на сайте' : 'Больше не сообщаем об этом мероприятии');
    } catch (x) { toast(x.message); }
  })));
  $$('[data-results]', root).forEach((b) => (b.onclick = () => { const e = events.find((x) => x.id === b.dataset.results); openResults(e, !!state.me && (state.me.id === e.authorId || isMod(state.me))); }));
  $$('[data-major]', root).forEach((b) => (b.onclick = async () => { await api(`/admin/events/${b.dataset.major}/major`, { method: 'POST' }); after(); }));
  $$('[data-edite]', root).forEach((b) => (b.onclick = () => openEventForm(events.find((x) => x.id === b.dataset.edite))));
  $$('[data-dele]', root).forEach((b) => (b.onclick = confirmTwice(async () => {
    await api('/events/' + b.dataset.dele, { method: 'DELETE' });
    toast('Мероприятие удалено');
    if (curKey() === 'events' && location.hash.includes('/events/')) location.hash = '#/events'; else after();
  }, 'Нажмите ещё раз, чтобы удалить мероприятие')));
}

// Корешок билета: крупное число, месяц и день недели. У диапазона — «3–4», у вариантов дат — первая из них
const eventStub = (e, st) => {
  const wd = WEEKDAYS[new Date(e.date + 'T12:00:00').getDay()];
  return `<div class="ev-stub"><b class="d num ${e.dateMode === 'range' ? 'range' : ''}" aria-hidden="true">${+e.date.slice(8)}${e.dateMode === 'range' ? '–' + +e.dateEnd.slice(8) : ''}</b>
    <span class="m" aria-hidden="true">${MONTHS_FULL[+e.date.slice(5, 7) - 1]}<span>${e.dateMode === 'options' ? 'или позже' : e.dateMode === 'range' ? e.date.slice(0, 4) : wd}</span></span>
    <span class="ev-meta"><span class="ev-status ${st.past ? 'past' : ''} ${st.cls || ''}">${st.text}</span><span class="etype">${TYPES[e.type] || 'Мероприятие'}</span></span></div>`;
};
// Афиша одного мероприятия: обложка (если организатор её загрузил), корешок с датой, название, место и действия
function eventPoster(e, today) {
  const own = state.me && (state.me.id === e.authorId || isMod(state.me));
  const st = eventStatus(e, today);
  const where = [e.place, e.city, C.name(e.country)].filter(Boolean).join(', ');
  const tm = timeText(e);
  const pills = `${e.apply === 'open' && !st.past ? '<span class="pill ok-pill">Приём заявок открыт</span>' : ''}${e.tickets === 'open' && !st.past ? '<span class="pill ok-pill">Билеты в продаже</span>' : ''}${e.status === 'open' && !st.past ? '<span class="pill ok-pill">Регистрация открыта</span>' : e.status === 'closed' && !st.past ? '<span class="pill">Регистрация закрыта</span>' : ''}${e.rulesMode !== 'fixed' ? `<span class="pill">${RULES[e.rulesMode][0]}</span>` : ''}${e.major ? '<span class="pill major-pill">Крупный фестиваль</span>' : ''}${e.demo ? '<span class="pill">Пример</span>' : ''}`;
  return `<article class="ev ${e.major ? 'major' : ''} ${st.past ? 'is-past' : ''} ${st.off ? 'is-off' : ''} ${e.cover ? 'has-cover' : ''}" aria-label="${esc(e.title)}, ${esc(whenText(e))}, ${st.text}">
    ${e.cover ? `<a class="ev-cover" href="#/events/${e.id}" tabindex="-1" aria-hidden="true"><img ${S.srcAttrs(e.cover, '(max-width: 719px) 100vw, 280px', esc)} alt="" loading="lazy" decoding="async"></a>` : ''}
    <div class="ev-main">${eventStub(e, st)}
      <div class="ev-body">
        <h3><a class="ev-title" href="#/events/${e.id}">${esc(e.title)}</a></h3>
        <p class="ev-when">${esc(whenText(e))}${tm ? `, ${esc(tm)}` : ''}</p>
        ${where ? `<p class="ev-place"><span aria-hidden="true">${ic.pin}</span>${flag(e.country) ? flag(e.country) + ' ' : ''}${esc(where)}</p>` : ''}
        ${e.note ? `<p class="small ev-note">${linkifyNote(e.note)}</p>` : ''}
        ${pills ? `<p class="ev-pills">${pills}</p>` : ''}
        ${e.capacity && !st.past ? `<p class="small ev-seats" data-seats="${e.id}">${seatsText(e)}</p>` : ''}</div>
      <div class="acts">${goBtn(e, st)}${watchBtn(e, st)}
        ${st.past || st.off ? '' : `<button class="btn sm ghost" data-ics="${e.id}">${ic.calendar}В календарь</button>`}
        ${st.past || e.resultsCount ? `<button class="btn sm ${st.past ? 'primary' : ''}" data-results="${e.id}">${ic.trophy}Итоги${e.resultsCount ? ' · ' + e.resultsCount : ''}</button>` : ''}
        ${isMod(state.me) ? `<button class="btn sm ghost" data-major="${e.id}">${e.major ? 'Снять «крупный»' : 'Отметить крупным'}</button>` : ''}
        ${own ? `<button class="btn sm ghost" data-edite="${e.id}" aria-label="Изменить «${esc(e.title)}»">${ic.edit}</button><button class="btn sm ghost danger" data-dele="${e.id}" aria-label="Удалить мероприятие «${esc(e.title)}»">${ic.trash}</button>` : ''}</div>
    </div></article>`;
}

async function pageEvents(params) {
  const country = C.valid(params.get('country'));
  const city = params.get('city') || '';
  const past = params.get('past') === '1';
  const major = params.get('major') === '1';
  const type = TYPES[params.get('type')] ? params.get('type') : '';
  let events;
  try {
    ({ events } = await api('/events'));
  } catch (err) {
    view().innerHTML = `<div class="narrow"><div class="empty" role="alert"><h2>Не удалось загрузить мероприятия</h2><p>${esc(err.message)}</p><button class="btn" id="evRetry">Повторить</button></div></div>`;
    $('#evRetry').onclick = () => route();
    return;
  }
  const today = todayLocal();
  // в архив мероприятие уходит после последней (возможной) даты
  const when = events.filter((e) => (past ? e.lastDate < today : e.lastDate >= today));
  const cities = country ? [...new Set(when.filter((e) => e.country === country).map((e) => e.city).filter(Boolean))] : [];
  let list = when.filter((e) => (!country || e.country === country) && (!city || e.city === city) && (!major || e.major) && (!type || e.type === type));
  if (past) list = list.reverse();
  const types = [...new Set(when.map((e) => e.type))];
  // ссылка сохраняет все фильтры, кроме явно изменённых
  const qs = (o) => {
    const v = { country, city, past, major, type, ...o };
    const q = new URLSearchParams();
    if (v.country) q.set('country', v.country);
    if (v.country && v.city) q.set('city', v.city);
    if (v.past) q.set('past', '1');
    if (v.major) q.set('major', '1');
    if (v.type) q.set('type', v.type);
    const str = q.toString();
    return '#/events' + (str ? '?' + str : '');
  };
  const filtersText = [past ? 'прошедшие' : 'предстоящие', type ? TYPES[type].toLowerCase() : '', major ? 'только крупные фестивали' : '', country ? (city || C.name(country)) : 'весь мир'].filter(Boolean).join(', ');
  const emptyActions = [
    type ? `<a class="btn sm" href="${qs({ type: '' })}">Все типы</a>` : '',
    major ? `<a class="btn sm" href="${qs({ major: false })}">Показать все мероприятия</a>` : '',
    country ? `<a class="btn sm" href="${qs({ country: '', city: '' })}">Показать по всему миру</a>` : '',
    past ? `<a class="btn sm" href="${qs({ past: false })}">Предстоящие</a>` : `<a class="btn sm" href="${qs({ past: true })}">Открыть архив</a>`,
    '<button class="btn sm primary" data-ne2>Предложить мероприятие</button>',
  ].filter(Boolean).join('');
  view().innerHTML = `<div class="page-head"><div><h1>Мероприятия</h1><p class="muted">Фестивали, баттлы, съёмки, сходки и мастер-классы. Добавляют участники и организаторы</p></div>
    <div class="head-acts"><button class="btn primary" id="ne">${ic.plus}<span>Предложить<span class="hide-xs"> мероприятие</span></span></button><a class="btn" href="#/places">${ic.pin}<span>Локации<span class="hide-xs"> для съёмок</span></span></a></div></div>
    <div class="filters">${textTabs('Когда', [[qs({ past: false }), 'Предстоящие', !past], [qs({ past: true }), 'Прошедшие', past]])}</div>
    <div class="fbar" role="group" aria-label="Фильтры">
      ${types.length > 1 || type ? navSelect('Тип', [[qs({ type: '' }), 'Все типы', !type], ...Object.entries(TYPES).filter(([k]) => types.includes(k) || k === type).map(([k, v]) => [qs({ type: k }), v, k === type])]) : ''}
      ${countrySelect(events.map((e) => e.country), country, (c) => qs({ country: c, city: '' }))}
      ${cities.length > 1 ? navSelect('Город', [[qs({ city: '' }), 'Все города', !city], ...cities.map((c) => [qs({ city: c }), c, c === city])]) : ''}
      <a class="chip ${major ? 'on' : ''}" href="${qs({ major: !major })}"${major ? ' aria-current="true"' : ''}>${ic.star}Крупные фестивали</a></div>
    <p class="small muted ev-count" role="status">${list.length ? `Показано ${list.length} ${plural(list.length, 'мероприятие', 'мероприятия', 'мероприятий')}: ${filtersText}` : ''}</p>
    <div class="afisha">${list.map((e) => eventPoster(e, today)).join('') || `<div class="empty ev-empty"><h2>${past ? 'В архиве таких мероприятий нет' : 'Ближайших мероприятий пока нет'}</h2>
        <p>Фильтры: ${esc(filtersText)}. Измените фильтры или предложите мероприятие, о котором знаете.</p><div class="row-acts">${emptyActions}</div></div>`}</div>`;
  $('[data-ne2]')?.addEventListener('click', () => requireAuth(() => openEventForm()));
  $('#ne').onclick = () => requireAuth(() => openEventForm());
  bindEventActions(view(), events);
  const op = events.find((x) => x.id === params.get('open'));
  if (op) openResults(op, !!state.me && (state.me.id === op.authorId || isMod(state.me)));
}

// Страница мероприятия: когда, где, расписание, регламент, условия участия, запись
async function pageEvent(id) {
  let e;
  try { ({ event: e } = await api('/events/' + id)); }
  catch (err) { if (!isGone(err)) throw err; view().innerHTML = `<div class="narrow"><div class="empty"><h2>Мероприятие не найдено</h2><p>${esc(err.message)}</p><a class="btn" href="#/events">Все мероприятия</a></div></div>`; return; }
  const today = todayLocal(), st = eventStatus(e, today);
  const own = state.me && (state.me.id === e.authorId || isMod(state.me));
  const where = [e.place, e.city, C.name(e.country)].filter(Boolean).join(', ');
  const tm = timeText(e);
  const byDay = e.schedule.some((x) => x.day);
  const sched = e.schedule.map((x) => `<li><span class="num">${esc(x.time || '—')}</span><span>${byDay && x.day ? `<small class="muted">${esc(shortDate(x.day))}</small>` : ''}${esc(x.title)}</span></li>`).join('');
  const waits = eventWaits(e, st), soon = (w) => waits.includes(w), none = '<dd class="is-none">Пока не объявлено</dd>';
  const stateFact = (name, dict, value, url, action, waiting) => (!value ? (waiting ? `<div><dt>${name}</dt>${none}</div>` : '')
    : `<div><dt>${name}</dt><dd>${dict[value]}${value === 'open' && url && !st.past ? `<small><a class="link" href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">${action}: ${esc(CGUrls.displayHost(url))}</a></small>` : ''}</dd></div>`);
  view().innerHTML = `<div class="narrow ev-page"><a class="btn ghost sm ev-back" href="#/events">${ic.back}Все мероприятия</a>
    ${e.cover ? `<img class="ev-hero" src="${esc(e.cover)}" alt="Обложка: ${esc(e.title)}">` : ''}
    ${eventStub(e, st)}
    <h1>${esc(e.title)}</h1>
    ${e.major ? '<p class="ev-pills"><span class="pill major-pill">Крупный фестиваль</span></p>' : ''}
    <dl class="ev-facts">
      <div><dt>${ic.calendar}Когда</dt><dd>${esc(whenText(e))}${e.dateMode === 'options' ? '<small>Организатор выберет одну из дат и сообщит</small>' : ''}</dd></div>
      ${tm ? `<div><dt>${ic.clock}Время</dt><dd>${esc(tm)}<small>Местное время площадки</small></dd></div>` : soon('время') ? `<div><dt>${ic.clock}Время</dt>${none}</div>` : ''}
      ${where ? `<div><dt>${ic.pin}Где</dt><dd>${flag(e.country) ? flag(e.country) + ' ' : ''}${esc(where)}</dd></div>` : ''}
      <div><dt>${ic.users}Участники</dt><dd><span data-seats="${e.id}">${e.capacity ? seatsText(e) : `Записались ${e.goingCount}`}</span>${e.capacity ? '' : '<small>Без лимита мест</small>'}</dd></div>
      ${stateFact(ic.form + 'Заявки на участие', APPLY, e.apply, e.applyUrl, 'Подать заявку', soon('заявки'))}
      ${stateFact(ic.ticket + 'Билеты', TICKETS, e.tickets, e.ticketsUrl, 'Купить билет', soon('билеты'))}
      ${soon('расписание') ? `<div><dt>${ic.calendar}Расписание</dt>${none}</div>` : ''}
    </dl>
    <div class="acts" style="margin:14px 0 20px">${goBtn(e, st)}${watchBtn(e, st)}
      ${st.past || st.off ? '' : `<button class="btn sm ghost" data-ics="${e.id}">${ic.calendar}В календарь</button>`}
      ${e.link ? `<a class="btn sm ghost" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer nofollow">${ic.link}Сайт мероприятия</a>` : ''}
      ${st.past || e.resultsCount ? `<button class="btn sm" data-results="${e.id}">${ic.trophy}Итоги${e.resultsCount ? ' · ' + e.resultsCount : ''}</button>` : ''}
      <button class="btn sm ghost" id="evShare">${ic.share}Поделиться</button>
      ${own ? `<button class="btn sm ghost" data-edite="${e.id}">${ic.edit}Изменить</button><button class="btn sm ghost danger" data-dele="${e.id}">${ic.trash}Удалить</button>` : ''}</div>
    ${own && e.watchCount && waits.length ? `<p class="notice">${e.watchCount} ${plural(e.watchCount, 'человек ждёт', 'человека ждут', 'человек ждут')} новостей. Откроете заявки или билеты, добавите время или расписание — нажмите «Изменить» и отметьте это, уведомления уйдут сами.</p>` : ''}
    ${e.status === 'cancelled' ? '<p class="notice">Организатор отменил мероприятие.</p>' : e.status === 'postponed' ? '<p class="notice">Организатор перенёс мероприятие. Новая дата появится здесь.</p>' : ''}
    ${e.note ? `<section class="ev-sec"><h2 class="h4">О мероприятии</h2><p>${linkifyNote(e.note)}</p></section>` : ''}
    ${e.schedule.length ? `<section class="ev-sec"><h2 class="h4">Расписание${e.rulesMode === 'preliminary' ? ' <span class="pill">предварительное</span>' : ''}</h2><ol class="ev-sched">${sched}</ol></section>` : ''}
    ${e.conditions ? `<section class="ev-sec"><h2 class="h4">Условия участия</h2><p style="white-space:pre-wrap">${linkifyNote(e.conditions)}</p></section>` : ''}
    <section class="ev-sec"><h2 class="h4">Регламент</h2><p><b>${RULES[e.rulesMode][0]}.</b> ${RULES[e.rulesMode][1]}</p>
      ${e.rulesUrl ? `<p><a class="link" href="${esc(e.rulesUrl)}" target="_blank" rel="noopener noreferrer nofollow">${ic.link}Подробные правила — ${esc(CGUrls.displayHost(e.rulesUrl))}</a></p>` : ''}</section>
    <p class="small muted ev-src">${e.link ? `Источник: сайт организатора, ${esc(CGUrls.displayHost(e.link))}` : 'Источник: участник Cosplaygram'}${e.author ? `, добавил(а) <a class="link" href="#/u/${encodeURIComponent(e.author)}">@${esc(e.author)}</a>` : ''}. Билеты и последние изменения уточняйте у организатора.</p></div>`;
  bindEventActions(view(), [e], () => route());
  $('#evShare').onclick = () => share(`#/events/${e.id}`, e.title);
  document.title = `${e.title} — Cosplaygram`;
}

async function openResults(e, canEdit) {
  const o = openOverlay(sheet('Итоги', `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px"><p class="muted"><b style="color:var(--ink)">${esc(e.title)}</b> · ${+e.date.slice(8)} ${MONTHS[+e.date.slice(5, 7) - 1]} ${e.date.slice(0, 4)}</p>
      <button class="btn sm" id="rsSh">${ic.share}Поделиться</button></div>
    <div id="rsL"><div class="skel" style="height:80px"></div></div>
    ${canEdit ? `<form class="form" id="rsF" style="margin-top:16px"><h3>Добавить победителя</h3>
      <div class="row"><div class="field"><label for="rs-n">Номинация</label><input class="input" id="rs-n" name="nomination" required maxlength="100" list="rsNoms" placeholder="Лучшая схожесть"><datalist id="rsNoms"></datalist></div>
        <div class="field"><label for="rs-p">Место</label><select class="input" id="rs-p" name="place">${PLACES.map((x) => `<option>${x}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label for="rs-w">Участник</label><input class="input" id="rs-w" name="who" required maxlength="80" autocapitalize="none" placeholder="@ник на Cosplaygram или имя"></div>
        <div class="field"><label for="rs-l">Instagram</label><input class="input" id="rs-l" name="link" maxlength="200" autocapitalize="none" placeholder="Необязательно"></div></div>
      <p class="hint">Если указать @ник участника Cosplaygram, победа появится у него в профиле в «Достижениях».</p>
      <p class="error" id="rsE" role="alert" hidden></p><button class="btn primary">Добавить</button></form>` : ''}`));
  const draw = (results) => {
    const noms = [...new Set(results.map((r) => r.nomination))];
    $('#rsL', o).innerHTML = noms.length ? noms.map((n) => `<div class="res-nom"><h3>${esc(n)}</h3>${results.filter((r) => r.nomination === n).map((r) => `<div class="res-row"><span class="pl">${esc(r.place || '—')}</span>
      <span class="nm">${r.user ? `<a href="${userLink(r.user)}">${esc(r.user.name)}${vmark(r.user)}</a> <span class="muted small">@${esc(r.user.username)}</span>` : esc(r.name)}</span>
      ${r.link ? `<a class="iconbtn" href="${esc(r.link)}" target="_blank" rel="noopener" aria-label="Instagram">${ic.link}</a>` : ''}
      ${canEdit ? `<button class="iconbtn" data-drs="${r.id}" aria-label="Удалить">${ic.trash}</button>` : ''}</div>`).join('')}</div>`).join('')
      : `<div class="empty" style="padding:18px 0"><p>${canEdit ? 'Итогов пока нет. Добавьте победителей по номинациям.' : 'Организатор ещё не добавил итоги.'}</p></div>`;
    const dl = $('#rsNoms', o); if (dl) dl.innerHTML = noms.map((n) => `<option value="${esc(n)}">`).join('');
    $$('[data-drs]', o).forEach((b) => (b.onclick = async () => draw((await api('/results/' + b.dataset.drs, { method: 'DELETE' })).results)));
  };
  $('#rsSh', o).onclick = () => share(`#/events/${e.id}`, `${e.title} — итоги`);
  draw((await api(`/events/${e.id}/results`)).results);
  $('#rsF', o)?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, err = $('#rsE', o);
    err.hidden = true;
    try {
      draw((await api(`/events/${e.id}/results`, { body: Object.fromEntries(new FormData(f)) })).results);
      f.who.value = ''; f.link.value = ''; f.who.focus();
      toast('Добавлено');
    } catch (x) { showErr(err, x.message); }
  });
}
// Форма мероприятия — одна для создания и редактирования (e — мероприятие для правки)
function openEventForm(e = null) {
  const edit = !!e;
  const v = e || { dateMode: 'exact', rulesMode: 'fixed', status: '', schedule: [], dateOptions: [], type: 'festival' };
  const min = edit ? '' : `min="${todayLocal()}"`;
  const opts = edit && v.dateMode === 'options' ? [v.date, ...v.dateOptions] : ['', ''];
  const durH = v.durationMin ? Math.floor(v.durationMin / 60) : '', durM = v.durationMin ? v.durationMin % 60 : '';
  const schedRow = (x = {}, i = 0) => `<div class="sched-row"><input class="input num" type="time" data-st="time" value="${esc(x.time || '')}" aria-label="Время пункта ${i + 1}">
    <input class="input" data-st="title" maxlength="140" value="${esc(x.title || '')}" placeholder="Что происходит" aria-label="Пункт расписания ${i + 1}">
    <button type="button" class="iconbtn" data-rmsched aria-label="Убрать пункт">${ic.close}</button></div>`;
  const o = openOverlay(sheet(edit ? 'Изменить мероприятие' : 'Новое мероприятие', `<form class="form" id="neF" novalidate>
    <div class="field"><label for="ne-t">Название</label><input class="input" id="ne-t" name="title" required maxlength="120" value="${esc(v.title || '')}"></div>
    <div class="field"><span class="label" id="neCvT">Обложка афиши <span class="muted">(необязательно)</span></span>
      <div class="ev-cv" id="neCv" ${v.cover ? '' : 'hidden'}>${v.cover ? `<img src="${esc(v.cover)}" alt="Текущая обложка">` : ''}</div>
      <div class="row-acts"><button type="button" class="btn sm" id="neCvB" aria-describedby="neCvT">${ic.image}<span>${v.cover ? 'Заменить картинку' : 'Выбрать картинку'}</span></button>
        <button type="button" class="btn sm ghost" id="neCvX" ${v.cover ? '' : 'hidden'}>Убрать</button><input type="file" id="neCvF" accept="image/*" hidden></div>
      <span class="hint">Лучше горизонтальная, 16:9. Без обложки на афише останутся дата и название</span></div>
    <div class="field"><label for="ne-ty">Тип</label><select class="input" id="ne-ty" name="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>

    <fieldset class="field ne-group"><legend class="label">Даты</legend>
      <div class="seg" role="radiogroup" aria-label="Как указать даты">${[['exact', 'Точная дата'], ['range', 'Несколько дней подряд'], ['options', 'Варианты дат']].map(([k, t]) => `<label><input type="radio" name="dateMode" value="${k}" ${v.dateMode === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <div class="row" data-dm="exact range"><div class="field"><label for="ne-d" data-dlabel>Дата</label><input class="input" id="ne-d" type="date" name="date" ${min} value="${v.dateMode !== 'options' ? esc(v.date || '') : ''}"></div>
        <div class="field" data-dm="range"><label for="ne-de">По</label><input class="input" id="ne-de" type="date" name="dateEnd" ${min} value="${esc(v.dateEnd || '')}"></div></div>
      <div data-dm="options"><p class="hint">Организатор ещё выбирает: укажите 2–6 возможных дат. Участники увидят «Одна из дат».</p>
        <div id="neOpts" class="ne-opts">${opts.map((d, i) => `<input class="input" type="date" data-opt ${min} value="${esc(d || '')}" aria-label="Возможная дата ${i + 1}">`).join('')}</div>
        <button type="button" class="btn sm ghost" id="neAddOpt">${ic.plus}Ещё дата</button></div>
    </fieldset>

    <fieldset class="field ne-group"><legend class="label">Время <span class="muted">(необязательно, местное время площадки)</span></legend>
      <div class="row"><div class="field"><label for="ne-st">Начало</label><input class="input num" id="ne-st" type="time" name="startTime" value="${esc(v.startTime || '')}"></div>
        <div class="field"><label for="ne-et">Окончание</label><input class="input num" id="ne-et" type="time" name="endTime" value="${esc(v.endTime || '')}"></div></div>
      <div class="row" id="neDurRow"><div class="field"><label for="ne-dh">Или продолжительность, ч</label><input class="input num" id="ne-dh" type="number" min="0" max="336" inputmode="numeric" name="durH" value="${durH}"></div>
        <div class="field"><label for="ne-dmn">мин</label><input class="input num" id="ne-dmn" type="number" min="0" max="59" step="5" inputmode="numeric" name="durM" value="${durM}"></div></div>
    </fieldset>

    <div class="row"><div class="field"><label for="ne-co">Страна</label><select class="input" id="ne-co" name="country">${countryOptions(edit ? v.country || '' : state.me?.country || '', 'Онлайн или не указана')}</select></div>
      <div class="field"><label for="ne-c">Город</label><input class="input" id="ne-c" name="city" value="${esc(edit ? v.city || '' : state.me?.city || '')}" maxlength="40"></div></div>
    <div class="field"><label for="ne-p">Место</label><input class="input" id="ne-p" name="place" maxlength="120" placeholder="Площадка или адрес" value="${esc(v.place || '')}"></div>
    <div class="field"><label for="ne-n">Коротко о мероприятии</label><textarea class="input" id="ne-n" name="note" maxlength="300" placeholder="Что будет, для кого">${esc(v.note || '')}</textarea></div>

    <fieldset class="field ne-group"><legend class="label">Расписание <span class="muted">(необязательно)</span></legend>
      <div id="neSched">${v.schedule.map(schedRow).join('')}</div>
      <button type="button" class="btn sm ghost" id="neAddSched">${ic.plus}Пункт расписания</button></fieldset>

    <fieldset class="field ne-group"><legend class="label">Заявки и билеты</legend>
      ${[['apply', 'Заявки на участие', APPLY, 'Ссылка на заявку'], ['tickets', 'Билеты', TICKETS, 'Ссылка на билеты']].map(([k, t, dict, l]) => `<div class="row"><div class="field"><label for="ne-${k}">${t}</label><select class="input" id="ne-${k}" name="${k}">${Object.entries(dict).map(([x, n]) => `<option value="${x}" ${x === (v[k] || '') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="field" data-stlink="${k}"><label for="ne-${k}u">${l}</label><input class="input" id="ne-${k}u" name="${k}Url" type="url" inputmode="url" placeholder="https://" value="${esc(v[k + 'Url'] || '')}"></div></div>`).join('')}
      <span class="hint">Отметите «Открыты» или «В продаже» — все, кто нажал «Сообщить, когда откроют», получат уведомление</span></fieldset>

    <div class="field"><label for="ne-cond">Условия участия <span class="muted">(необязательно)</span></label><textarea class="input" id="ne-cond" name="conditions" maxlength="1500" placeholder="Взнос, возраст, требования к костюму, что взять с собой">${esc(v.conditions || '')}</textarea></div>
    <div class="row"><div class="field"><label for="ne-ru">Регламент</label><select class="input" id="ne-ru" name="rulesMode">${Object.entries(RULES).map(([k, [t]]) => `<option value="${k}" ${k === v.rulesMode ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label for="ne-cap">Лимит участников</label><input class="input num" id="ne-cap" type="number" min="1" max="100000" inputmode="numeric" name="capacity" placeholder="Без лимита" value="${v.capacity || ''}"></div></div>
    <div class="field"><label for="ne-rl">Ссылка на подробные правила <span class="muted">(необязательно)</span></label><input class="input" id="ne-rl" name="rulesUrl" type="url" inputmode="url" placeholder="https://" value="${esc(v.rulesUrl || '')}"></div>
    <div class="field"><label for="ne-l">Сайт мероприятия или страница организатора <span class="muted">(необязательно)</span></label><input class="input" id="ne-l" name="link" type="url" inputmode="url" placeholder="https://" value="${esc(v.link || '')}"></div>
    <div class="field"><label for="ne-sts">Статус</label><select class="input" id="ne-sts" name="status">${Object.entries(EV_STATUS).map(([k, t]) => `<option value="${k}" ${k === v.status ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span class="hint">Относится к кнопке «Пойду»: «Регистрация закрыта» и «Отменено» не дают нажать её новым участникам. Уже записавшиеся остаются.</span></div>
    ${isMod(state.me) ? `<label class="check"><input type="checkbox" name="major" value="1" ${v.major ? 'checked' : ''}> Крупный фестиваль</label>` : ''}
    <p class="error" id="neE" role="alert" hidden></p><button class="btn primary lg block" id="neB">${edit ? 'Сохранить изменения' : 'Добавить мероприятие'}</button></form>`));
  const f = $('#neF', o), err = $('#neE', o);
  const showMode = () => {
    const m = f.dateMode.value;
    $$('[data-dm]', o).forEach((x) => (x.hidden = !x.dataset.dm.split(' ').includes(m)));
    $('[data-dlabel]', o).textContent = m === 'range' ? 'С' : 'Дата';
  };
  $$('[name=dateMode]', o).forEach((r) => (r.onchange = showMode));
  showMode();
  // продолжительность нужна, только если не указано окончание
  const syncDur = () => { $('#neDurRow', o).hidden = !!f.endTime.value; };
  f.endTime.oninput = syncDur; syncDur();
  // ссылка нужна, когда заявки или билеты уже открыты или вот-вот откроются
  const syncLinks = () => $$('[data-stlink]', o).forEach((x) => { x.hidden = !['soon', 'open'].includes(f[x.dataset.stlink].value); });
  f.apply.onchange = f.tickets.onchange = syncLinks; syncLinks();
  const forget = edit ? () => {} : S.keepForm(f, 'event', { lost: 'Обложку, программу и варианты дат добавьте заново.' });
  $('#neAddOpt', o).onclick = () => {
    if ($$('[data-opt]', o).length >= 6) return toast('Не больше 6 вариантов');
    $('#neOpts', o).insertAdjacentHTML('beforeend', `<input class="input" type="date" data-opt ${min} aria-label="Возможная дата">`);
  };
  $('#neAddSched', o).onclick = () => {
    if ($$('.sched-row', o).length >= 30) return toast('Не больше 30 пунктов');
    $('#neSched', o).insertAdjacentHTML('beforeend', schedRow({}, $$('.sched-row', o).length));
    $('#neSched .sched-row:last-child [data-st=time]', o).focus();
  };
  $('#neSched', o).onclick = (ev) => { if (ev.target.closest('[data-rmsched]')) ev.target.closest('.sched-row').remove(); };
  // обложка: новая картинка уходит на сервер вместе с формой; «Убрать» снимает уже сохранённую
  let cover = '', coverRemove = false;
  $('#neCvB', o).onclick = () => $('#neCvF', o).click();
  $('#neCvF', o).onchange = async (ev) => {
    try {
      cover = await readImage(ev.target.files[0], 1600);
      coverRemove = false;
      $('#neCv', o).innerHTML = `<img src="${cover}" alt="Выбранная обложка">`;
      $('#neCv', o).hidden = false; $('#neCvX', o).hidden = false;
      $('#neCvB span', o).textContent = 'Заменить картинку';
    } catch (x) { toast(x.message); }
    ev.target.value = '';
  };
  $('#neCvX', o).onclick = () => {
    cover = ''; coverRemove = true;
    $('#neCv', o).innerHTML = ''; $('#neCv', o).hidden = true; $('#neCvX', o).hidden = true;
    $('#neCvB span', o).textContent = 'Выбрать картинку';
    $('#neCvB', o).focus();
  };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    err.hidden = true;
    const fail = (m) => { showErr(err, m); err.scrollIntoView({ block: 'nearest' }); };
    const fd = Object.fromEntries(new FormData(f));
    const body = { ...fd, dateOptions: $$('[data-opt]', o).map((x) => x.value).filter(Boolean),
      schedule: $$('.sched-row', o).map((r) => ({ time: $('[data-st=time]', r).value, title: $('[data-st=title]', r).value.trim() })).filter((x) => x.title),
      durationMin: fd.endTime ? 0 : (+fd.durH || 0) * 60 + (+fd.durM || 0), major: !!fd.major };
    delete body.durH; delete body.durM;
    if (cover) body.cover = cover; else if (coverRemove && edit) body.coverRemove = true;
    // проверки до отправки — те же, что на сервере, чтобы ошибка была видна сразу
    if (!body.title.trim()) return fail('Укажите название');
    if (body.dateMode === 'options' && body.dateOptions.length < 2) return fail('Укажите хотя бы две возможные даты');
    if (body.dateMode !== 'options' && !body.date) return fail('Укажите дату');
    if (body.dateMode === 'range' && (!body.dateEnd || body.dateEnd <= body.date)) return fail('Дата окончания должна быть позже даты начала');
    if (!edit && (body.dateMode === 'options' ? body.dateOptions.every((d) => d < todayLocal()) : body.date < todayLocal())) return fail('Дата уже прошла. Выберите сегодняшнюю или будущую');
    if (body.endTime && !body.startTime) return fail('Укажите и время начала');
    if (body.startTime && body.endTime && body.endTime <= body.startTime && body.dateMode !== 'range') return fail('Время окончания должно быть позже начала');
    for (const k of ['link', 'rulesUrl', 'applyUrl', 'ticketsUrl']) if (body[k] && !/^https?:\/\//.test(body[k])) body[k] = 'https://' + body[k];
    const btn = $('#neB', o);
    btn.disabled = true;
    try {
      const r = edit ? await api('/events/' + e.id, { method: 'PUT', body }) : await api('/events', { body });
      forget();
      closeOverlay({ silent: true });
      toast(edit ? 'Изменения сохранены' : 'Мероприятие добавлено');
      if (edit) route(); else location.hash = '#/events/' + r.id;
    } catch (x) { btn.disabled = false; fail(x.message); }
  };
}

function openOrder(u, services, serviceId) {
  if (state.me?.id === u.id) return;
  const sel = services.find((x) => x.id === serviceId);
  const o = openOverlay(sheet('Заявка мастеру', `<p class="muted" style="margin-bottom:12px">Мастер: <b style="color:var(--ink)">${esc(u.name)}</b> @${esc(u.username)}. Он увидит заявку и ответит в «Заказах».</p>
    <form class="form" id="ordF">
      ${services.length ? `<div class="field"><label for="or-s">Услуга</label><select class="input" id="or-s" name="serviceId"><option value="">Другое</option>${services.map((x) => `<option value="${x.id}" ${x.id === serviceId ? 'selected' : ''}>${esc(x.title)} — ${priceText(x)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="or-t">Что нужно сделать</label><input class="input" id="or-t" name="title" required maxlength="120" value="${esc(sel?.title || '')}" placeholder="Парик Фрирен под мой размер"></div>
      <div class="field"><label for="or-d">Подробности</label><textarea class="input" id="or-d" name="details" maxlength="2000" placeholder="Персонаж, размеры, референсы, к какому фесту"></textarea></div>
      <div class="row"><div class="field"><label for="or-b">Бюджет</label><input class="input" id="or-b" name="budget" maxlength="60" placeholder="Например, 30 000 ₸"></div>
        <div class="field"><label for="or-dl">Нужно к</label><input class="input" id="or-dl" name="deadline" type="date" min="${todayLocal()}"></div></div>
      <p class="error" id="orE" role="alert" hidden></p><button class="btn primary lg block">Отправить заявку</button></form>`));
  $('#or-s', o)?.addEventListener('change', (e) => { const x = services.find((y) => y.id === e.target.value); if (x && !$('#or-t', o).value) $('#or-t', o).value = x.title; });
  const forget = S.keepForm($('#ordF', o), 'order:' + u.username);
  $('#ordF', o).onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/users/${encodeURIComponent(u.username)}/orders`, { body: Object.fromEntries(new FormData(e.target)) });
      forget();
      closeOverlay({ silent: true }); toast('Заявка отправлена мастеру'); location.hash = '#/orders?t=out';
    } catch (err) { showErr($('#orE', o), err.message); }
  };
}
const OST = { new: 'Новая заявка', accepted: 'В работе', declined: 'Отклонён', done: 'Выполнен', cancelled: 'Отменён' };
const ACTIVE_ORDER = ['new', 'accepted'];
const dmy = (iso) => iso.split('-').reverse().join('.');
// Срок словами: «через 5 дней», «сегодня», «просрочен на 2 дня» — только пока заказ не завершён
function dueText(iso, active) {
  if (!iso) return '';
  if (!active) return dmy(iso);
  const days = Math.round((Date.parse(iso) - Date.parse(todayLocal())) / 864e5);
  if (days < 0) return `${dmy(iso)} — <b class="due-late">просрочен на ${-days} ${plural(-days, 'день', 'дня', 'дней')}</b>`;
  if (days === 0) return `${dmy(iso)} — <b class="due-soon">сегодня</b>`;
  return `${dmy(iso)} — ${days <= 3 ? `<b class="due-soon">через ${days} ${plural(days, 'день', 'дня', 'дней')}</b>` : `через ${days} ${plural(days, 'день', 'дня', 'дней')}`}`;
}
// Шкала статуса: заявка → в работе → выполнен (отказ и отмена — отдельной пометкой)
function orderSteps(o) {
  if (o.status === 'declined' || o.status === 'cancelled') return `<p class="ord-stop small">${o.status === 'declined' ? 'Мастер отклонил заявку' : 'Заказ отменён'} · ${ago(o.updatedAt)}</p>`;
  const steps = [['new', 'Заявка', o.createdAt], ['accepted', 'В работе', o.acceptedAt], ['done', 'Выполнен', o.doneAt]];
  const cur = steps.findIndex(([k]) => k === o.status);
  return `<ol class="ord-steps" aria-label="Статус: ${OST[o.status]}">${steps.map(([, t, at], i) => `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"${i === cur ? ' aria-current="step"' : ''}><span>${t}</span>${at && i <= cur ? `<small>${new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</small>` : ''}</li>`).join('')}</ol>`;
}
async function pageOrders(params) {
  const { incoming, outgoing } = await api('/orders');
  const tab = params.get('t') || (incoming.length || !outgoing.length ? 'in' : 'out');
  const show = params.get('s') === 'closed' ? 'closed' : 'active';
  const all = tab === 'in' ? incoming : outgoing;
  const list = all.filter((o) => (show === 'active' ? ACTIVE_ORDER.includes(o.status) : !ACTIVE_ORDER.includes(o.status)));
  const nActive = all.filter((o) => ACTIVE_ORDER.includes(o.status)).length;
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Заказы</h1><p class="muted">Заявки мастерам и от заказчиков</p></div>
      <a class="btn" href="#/people?kind=master&orders=1">${ic.users}Найти мастера</a></div>
    <div class="filters">${textTabs('Заказы', [['#/orders?t=in', `Мне заказали · ${incoming.length}`, tab === 'in'], ['#/orders?t=out', `Мои заказы · ${outgoing.length}`, tab === 'out']])}</div>
    <div class="chips" role="group" aria-label="Какие заказы" style="margin:10px 0"><a class="chip ${show === 'active' ? 'on' : ''}" href="#/orders?t=${tab}"${show === 'active' ? ' aria-current="true"' : ''}>Активные · ${nActive}</a><a class="chip ${show === 'closed' ? 'on' : ''}" href="#/orders?t=${tab}&s=closed"${show === 'closed' ? ' aria-current="true"' : ''}>Завершённые · ${all.length - nActive}</a></div>
    <div>${list.map((o) => {
      const other = tab === 'in' ? o.client : o.master;
      const active = ACTIVE_ORDER.includes(o.status);
      const acts = tab === 'in'
        ? (o.status === 'new' ? `<button class="btn sm primary" data-accept="${o.id}">Принять</button><button class="btn sm ghost" data-st="declined" data-id="${o.id}">Отклонить</button>` : o.status === 'accepted' ? `<button class="btn sm primary" data-st="done" data-id="${o.id}">${ic.check}Выполнен</button>` : '')
          + (active ? `<button class="btn sm ghost" data-due="${o.id}">${ic.calendar}${o.masterDeadline ? 'Изменить срок' : 'Назвать свой срок'}</button>` : '')
        : (active ? `<button class="btn sm ghost" data-st="cancelled" data-id="${o.id}">Отменить</button>` : '');
      const review = o.review ? `<div class="review">${stars(o.review.rating)}${o.review.text ? `<p>${esc(o.review.text)}</p>` : ''}<span class="muted small">${tab === 'in' ? 'Отзыв заказчика' : 'Ваш отзыв'}</span></div>` : '';
      return `<div class="ord"><div class="ord-h">${who(other, tab === 'in' ? 'заказчик' : 'мастер')}<span class="pill st-${o.status}">${OST[o.status]}</span></div>
        <h3>${esc(o.title)}</h3>${orderSteps(o)}${o.details ? `<p class="small" style="white-space:pre-wrap">${esc(o.details)}</p>` : ''}
        <dl class="ord-facts small">${o.budget ? `<div><dt>Бюджет</dt><dd>${esc(o.budget)}</dd></div>` : ''}
          ${o.deadline ? `<div><dt>Нужно к</dt><dd>${dueText(o.deadline, active && !o.masterDeadline)}</dd></div>` : ''}
          ${o.masterDeadline ? `<div><dt>Срок мастера</dt><dd>${dueText(o.masterDeadline, active)}</dd></div>` : ''}
          <div><dt>Создан</dt><dd>${ago(o.createdAt)}</dd></div></dl>
        <div class="acts">${acts}<a class="btn sm ghost" href="#/messages/${encodeURIComponent(other.username)}">${ic.mail}Написать</a></div>
        ${o.status === 'done' ? (review || (tab === 'out' ? `<form class="form rvF" data-id="${o.id}"><label class="label">Оцените работу мастера</label><div class="rate" role="radiogroup" aria-label="Оценка">${[1, 2, 3, 4, 5].map((i) => `<label><input type="radio" name="rating" value="${i}" ${i === 5 ? 'checked' : ''}><span>${ic.star}</span></label>`).join('')}</div>
            <textarea class="input" name="text" maxlength="1000" placeholder="Что понравилось, качество, сроки"></textarea><button class="btn primary sm" style="align-self:flex-start">Оставить отзыв</button></form>`
          : '<p class="small muted">Заказчик ещё не оставил отзыв.</p>')) : ''}</div>`;
    }).join('') || `<div class="empty"><h2>${show === 'closed' ? 'Завершённых заказов пока нет' : tab === 'in' ? 'Активных заявок нет' : 'Активных заказов нет'}</h2><p>${show === 'closed' ? 'Здесь будут выполненные, отменённые и отклонённые заказы с отзывами.' : tab === 'in' ? 'Включите «Принимаю заказы» в настройках и добавьте услуги с ценами.' : 'Найдите мастера с отметкой «Принимает заказы».'}</p>
      ${show === 'closed' ? '' : `<a class="btn" href="${tab === 'in' ? '#/settings' : '#/people?kind=master&orders=1'}">${tab === 'in' ? 'Настроить заказы' : 'Найти мастера'}</a>`}</div>`}</div></div>`;
  $$('[data-st]').forEach((b) => (b.onclick = async () => { try { await api(`/orders/${b.dataset.id}/status`, { body: { status: b.dataset.st } }); toast(b.dataset.st === 'done' ? 'Заказ выполнен — заказчик сможет оставить отзыв' : 'Готово'); route(); } catch (e) { toast(e.message); } }));
  // принять и (необязательно) назвать свой срок; изменить срок, пока заказ не завершён
  const dueSheet = (o, accept) => {
    const ov = openOverlay(sheet(accept ? 'Принять заказ' : 'Срок мастера', `<form class="form" id="dueF"><p class="muted">${esc(o.title)}${o.deadline ? ` · заказчику нужно к ${dmy(o.deadline)}` : ''}</p>
      <div class="field"><label for="due-d">${accept ? 'Ваш срок' : 'Новый срок'} <span class="muted">(необязательно)</span></label><input class="input" id="due-d" type="date" name="deadline" min="${todayLocal()}" value="${esc(o.masterDeadline || o.deadline || '')}">
        <span class="hint">Заказчик увидит срок в заказе${accept ? '' : ' и получит уведомление'}.</span></div>
      <p class="error" id="dueE" role="alert" hidden></p><button class="btn primary lg block">${accept ? 'Принять в работу' : 'Сохранить срок'}</button></form>`));
    $('#dueF', ov).onsubmit = async (e) => {
      e.preventDefault();
      const deadline = $('#due-d', ov).value;
      try {
        if (accept) await api(`/orders/${o.id}/status`, { body: { status: 'accepted', deadline } });
        else await api(`/orders/${o.id}/deadline`, { body: { deadline } });
        closeOverlay({ silent: true }); toast(accept ? 'Заказ в работе' : 'Срок сохранён'); route();
      } catch (x) { showErr($('#dueE', ov), x.message); }
    };
  };
  $$('[data-accept]').forEach((b) => (b.onclick = () => dueSheet(incoming.find((o) => o.id === b.dataset.accept), true)));
  $$('[data-due]').forEach((b) => (b.onclick = () => dueSheet(incoming.find((o) => o.id === b.dataset.due), false)));
  $$('.rvF').forEach((f) => (f.onsubmit = async (e) => { e.preventDefault(); try { await api(`/orders/${f.dataset.id}/review`, { body: Object.fromEntries(new FormData(f)) }); toast('Отзыв сохранён'); route(); } catch (x) { toast(x.message); } }));
}
function openAchievement() {
  const y = new Date().getFullYear();
  const o = openOverlay(sheet('Новое достижение', `<form class="form" id="achF">
    <div class="field"><label for="ac-k">Что это</label><select class="input" id="ac-k" name="kind">${Object.entries(ACH).map(([k, [, n]]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
    <div class="row"><div class="field"><label for="ac-e">Фестиваль или мероприятие</label><input class="input" id="ac-e" name="event" required maxlength="100" placeholder="Например, Flavi Fest"></div>
      <div class="field"><label for="ac-y">Год</label><input class="input" id="ac-y" name="year" inputmode="numeric" maxlength="4" value="${y}"></div></div>
    <div class="field"><label for="ac-t">Подробнее</label><input class="input" id="ac-t" name="title" maxlength="120" placeholder="2 место — лучшая схожесть"></div>
    <p class="error" id="acE" role="alert" hidden></p><button class="btn primary lg block">Добавить</button></form>`));
  $('#achF', o).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/me/achievements', { body: Object.fromEntries(new FormData(e.target)) }); closeOverlay({ silent: true }); toast('Достижение добавлено'); route(); }
    catch (err) { showErr($('#acE', o), err.message); }
  };
}

/* ================= настройки ================= */
// Удаление профиля: окно с объяснением последствий и подтверждением паролем (или ником, если пароля нет)
function openDeleteAccount(hasPassword) {
  const o = openOverlay(sheet('Удалить профиль', `<form class="form" id="delF" novalidate>
    <p>Профиль удалится навсегда вместе с публикациями, комментариями, сообщениями, заказами и загруженными фото. Восстановить его будет нельзя.</p>
    <p class="muted small">Если хотите сохранить копию, сначала скачайте свои данные. Резервные копии сайта хранятся до 14 дней, после этого данные исчезают и из них.</p>
    ${hasPassword
      ? `<div class="field"><label for="del-p">Пароль</label>${pwField('del-p', 'password', 'current-password', '')}</div>`
      : `<div class="field"><label for="del-c">Введите свой ник: ${nt('@' + state.me.username)}</label><input class="input" id="del-c" name="confirm" autocomplete="off" autocapitalize="none" required></div>`}
    <p class="error" id="delE" role="alert" hidden></p>
    <button class="btn danger-solid lg block" type="submit">Удалить профиль навсегда</button>
    <button class="btn ghost block" type="button" data-close>Отмена</button></form>`));
  bindEyes(o);
  $('#delF', o).onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('/me', { method: 'DELETE', body: Object.fromEntries(new FormData(e.target)) });
      state.me = null;
      closeOverlay({ silent: true });
      toast('Профиль удалён');
      location.hash = '#/';
      renderChrome();
      route();
    } catch (err) { showErr($('#delE', o), err.message); btn.disabled = false; }
  };
}

async function pageSettings() {
  const u = state.me;
  const t = themeOf(u);
  let avatar = null;
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Настройки</h1></div><a class="btn sm" href="${userLink(u)}">Мой профиль</a></div>
    <section class="section"><h2 style="margin-bottom:12px">Персонаж</h2>
      <div class="cur-char"><div inert>${charCard(t, true)}</div><div class="stack" style="gap:8px"><p class="muted">Сайт оформлен в стиле <b style="color:var(--ink)">${nt(charName(t))}</b>. Выбирать персонажа необязательно: без него остаётся стиль Cosplaygram.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" data-act="picker">${ic.palette}Выбор темы</button>${isBaseTheme(t.id) ? '' : '<button class="btn ghost" id="clrChar">Убрать персонажа</button>'}<button class="btn" data-act="mychar">${ic.plus}Свой персонаж</button></div>
        <p class="hint">Есть косплей на персонажа, которого нет в каталоге? Сделайте свою тему из фото — с вашими цветами и вашим фото на обложке.</p></div></div>
      <div class="ach-list" id="myThemes" style="margin-top:12px"></div></section>
    <section class="section"><h2 style="margin-bottom:12px">Профиль</h2>
      <form class="form" id="pf">
        <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><span id="avP">${ava(u, 84)}</span>
          <div class="stack" style="gap:6px"><label class="btn" for="avF" style="align-self:flex-start">${ic.image}${u.avatar ? 'Сменить фото' : 'Загрузить фото'}</label><input type="file" id="avF" accept="image/*" hidden>
          <span class="hint">Сохранится после нажатия «Сохранить».</span></div></div>
        <div class="field"><label for="s-n">Имя</label><input class="input" id="s-n" name="name" value="${esc(u.name)}" maxlength="60" autocomplete="given-name"></div>
        <div class="row"><div class="field"><label for="s-co">Страна</label><select class="input" id="s-co" name="country">${countryOptions(u.country)}</select></div>
          <div class="field"><label for="s-c">Город</label><input class="input" id="s-c" name="city" value="${esc(u.city)}" maxlength="40"></div></div>
        ${kindPick(u.kind || 'cosplayer', 's-kind')}
        <div class="field"><label for="s-s">Ваше лучшее качество</label><input class="input" id="s-s" name="specialty" value="${esc(u.specialty)}" maxlength="60" placeholder="Например, вигмейкинг">
          <p class="hint">Крафт, вигмейкинг, грим, сценическое выступление, макияж и т. д.</p></div>
        <div class="field"><label for="s-b">О себе</label><textarea class="input" id="s-b" name="bio" maxlength="300">${esc(u.bio)}</textarea></div>
        <fieldset class="socials-f"><legend class="label">Соцсети</legend><p class="hint" style="margin-bottom:8px">Ник или ссылка на профиль.</p>
          <div class="soc-grid">${Object.entries(SOCIAL).map(([k, [n]]) => `<div class="field"><label for="so-${k}">${n}</label><input class="input" id="so-${k}" name="so_${k}" value="${esc(u.socials?.[k] || '')}" maxlength="200" autocapitalize="none" spellcheck="false" placeholder="@ник"></div>`).join('')}</div></fieldset>
        <button class="btn primary" style="align-self:flex-start">Сохранить</button>
      </form></section>
    <section class="section" id="noSell" ${isSeller(u) ? 'hidden' : ''}><h2 style="margin-bottom:6px">Заказы</h2>
      <p class="muted">Принимать заказы и добавлять услуги с ценами могут мастера и фотографы. Если вы шьёте, делаете парики, реквизит или снимаете на заказ, выберите роль «Мастер» или «Фотограф» выше и нажмите «Сохранить».</p></section>
    <section class="section" id="sellSec" ${isSeller(u) ? '' : 'hidden'}><h2 style="margin-bottom:6px">Заказы</h2>
      <p class="muted" style="margin-bottom:10px">Шьёте, делаете парики, броню или фотосессии на заказ? Включите заказы и укажите цены — в профиле появится кнопка «Заказать».</p>
      <label class="check" style="margin-bottom:12px"><input type="checkbox" id="ordOpen" ${u.ordersOpen ? 'checked' : ''}> Принимаю заказы</label>
      <div class="ach-list" id="svL"></div>
      <form class="form" id="svF" style="margin-top:12px"><div class="row"><div class="field"><label for="sv-t">Услуга</label><input class="input" id="sv-t" name="title" required maxlength="80" placeholder="Парик с укладкой"></div>
        <div class="field"><label for="sv-p">Цена от</label><div style="display:flex;gap:6px"><input class="input" id="sv-p" name="price" inputmode="numeric" maxlength="12" placeholder="0 — договорная"><select class="input" name="currency" aria-label="Валюта" style="width:auto">${Object.entries(CUR).map(([k, v]) => `<option value="${k}" ${k === curFor(u.country) ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div></div>
        <div class="row"><div class="field"><label for="sv-d">Срок, дней</label><input class="input" id="sv-d" name="days" inputmode="numeric" maxlength="3"></div>
          <div class="field"><label for="sv-n">Примечание</label><input class="input" id="sv-n" name="note" maxlength="200" placeholder="Материалы мои / ваши"></div></div>
        <button class="btn" style="align-self:flex-start">${ic.plus}Добавить услугу</button></form></section>
    <section class="section" id="idSec" hidden><h2 style="margin-bottom:6px">Вход через Google и Telegram</h2>
      <p class="muted" style="margin-bottom:10px">Привяжите аккаунт — и входите в Cosplaygram одной кнопкой, без пароля.</p>
      <div class="ach-list" id="idL"></div><div class="social" id="idBox" hidden style="margin-top:12px"></div></section>
    <section class="section"><h2 style="margin-bottom:6px">Безопасность и приватность</h2>
      <p class="muted" style="margin-bottom:10px">Кто видит профиль и может писать, показывать ли город, заблокированные, жалобы, решения модераторов и сеансы входа.</p>
      <a class="btn" href="#/safety">${ic.shield}Открыть</a></section>
    <section class="section"><h2 style="margin-bottom:6px">Подписка</h2>
      <p class="muted" style="margin-bottom:10px">Сейчас: <b style="color:var(--ink)">${planOf(u).name}</b>. Про и Макс — значок у имени, статистика и больше заметности для мастеров.</p>
      <a class="btn" href="#/plans">Сравнить подписки</a></section>
    <section class="section"><h2 style="margin-bottom:6px">Почта</h2>
      <p class="muted" style="margin-bottom:10px">По почте и паролю можно входить в Cosplaygram. Другие участники её не видят.</p>
      <form class="form" id="emF"><div class="row"><div class="field"><label for="em-v">Почта</label><input class="input" id="em-v" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" required placeholder="name@mail.ru"></div></div>
        <p class="error" id="emE" role="alert" hidden></p>
        <button class="btn" style="align-self:flex-start">Сохранить почту</button></form></section>
    <section class="section"><h2 style="margin-bottom:12px" id="pwH">Пароль</h2>
      <form class="form" id="pw"><input type="text" name="username" value="${esc(u.username)}" autocomplete="username" hidden>
        <p class="hint" id="pwNo" hidden>Сейчас вы входите через Google или Telegram. Задайте пароль, чтобы входить и по почте или нику.</p>
        <div class="row"><div class="field" id="pwCur"><label for="pw-c">Текущий пароль</label>${pwField('pw-c', 'current', 'current-password', '')}</div>
          <div class="field"><label for="pw-n">Новый пароль</label>${pwField('pw-n', 'next', 'new-password', 'Не короче 8 символов')}</div></div>
        <button class="btn" style="align-self:flex-start">Сменить пароль</button></form></section>
    <section class="section"><h2 style="margin-bottom:6px">Язык</h2>
      <p class="muted" style="margin-bottom:10px">Сейчас: <b class="notranslate" translate="no" style="color:var(--ink)">${esc(CGLang.name(CGLang.current()))}</b>. Доступно ${CGLang.LANGS.length} языков, перевод автоматический.</p>
      <button class="btn" data-act="lang">${ic.globe}Выбрать язык</button></section>
    <section class="section"><h2 style="margin-bottom:6px">Приложение на телефоне</h2>
      <p class="muted" style="margin-bottom:10px">${isStandalone() ? 'Cosplaygram уже установлен на этом устройстве.' : 'Добавьте Cosplaygram на экран телефона — он будет открываться как обычное приложение.'}</p>
      ${isStandalone() ? '' : `<button class="btn" data-act="install">${ic.phone}Установить</button>`}</section>
    <section class="section" id="dataSec"><h2 style="margin-bottom:6px">Ваши данные</h2>
      <p class="muted" style="margin-bottom:10px">Что мы храним и кому передаём, описано в <a class="link" href="/privacy" target="_blank" rel="noopener">политике конфиденциальности</a>.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn" href="/api/me/export" download>Скачать мои данные</a>
        <button type="button" class="btn ghost danger" id="delMe">${ic.trash}Удалить профиль</button></div>
      <p class="muted" style="margin-top:12px">Документы: <a class="link" href="/terms" target="_blank" rel="noopener">правила пользования</a>, <a class="link" href="/rules" target="_blank" rel="noopener">правила сообщества</a>, <a class="link" href="/copyright" target="_blank" rel="noopener">жалобы на нарушение авторских прав</a>, <a class="link" href="/account-deletion" target="_blank" rel="noopener">удаление аккаунта и запросы о данных</a>, <a class="link" href="/support" target="_blank" rel="noopener">поддержка</a>, <a class="link" href="#/credits">авторы фото персонажей</a>.</p></section>
    <section class="section"><button class="btn ghost danger" data-act="logout">${ic.logout}Выйти из аккаунта</button></section></div>`;
  bindEyes(view());
  $('#clrChar')?.addEventListener('click', async () => { await clearCharacter(); route(); });
  // Мои персонажи
  const mineT = CG.THEMES.filter((x) => x.custom && x.mine && x.id !== 'my-preview');
  $('#myThemes').innerHTML = mineT.map((x) => `<div class="ach-item"><span class="tm-mini" style="${CG.styleAttr(x)}">${x.photo ? `<img src="${esc(x.photo)}" alt="">` : ''}</span>
    <span class="at"><b>${esc(x.name)}</b><span>${esc(x.from || CG.CATS[x.cat] || '')} · ${T_STATUS[x.status] || ''}</span></span>
    <span style="display:flex;gap:6px">${x.id === t.id ? '' : `<button class="btn sm" data-tuse="${x.id}">Включить</button>`}<button class="btn sm ghost" data-tedit="${x.id}">Изменить</button></span></div>`).join('');
  $$('[data-tuse]').forEach((b) => (b.onclick = async () => { await saveTheme(b.dataset.tuse); toast('Стиль включён'); route(); }));
  $$('[data-tedit]').forEach((b) => (b.onclick = () => openThemeMaker(CG.get(b.dataset.tedit))));
  // Привязанные способы входа
  Promise.all([getProviders(), api('/me/identities')]).then(([pv, r]) => {
    if (!r.needPassword) $('#pwCur')?.remove();
    if (!r.hasPassword) { $('#pwNo').hidden = false; $('#pwH').textContent = 'Задать пароль'; }
    else if (!r.needPassword) { $('#pwNo').hidden = false; $('#pwNo').textContent = 'Вы только что вошли через Google или Telegram, поэтому старый пароль не нужен.'; }
    // почту меняет только тот, кто знает пароль: на неё приходит ссылка для сброса
    if (r.needPassword && $('#emF .row')) {
      $('#emF .row').insertAdjacentHTML('beforeend', `<div class="field"><label for="em-p">Текущий пароль</label>${pwField('em-p', 'password', 'current-password', '')}</div>`);
      bindEyes($('#emF'));
    }
    $('#delMe').onclick = () => openDeleteAccount(r.hasPassword);
    if ($('#em-v') && !$('#em-v').value) $('#em-v').value = r.email || '';
    const linked = r.identities.map((x) => x.provider);
    const missing = Object.keys(PROV).filter((k) => pv[k] && !linked.includes(k));
    if (!linked.length && !missing.length) return;
    $('#idSec').hidden = false;
    $('#idL').innerHTML = r.identities.map((x) => `<div class="ach-item"><span class="at"><b>${PROV[x.provider] || esc(x.provider)} ✓</b><span>${esc(x.label || 'привязан')}</span></span>
      <button class="btn sm ghost" data-unl="${esc(x.provider)}">Отвязать</button></div>`).join('');
    $$('[data-unl]').forEach((b) => (b.onclick = confirmTwice(async () => {
      try { await api('/me/identities/' + b.dataset.unl, { method: 'DELETE' }); toast('Отвязано'); route(); } catch (e) { toast(e.message); }
    }, 'Нажмите ещё раз, чтобы отвязать')));
    if (missing.length) mountSocial($('#idBox'), { only: missing });
  }).catch(() => {});
  const drawSv = (list) => {
    $('#svL').innerHTML = list.map((x) => `<div class="ach-item"><span class="at"><b>${esc(x.title)}</b><span>${priceText(x)}${x.days ? ` · ${x.days} дн.` : ''}${x.note ? ' · ' + esc(x.note) : ''}</span></span><button class="iconbtn" data-dsv="${x.id}" aria-label="Удалить услугу">${ic.trash}</button></div>`).join('');
    $$('[data-dsv]').forEach((b) => (b.onclick = async () => drawSv((await api('/me/services/' + b.dataset.dsv, { method: 'DELETE' })).services)));
  };
  api('/users/' + encodeURIComponent(u.username)).then((r) => drawSv(r.services || [])).catch(() => {});
  $('#ordOpen').onchange = async (e) => { try { const { user } = await api('/me', { method: 'PATCH', body: { ordersOpen: e.target.checked } }); state.me = user; toast(e.target.checked ? 'Заказы включены' : 'Заказы выключены'); } catch (x) { toast(x.message); } };
  $('#svF').onsubmit = async (e) => {
    e.preventDefault();
    try { drawSv((await api('/me/services', { body: Object.fromEntries(new FormData(e.target)) })).services); e.target.reset(); toast('Услуга добавлена'); }
    catch (x) { toast(x.message); }
  };
  $('#avF').onchange = async (e) => {
    try {
      avatar = await readImage(e.target.files[0], 480);
      $('#avP').innerHTML = `<span class="ava" style="--s:84px"><img src="${avatar}" alt=""></span>`;
    } catch (err) { toast(err.message); }
  };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button.primary');
    b.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(e.target));
      body.socials = {};
      for (const k of Object.keys(body)) if (k.startsWith('so_')) { body.socials[k.slice(3)] = body[k]; delete body[k]; }
      if (avatar) body.avatar = avatar;
      const { user } = await api('/me', { method: 'PATCH', body });
      state.me = user;
      avatar = null;
      renderChrome();
      $('#sellSec').hidden = !isSeller(user);
      $('#noSell').hidden = isSeller(user);
      $('#ordOpen').checked = user.ordersOpen;
      toast('Профиль сохранён');
    } catch (err) { toast(err.message); }
    b.disabled = false;
  };
  $('#emF').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/me/email', { body: { email: $('#em-v').value.trim(), password: $('#em-p')?.value || '' } });
      $('#em-v').value = r.email;
      if ($('#em-p')) $('#em-p').value = '';
      $('#emE').hidden = true;
      toast('Почта сохранена — теперь можно входить по ней');
    } catch (err) { showErr($('#emE'), err.message); }
  };
  $('#pw').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/me/password', { body: Object.fromEntries(new FormData(e.target)) });
      e.target.reset();
      toast(r.endedSessions ? `Пароль изменён. Завершено других сеансов: ${r.endedSessions}` : 'Пароль изменён');
    } catch (err) { toast(err.message); }
  };
}

/* ================= модерация ================= */
async function pageAdmin() {
  if (!isMod(state.me)) { view().innerHTML = '<div class="empty"><h2>Раздел только для администрации</h2></div>'; return; }
  const dev = state.me.role === 'dev';
  const { stats } = await api('/admin/reports');
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Админ-панель</h1><p class="muted">Вы: ${ROLE_LABEL[state.me.role]}. Участники, галочки, жалобы и фото персонажей.</p></div></div>
    <div class="tiles-stats"><div><b class="num">${stats.users}</b><span class="small muted">участников</span></div><div><b class="num">${stats.posts}</b><span class="small muted">публикаций</span></div>
      <div><b class="num">${stats.threads}</b><span class="small muted">тем</span></div><div><b class="num">${stats.messages}</b><span class="small muted">сообщений в чате</span></div><div><b class="num">${stats.appeals}</b><span class="small muted">обжалований</span></div></div>
    ${dev ? `<section class="section"><h2 style="margin-bottom:6px">Подозрительные входы</h2><p class="muted small" style="margin-bottom:10px">Подбор паролей, входы администрации с новых устройств, сброс паролей. Хранится 30 дней.</p>
      <div class="list" id="secL"><div class="skel" style="height:60px"></div></div></section>
    <section class="section"><h2 style="margin-bottom:6px">Резервная копия</h2><p class="muted small" style="margin-bottom:10px">Профили, публикации, форум, мероприятия и заказы одним файлом. Без паролей, фото и личных переписок: полная копия базы каждую ночь сохраняется на сервере.</p>
      <button class="btn" type="button" id="bkGo">${ic.save}Скачать копию</button></section>` : ''}
    ${dev ? `<section class="section"><h2 style="margin-bottom:6px">Вход через Google и Telegram</h2>
      <p class="muted small" style="margin-bottom:10px">Кнопки «Продолжить с Google» и «Войти через Telegram» появятся на сайте, как только здесь будут ключи.</p>
      <div id="authAdm"><div class="skel" style="height:90px"></div></div></section>` : ''}
    <section class="section"><h2 style="margin-bottom:8px">Участники</h2>
      <input class="input" id="auQ" type="search" placeholder="Ник или имя" aria-label="Найти участника" style="margin-bottom:8px">
      <div class="list" id="auL"><div class="skel" style="height:120px"></div></div></section>
    <div id="modQ" class="section"><div class="skel" style="height:120px"></div></div>
    <section class="section"><h2 style="margin-bottom:6px">Персонажи от участников</h2><p class="muted small" style="margin-bottom:12px">Свои персонажи, которых участники предложили в общий каталог. После одобрения появятся у всех в выборе стиля.</p>
      <div class="list" id="adThemes"><div class="skel" style="height:80px"></div></div></section>
    <section class="section"><h2 style="margin-bottom:6px">Каталог музыки для видео</h2><div id="adTracks"><div class="skel" style="height:80px"></div></div></section>
    <section class="section"><h2>Обложки персонажей</h2><p class="muted small" style="margin:6px 0 12px">Фото на карточке персонажа. Подходит только фото косплея, на которое есть права: своё, с письменного разрешения автора или под свободной лицензией. Официальные арты, кадры и скриншоты не принимаются. Без автора, лицензии и ссылки на источник обложка не показывается.</p>
      <div class="char-grid" id="adChars"></div><input type="file" id="adFile" accept="image/*" hidden></section>
  </div>`;
  bindCards(view());
  adminTracks($('#adTracks'));
  const drawUsers = (users) => {
    $('#auL').innerHTML = users.map((u) => {
      const locked = u.role === 'dev' && !dev, self = u.id === state.me.id;
      return `<div class="item adm-u">${ava(u, 40)}<span style="min-width:0"><a href="${userLink(u)}"><b>${esc(u.name)}</b>${vmark(u)}</a> ${rolePill(u)}
        <span class="meta" style="display:block">@${esc(u.username)} · ${u.posts} ${plural(u.posts, 'работа', 'работы', 'работ')}${place(u) ? ' · ' + place(u) : ''}</span>
        <span class="adm-acts">${locked ? '' : `<button class="btn sm ${u.verified ? '' : 'primary'}" data-ver="${u.id}" data-v="${u.verified ? 0 : 1}">${u.verified ? 'Снять галочку' : '✓ Дать галочку'}</button>`}
          ${locked ? '' : `<select class="input sm" data-uplan="${u.id}" aria-label="Подписка">${PLANS.map((p) => `<option value="${p.id}" ${(u.plan || 'free') === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select>`}
          ${dev && !self ? `<select class="input sm" data-role="${u.id}" aria-label="Роль">${[['user', 'Участник'], ['admin', 'Модератор'], ['dev', 'Разработчик']].map(([k, n]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${n}</option>`).join('')}</select>` : ''}
          ${dev && u.role !== 'dev' ? `<button class="btn sm ghost" data-rlink="${u.id}">Ссылка для пароля</button>` : ''}
          ${!self && u.role !== 'dev' && (dev || u.role !== 'admin') ? `<button class="btn sm ghost danger" data-delu="${u.id}">${ic.trash}Удалить</button>` : ''}</span></span></div>`;
    }).join('') || '<div class="empty"><p>Никого не нашли.</p></div>';
    $$('[data-rlink]').forEach((b) => (b.onclick = () => adminResetLink(users.find((u) => u.id === b.dataset.rlink)).catch((e) => toast(e.message))));
    $$('[data-ver]').forEach((b) => (b.onclick = async () => { try { await api('/admin/users/' + b.dataset.ver, { body: { verified: b.dataset.v === '1' } }); toast(b.dataset.v === '1' ? 'Галочка выдана' : 'Галочка снята'); loadUsers(); } catch (e) { toast(e.message); } }));
    $$('[data-uplan]').forEach((sel) => (sel.onchange = async () => { try { await api('/admin/users/' + sel.dataset.uplan, { body: { plan: sel.value } }); toast('Подписка изменена'); loadUsers(); } catch (e) { toast(e.message); } }));
    $$('[data-role]').forEach((sel) => (sel.onchange = async () => { try { await api('/admin/users/' + sel.dataset.role, { body: { role: sel.value } }); toast('Роль изменена'); loadUsers(); } catch (e) { toast(e.message); } }));
    $$('[data-delu]').forEach((b) => (b.onclick = confirmTwice(async () => { try { await api('/admin/users/' + b.dataset.delu, { method: 'DELETE' }); toast('Аккаунт удалён'); loadUsers(); } catch (e) { toast(e.message); } }, 'Нажмите ещё раз: аккаунт и все его публикации удалятся')));
  };
  // Ключи входа через Google и Telegram
  const drawAuth = (a) => {
    const box = $('#authAdm');
    if (!box) return;
    const n = (k) => (a.counts?.[k] ? ` · привязано профилей: ${a.counts[k]}` : '');
    box.innerHTML = `<form class="form" id="auF">
      <div class="field"><label for="ak-g">Google — Client ID ${a.google ? '<span class="pill">включён</span>' : ''}</label>
        <input class="input" id="ak-g" name="google" value="${esc(a.google || '')}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="1234567890-abc….apps.googleusercontent.com">
        <p class="hint">Google Cloud → APIs &amp; Services → Credentials → OAuth client ID (Web application). В «Authorized JavaScript origins» добавьте ${esc(location.origin)}${n('google')}</p></div>
      <div class="field"><label for="ak-t">Telegram — токен бота ${a.telegramToken ? `<span class="pill">включён · @${esc(a.telegramBot)}</span>` : ''}</label>
        <input class="input" id="ak-t" name="telegramToken" type="password" autocomplete="off" spellcheck="false" placeholder="${a.telegramToken ? 'Сохранён. Вставьте новый, чтобы заменить' : '1234567890:AAH…'}">
        <p class="hint">В Telegram: @BotFather → /newbot → скопируйте токен сюда. Потом там же /setdomain → выберите бота → ${esc(location.hostname)}${n('telegram')}</p></div>
      <fieldset class="socials-f stack"><legend class="label">Письма со ссылкой для сброса пароля ${a.mail ? '<span class="pill">включены</span>' : ''}</legend>
        <p class="hint">Нужен почтовый ящик, лучше на своём домене. Данные вводите только здесь и сами. Почтовая служба увидит адреса людей, которым уходят письма. Пока ящика нет, ссылку создаёт разработчик в списке участников.</p>
        <div class="row"><div class="field"><label for="ak-h">Почтовый сервер</label><input class="input" id="ak-h" name="smtpHost" value="${esc(a.smtpHost || '')}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="smtp.mail.ru:465"></div>
          <div class="field"><label for="ak-u">Адрес ящика</label><input class="input" id="ak-u" name="smtpUser" value="${esc(a.smtpUser || '')}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="help@cosplaygram.com"></div></div>
        <div class="field"><label for="ak-p">Пароль для приложений</label><input class="input" id="ak-p" name="smtpPass" type="password" autocomplete="off" placeholder="${a.smtpHost ? 'Сохранён. Вставьте новый, чтобы заменить' : ''}"></div></fieldset>
      <p class="hint" id="auR" role="status"></p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" style="align-self:flex-start">Сохранить</button>
        ${a.google ? '<button type="button" class="btn ghost danger" data-aoff="google">Выключить Google</button>' : ''}
        ${a.telegramToken ? '<button type="button" class="btn ghost danger" data-aoff="telegram">Выключить Telegram</button>' : ''}
        ${a.smtpHost ? '<button type="button" class="btn ghost danger" data-aoff="mail">Выключить письма</button>' : ''}</div></form>`;
    const save = async (body) => {
      const out = $('#auR');
      out.textContent = 'Сохраняю…';
      try {
        const r = await api('/admin/auth', { body });
        providersP = null;
        drawAuth({ ...a, ...r });
        toast('Сохранено');
      } catch (x) { out.textContent = x.message; }
    };
    $('#auF').onsubmit = (e) => { e.preventDefault(); save(Object.fromEntries(new FormData(e.target))); };
    $$('[data-aoff]').forEach((b) => (b.onclick = confirmTwice(() => save({ clear: b.dataset.aoff }), 'Нажмите ещё раз — кнопка пропадёт с сайта')));
  };
  const loadAdThemes = async () => {
    const { themes } = await api('/admin/themes');
    for (const x of themes) CG.add({ ...x, mine: x.mine });
    $('#adThemes').innerHTML = themes.map((x) => `<div class="item adm-u"><span class="tm-mini" style="${CG.styleAttr(CG.get(x.id))}">${x.photo ? `<img src="${esc(x.photo)}" alt="">` : ''}</span>
      <span style="min-width:0"><b>${esc(x.name)}</b> <span class="pill ${x.status === 'public' ? 'accent' : ''}">${T_STATUS[x.status]}</span>
        <span class="meta" style="display:block">${esc(x.from || '')}${x.cat ? ' · ' + CG.CATS[x.cat] : ''} · косплей @${esc(x.by)}</span>
        <span class="adm-acts">${x.status === 'pending' ? `<button class="btn sm primary" data-tok="${x.id}">Одобрить</button><button class="btn sm ghost" data-tno="${x.id}">Отклонить</button>` : `<button class="btn sm ghost" data-tno="${x.id}">Убрать из каталога</button>`}
          ${x.photo ? `<a class="btn sm ghost" href="${esc(x.photo)}" target="_blank" rel="noopener">Фото</a>` : ''}</span></span></div>`).join('') || '<div class="empty"><p>Пока никто не предлагал.</p></div>';
    $$('[data-tok]').forEach((b) => (b.onclick = async () => { try { await api('/admin/themes/' + b.dataset.tok, { body: { status: 'public' } }); toast('Персонаж в каталоге'); loadAdThemes(); } catch (e) { toast(e.message); } }));
    $$('[data-tno]').forEach((b) => (b.onclick = async () => { try { await api('/admin/themes/' + b.dataset.tno, { body: { status: 'rejected' } }); toast('Отклонено'); loadAdThemes(); } catch (e) { toast(e.message); } }));
  };
  loadAdThemes().catch(() => {});
  if (dev) {
    drawSecurityLog($('#secL')).catch((e) => { if ($('#secL')) $('#secL').textContent = e.message; });
    $('#bkGo').onclick = () => adminBackup().catch((e) => toast(e.message));
  }
  if (dev) api('/admin/auth').then(drawAuth).catch((x) => { const b = $('#authAdm'); if (b) b.textContent = x.message; });
  let tq;
  const loadUsers = async () => drawUsers((await api('/admin/users?q=' + encodeURIComponent($('#auQ').value.trim()))).users);
  $('#auQ').oninput = () => { clearTimeout(tq); tq = setTimeout(loadUsers, 250); };
  loadUsers();
  adminSafety($('#modQ')).catch((e) => { $('#modQ').textContent = e.message; });
  await loadChars(true);
  let target = null;
  const drawAd = () => {
    $('#adChars').innerHTML = CG.THEMES.filter((t) => t.cat).map((t) => `<div class="stack" style="gap:6px">${charCard(t, false)}
      <div class="row" style="gap:6px"><button class="btn sm" data-up="${t.id}">${ic.image}Фото</button>${charData.site[t.id]?.cover ? `<button class="btn sm ghost danger" data-rmc="${t.id}" aria-label="Убрать обложку">${ic.trash}</button>` : ''}</div></div>`).join('');
    $$('[data-up]').forEach((b) => (b.onclick = () => { target = b.dataset.up; $('#adFile').click(); }));
    $$('[data-rmc]').forEach((b) => (b.onclick = async () => { await api(`/admin/characters/${b.dataset.rmc}/photo`, { method: 'DELETE' }); await loadChars(true); drawAd(); toast('Обложка убрана'); }));
  };
  drawAd();
  // Перед загрузкой обложки модератор подтверждает происхождение фото
  $('#adFile').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const t = CG.get(target);
    const o = openOverlay(sheet(`Обложка: ${t.name}`, `<form id="cvMeta" class="stack">
      <label class="check"><input type="checkbox" name="cosplay" required> Это фото косплея, а не официальный арт, кадр или скриншот</label>
      <div class="field"><label for="cvA">Автор фото</label><input class="input" id="cvA" name="author" required maxlength="120"></div>
      <div class="field"><label for="cvL">Лицензия или разрешение</label><input class="input" id="cvL" name="license" required maxlength="60" placeholder="CC BY-SA 4.0 или «С разрешения автора»"></div>
      <div class="field"><label for="cvS">Ссылка на источник или разрешение</label><input class="input" id="cvS" name="sourceUrl" type="url" required placeholder="https://"></div>
      <button class="btn primary block" type="submit">Загрузить обложку</button></form>`));
    $('#cvMeta', o).onsubmit = async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      try {
        const image = await readImage(file, 900);
        await api(`/admin/characters/${target}/photo`, { body: { image, kind: f.get('cosplay') ? 'cosplay' : '', author: f.get('author'), license: f.get('license'), sourceUrl: f.get('sourceUrl') } });
        closeOverlay();
        await loadChars(true);
        drawAd();
        toast('Обложка загружена');
      } catch (err) { toast(err.message); }
    };
  };
}

/* ================= авторы фото ================= */
async function pageCredits() {
  await loadChars(true);
  const rows = Object.entries(charData.commons).filter(([id]) => CG.get(id).id === id)
    .sort(([a], [b]) => CG.get(a).name.localeCompare(CG.get(b).name, 'ru'));
  const covers = Object.entries(charData.site).filter(([, s]) => s.cover && s.credit);
  const row = (id, src, c) => `<li class="item credit-row"><img class="thumb" src="${esc(src)}" alt="Фото косплея: ${esc(CG.get(id).name)}" loading="lazy">
      <span style="min-width:0;flex:1"><h2 class="h3">${esc(CG.get(id).name)}</h2><span class="meta">Фото косплея. Автор: ${esc(c.author)}. Лицензия: ${esc(c.license)}</span>
        <span class="credit-acts"><a class="link" href="${esc(c.page)}" target="_blank" rel="noopener noreferrer">Страница фото</a><button type="button" class="link-btn" data-photo-report="${esc(id)}">Сообщить об ошибке</button></span></span></li>`;
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Авторы фото</h1>
    <p class="muted">На карточках персонажей — изображения самих персонажей; права на них принадлежат авторам и студиям произведений. Ниже — фотографии косплея, которые показываются внутри карточки: свободные фото с Wikimedia Commons и фото с разрешения авторов. Правообладатель может попросить убрать изображение через «Сообщить об ошибке».</p></div></div>
    <ul class="list" role="list">${[...covers.map(([id, s]) => row(id, s.photo, s.credit)), ...rows.map(([id, c]) => row(id, `/chars/${id}.jpg`, c))].join('') || '<li class="empty"><p>Фото пока не загружены.</p></li>'}</ul>
    <p class="hint" style="margin-top:16px">Вы автор фото, подпись неверная или хотите убрать снимок? Нажмите «Сообщить об ошибке» рядом с фото — обращение получат модераторы, аккаунт не нужен.</p></div>`;
  $$('[data-photo-report]').forEach((b) => (b.onclick = () => openPhotoReport(b.dataset.photoReport)));
}

// Обращение о фото персонажа: неверная подпись автора или просьба убрать фото.
// Ничего не отправляется до нажатия «Отправить»; аккаунт не нужен.
function openPhotoReport(charId) {
  const t = CG.get(charId);
  const o = openOverlay(sheet('Обращение о фото', `<form id="prF" class="stack" novalidate>
    <p class="muted small">Фото: ${nt(charName(t))}. Модераторы проверят обращение и исправят подпись или уберут фото.</p>
    <fieldset class="field"><legend class="label">Что не так</legend>
      <label class="check"><input type="radio" name="kind" value="credit" checked> Неверный автор или лицензия</label>
      <label class="check"><input type="radio" name="kind" value="remove"> Я автор и прошу убрать фото</label>
      <label class="check"><input type="radio" name="kind" value="other"> Другое</label></fieldset>
    <div class="field"><label for="prM">Подробности</label><textarea class="input" id="prM" name="message" rows="4" maxlength="1000" required aria-describedby="prMe"></textarea>
      <p class="field-err" id="prMe" hidden>Опишите проблему хотя бы парой предложений.</p></div>
    <div class="field"><label for="prC">Как с вами связаться <span class="muted">(необязательно)</span></label><input class="input" id="prC" name="contact" maxlength="160" autocomplete="email" placeholder="Почта или ник в Telegram">
      <p class="hint">Контакт увидят только модераторы.</p></div>
    <button class="btn primary block" type="submit">Отправить обращение</button></form>`));
  $('#prF', o).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const message = String(f.get('message') || '').trim();
    const err = $('#prMe', o);
    err.hidden = message.length >= 10;
    $('#prM', o).setAttribute('aria-invalid', String(message.length < 10));
    if (message.length < 10) return $('#prM', o).focus();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('/photo-reports', { body: { charId, kind: f.get('kind'), message, contact: f.get('contact') } });
      $('.sh-body', o).innerHTML = '<div class="empty" role="status"><h2>Обращение получено</h2><p>Модераторы проверят его в ближайшее время. Если вы оставили контакт, мы напишем, когда исправим.</p></div>';
    } catch (err2) { toast(err2.message); btn.disabled = false; }
  };
}

/* ================= подписки ================= */
// Подписки. Онлайн-оплаты пока нет: честно показываем, что работает сейчас, а что появится с её запуском.
// now — уже работает; later — будет только после запуска оплаты. Цены — предварительные.
// Кнопку оплаты добавим вместе с платёжной системой: цена в ней должна совпадать с суммой в счёте.
const PLANS = [
  { id: 'free', name: 'Бесплатный', price: 0, tag: 'Для всех. Работает сейчас',
    now: ['Лента, публикации, истории и процесс по шагам', `${CG.THEMES.filter((t) => t.cat && !t.custom).length} персонажей в каталоге, 2 стиля Cosplaygram и свой стиль по фото косплея`, 'Мероприятия, форум, чаты и личные сообщения', 'Заказы и до 20 услуг для мастеров и фотографов'], later: [] },
  { id: 'pro', name: 'Про', price: 1990, tag: 'Для активных косплееров и мастеров',
    now: ['Значок «Про» рядом с именем (сейчас включает модератор)'], later: ['Статистика просмотров профиля и работ', 'Выше в поиске мастеров'] },
  { id: 'max', name: 'Макс', price: 4990, tag: 'Для мастеров, которые живут заказами',
    now: ['Значок «Макс» рядом с именем (сейчас включает модератор)'], later: ['Первые места в поиске мастеров', 'Работа на главной раз в неделю', 'Приоритетная поддержка'] },
];
const planOf = (u) => PLANS.find((x) => x.id === (u?.plan || 'free')) || PLANS[0];
const tenge = (n) => n.toLocaleString('ru-RU').replace(/\u00a0|,/g, ' ') + ' ₸';
function planAction(p, cur) {
  if (cur === p.id) return '<p class="plan-state" role="status">Ваша подписка</p>';
  if (p.id === 'free') return state.me ? '' : '<button class="btn block" data-act="register">Создать профиль бесплатно</button>';
  return '<p class="plan-state soon">Скоро. Оплата ещё не запущена, купить подписку пока нельзя.</p>';
}
function pagePlans() {
  const cur = state.me ? planOf(state.me).id : null;
  view().innerHTML = `<div class="plans-page"><div class="page-head"><div><h1>Подписки</h1>
    <p class="muted">Всё, что есть на Cosplaygram сейчас, бесплатно. Платные подписки «Про» и «Макс» появятся, когда запустим онлайн-оплату.</p></div></div>
    <div class="plans">${PLANS.map((p) => `<article class="plan ${p.id}${cur === p.id ? ' cur' : ''}" aria-labelledby="pl-${p.id}">
      <div class="plan-h"><h2 id="pl-${p.id}">${p.name}</h2><p class="muted small">${p.tag}</p></div>
      <p class="plan-p"><b class="num">${p.price ? tenge(p.price) : '0 ₸'}</b><span class="muted">${p.price ? ' в месяц, цена предварительная' : ' навсегда'}</span></p>
      ${p.now.length ? `<h3 class="plan-sub">${p.id === 'free' ? 'Что входит' : 'Работает сейчас'}</h3><ul>${p.now.map((f) => `<li>${ic.check}<span>${f}</span></li>`).join('')}</ul>` : ''}
      ${p.later.length ? `<h3 class="plan-sub">Появится с запуском оплаты</h3><ul class="later">${p.later.map((f) => `<li><span class="dash" aria-hidden="true">—</span><span>${f}</span></li>`).join('')}</ul>` : ''}
      ${planAction(p, cur)}
    </article>`).join('')}</div>
    <section class="plans-note"><h2>Перед запуском оплаты</h2>
      <p class="muted">Покажем окончательную цену в тенге, период списания, автопродление и как его отключить, правила отмены и возврата. Деньги не будут списываться без вашего подтверждения.</p></section></div>`;
}

/* ================= роутер ================= */
// Куда вернуть после входа: только внутренние адреса вида #/…
const safeNext = (h) => (/^#\/[\w\-./?=&%:+]*$/.test(h || '') && !/^#\/(login|register|forgot|reset)\b/.test(h) ? h : '');
function afterRender(page) {
  for (const k of Object.keys(marks)) if (k.startsWith('tabs:') && k !== 'tabs:' + page) delete marks[k];
  const tabs = $('.ttabs', view());
  if (tabs) {
    moveMark(tabs, 'tabs:' + page);
    // выбранная вкладка видна и на узком экране, где ряд прокручивается вбок
    const on = $('[aria-current]', tabs);
    if (on) tabs.scrollLeft = Math.max(0, on.offsetLeft - 48);
  }
  if (state.refocus) { $(`select[data-nav][aria-label="${state.refocus}"]`)?.focus({ preventScroll: true }); state.refocus = ''; }
}
// размер окна меняется десятки раз в секунду — пересчитываем отметки не чаще одного раза за кадр
let resizing = 0;
addEventListener('resize', () => { if (!resizing) resizing = requestAnimationFrame(() => { resizing = 0; onResize(); }); });
const onResize = () => { if (state.me) { moveMark($('#topNav'), 'nav'); moveMark($('.ttabs', view()), 'tabs:' + (curKey() || 'feed')); moveMark($('.tabs-line', view()), 'profile'); } };
/* Переход на страницу из адреса.
   - прошлая страница больше ничего не может нарисовать (её запросы отменены);
   - если новая не готова за 0,18 с, на её месте появляется заготовка с той же раскладкой;
   - после F5 и «Назад» возвращается прокрутка, новый раздел открывается сверху. */
async function route() {
  nav.ctl.abort();
  const my = nav = { id: nav.id + 1, ctl: new AbortController() };
  const y = S.enter();
  state.more = null;
  const box = view();
  const page = curKey();
  const firstLoad = !box.firstElementChild || !!$(':scope > .sk', box);
  // первая же отрисовка новой страницы: сразу к началу, пока кадр не показан
  let drawn = false;
  const seen = new MutationObserver(() => { seen.disconnect(); drawn = true; if (!y) scrollTo(0, 0); });
  if (firstLoad && !box.firstElementChild && state.me) box.innerHTML = S.skeleton(page);
  const wait = firstLoad ? 0 : setTimeout(() => { if (!drawn && my === nav) box.innerHTML = S.skeleton(page); }, 180);
  seen.observe(box, { childList: true });
  box.setAttribute('aria-busy', 'true');
  const more = () => (state.more ? state.more() : false);
  try { await draw(); } catch (e) {
    if (my !== nav) return;
    console.error(e);
    box.innerHTML = errorBox(e.status !== undefined ? e : new Error('Страница не открылась. Нажмите «Повторить» или обновите сайт.'));
    $('#retry').onclick = () => route();
  } finally { clearTimeout(wait); seen.disconnect(); }
  if (my !== nav) return;
  box.removeAttribute('aria-busy');
  await S.settle(y, more);
}
async function draw() {
  clearInterval(state.timers.thread);
  clearInterval(state.timers.convs);
  state.observer?.disconnect();
  state.cleanup?.();
  state.cleanup = null;
  closeOverlay({ silent: true });
  closeMenu();
  const [path, qs] = (location.hash || '#/').slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  renderChrome();
  renderMtNotice();
  document.body.classList.remove('welcome');
  // Авторы фото — открыто всем: этого требуют лицензии Wikimedia Commons
  if (parts[0] === 'credits') { await pageCredits(); document.title = 'Авторы фото — Cosplaygram'; return; }
  if (parts[0] === 'reset' && params.get('t')) return pageReset(params.get('t'));
  // Гость видит только стартовый экран. Любая внутренняя ссылка ведёт на экран входа,
  // а после входа человек возвращается туда, куда шёл
  // Сервер не ответил, вошёл человек или нет: не выгоняем его на экран входа, а предлагаем повторить
  if (!state.me && state.meUnknown) {
    view().innerHTML = errorBox(state.meError || new Error(NO_NET));
    $('#retry').onclick = () => boot();
    return;
  }
  if (!state.me && parts[0] === 'forgot') return pageForgot();
  if (!state.me) {
    const auth = ['login', 'register', 'reset'].includes(parts[0]);
    const next = auth ? safeNext(params.get('next')) : parts[0] ? location.hash : '';
    if (!auth && next) history.replaceState(history.state, '', '#/login?next=' + encodeURIComponent(next));
    state.authNext = next;
    document.body.classList.add('welcome');
    await pageWelcome(parts[0] === 'register' ? 'register' : 'login',
      { mail: params.get('by') === 'mail', notice: next ? 'Эта страница доступна после входа. Войдите или зарегистрируйтесь — потом откроем её.' : '' });
    document.title = parts[0] === 'register' ? 'Регистрация — Cosplaygram' : 'Вход — Cosplaygram';
    return;
  }
  if (['login', 'register', 'reset', 'forgot'].includes(parts[0])) { location.replace(safeNext(params.get('next')) || '#/'); return; }
  if (parts[0] === 'plans') { pagePlans(); document.title = 'Подписки — Cosplaygram'; return; }
  const pages = {
    '': () => pageFeed(params), process: () => pageProcess(params), search: () => pageSearch(params), people: () => pagePeople(params),
    u: () => pageProfile(decodeURIComponent(parts[1] || '')), p: () => pagePost(parts[1]), saved: pageSaved, settings: pageSettings,
    notifications: pageNotifications, messages: () => pageMessages(parts[1] ? decodeURIComponent(parts[1]) : '', params),
    forum: () => (parts[1] ? pageThread(parts[1]) : pageForum(params)), events: () => (parts[1] ? pageEvent(parts[1]) : pageEvents(params)), e: () => pageEvent(parts[1]),
    places: () => (parts[1] ? pagePlace(parts[1]) : pagePlaces(params)), market: () => (parts[1] ? pageListing(parts[1]) : pageMarket(params)), chat: () => pageChat(params), admin: pageAdmin, orders: () => pageOrders(params), safety: pageSafety,
  };
  const fn = pages[parts[0] || ''];
  if (fn) { await fn(); afterRender(parts[0] || 'feed'); }
  else view().innerHTML = '<div class="empty"><h2>Такой страницы нет</h2><p>Проверьте адрес или вернитесь в ленту.</p><a class="btn" href="#/">В ленту</a></div>';
  const titles = { places: 'Локации для съёмок', market: params.get('k') === 'rent' ? 'Прокат' : 'Барахолка', orders: 'Заказы', process: 'Мастерская', search: 'Поиск', people: 'Люди', saved: 'Сохранённое', settings: 'Настройки', notifications: 'Уведомления', messages: 'Сообщения', forum: 'Форум', events: 'Мероприятия', chat: 'Сообщения', admin: 'Модерация', safety: 'Безопасность', p: 'Публикация', u: '@' + decodeURIComponent(parts[1] || '') };
  document.title = parts[0] ? `${titles[parts[0]] || ''} — Cosplaygram` : 'Cosplaygram';
}

// Картинка не загрузилась: у персонажа показываем первую букву имени (как у карточек без фото),
// у остальных — нейтральный фон с подписью вместо значка битой картинки
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || img.dataset.failed) return;
  // фото участника: через секунду пробуем ещё раз исходный файл, и только потом показываем «не загрузилось»
  const src = img.getAttribute('src') || '';
  if (src.startsWith('/img/') && !img.dataset.again) {
    img.dataset.again = '1';
    setTimeout(() => { img.removeAttribute('srcset'); img.src = src.split('?')[0] + '?r=1'; }, 1200);
    return;
  }
  img.dataset.failed = '1';
  const art = img.closest('.char .art, .cd-art');
  if (art) {
    const letter = (art.closest('[data-char]')?.querySelector('.nm')?.textContent || '?').trim().charAt(0);
    art.innerHTML = `<i class="mono" aria-hidden="true">${esc(letter)}</i>`;
    return;
  }
  img.classList.add('img-failed');
  img.title = 'Не удалось загрузить фото';
}, true);

window.addEventListener('hashchange', () => route());
// Связь вернулась, а на экране сообщение об ошибке — загружаем страницу сами
addEventListener('online', () => { if (state.meUnknown) boot(); else if ($('#retry')) route(); else refreshBadges(); });
addEventListener('offline', () => toast('Нет соединения с интернетом'));
// Вкладку снова открыли: сразу обновляем счётчики
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.me) refreshBadges(); });

// /people, /u/ник, /events/… без решётки — те же страницы: адрес из строки браузера приводим к внутреннему
function normalizePath() {
  const path = location.pathname.replace(/\/+$/, '');
  if (!path || path === '/index.html' || location.hash.startsWith('#/')) return;
  const e = /^\/e\/([^/]+)$/.exec(path);
  history.replaceState(history.state, '', '/#' + (e ? '/events?open=' + e[1] : path + location.search));
}
async function boot() {
  state.meUnknown = true;
  renderChrome();
  if (S.signedHint()) { if (!view().firstElementChild) view().innerHTML = S.skeleton(curKey()); } else getProviders();
  await Promise.all([refreshMe(), loadThemes()]);
  if (state.me?.theme) { await ensureTheme(state.me.theme); CG.apply(state.me.theme); CG.store(state.me.theme); rememberCustom(state.me.theme); }
  await route();
  if (state.me && !state.me.theme) saveTheme(CG.stored() || 'classic', true);
}
(async () => {
  normalizePath();
  await boot();
  window.CGReady = true;
  setInterval(async () => {
    if (!state.me || document.hidden) return;
    const before = state.unread + state.unreadDm;
    await refreshBadges();
    if (state.unread + state.unreadDm > before) toast(state.unreadDm ? 'Новое сообщение' : 'Новое уведомление');
  }, 25000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
