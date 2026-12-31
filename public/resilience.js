// Устойчивость интерфейса: заготовки на время загрузки, память прокрутки, черновики форм, картинки по размеру.
// Не знает про страницы и API; app.js вызывает эти функции из роутера и форм.
window.CGStable = (() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  // sessionStorage: переживает F5, но не остаётся на чужом компьютере после закрытия вкладки
  const read = (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} };

  /* ---------- вошёл ли человек в прошлый раз: от этого зависит первый кадр до ответа сервера ---------- */
  const signedHint = () => { try { return localStorage.getItem('cg-in') === '1'; } catch { return false; } };
  const setSignedHint = (on) => { try { if (on) localStorage.setItem('cg-in', '1'); else localStorage.removeItem('cg-in'); } catch {} };

  /* ---------- заготовки: повторяют раскладку страницы, чтобы контент вставал на готовое место ---------- */
  const bar = (w, h, cls = '') => `<i class="skel ${cls}" style="width:${w};height:${h}px"></i>`;
  const times = (n, html) => Array(n).fill(html).join('');
  const head = `<div class="page-head"><div>${bar('min(220px,60%)', 28)}${bar('min(420px,80%)', 16, 'sk-gap')}</div></div>`;
  const tabs = `<div class="sk-tabs">${times(5, bar('72px', 16))}</div>`;
  const cardSk = `<div class="card"><i class="skel card-img"></i>${bar('60%', 18, 'sk-gap')}${bar('40%', 14, 'sk-gap')}</div>`;
  const row = `<div class="sk-row">${bar('44px', 44, 'round')}<div>${bar('45%', 16)}${bar('70%', 13, 'sk-gap')}</div></div>`;
  const KIND = {
    '': () => `<div class="home"><div class="home-main"><div class="stories"><div class="st-row">${times(6, `<div class="st">${bar('72px', 72, 'round')}${bar('52px', 10)}</div>`)}</div></div>${tabs}<div class="posts">${times(2, `<div class="post"><div class="sk-row bare">${bar('40px', 40, 'round')}<div>${bar('40%', 14)}${bar('55%', 12, 'sk-gap')}</div></div><i class="skel pc-media" style="--ratio:.8"></i>${bar('50%', 20, 'sk-gap')}</div>`)}</div></div>
      <div class="side-col"><div class="sk-row bare">${bar('52px', 52, 'round')}<div>${bar('50%', 14)}${bar('35%', 12, 'sk-gap')}</div></div>${times(4, `<div class="sk-row bare">${bar('44px', 44, 'round')}<div>${bar('55%', 14)}${bar('40%', 12, 'sk-gap')}</div></div>`)}</div></div>`,
    process: () => `${head}<div class="mob-only sk-acts">${bar('100%', 44)}</div>${tabs}<div class="procs">${times(4, `<div class="sk-proc">${bar('160px', 200)}<div>${bar('70%', 20)}${bar('50%', 14, 'sk-gap')}${bar('60%', 14, 'sk-gap')}</div></div>`)}</div>`,
    u: () => `<div class="sk-prof">${bar('96px', 96, 'round')}<div>${bar('min(260px,80%)', 30)}${bar('160px', 14, 'sk-gap')}</div></div>${bar('min(420px,90%)', 16)}${bar('min(520px,100%)', 16, 'sk-gap')}<div class="sk-acts">${bar('min(360px,80%)', 20)}</div>${tabs}<div class="works">${times(6, '<i class="skel card-img"></i>')}</div>`,
    p: () => `<div class="sk-post"><i class="skel"></i><div>${bar('60%', 40)}${bar('80%', 20, 'sk-gap')}${bar('50%', 14, 'sk-gap')}</div></div>`,
    saved: () => `${head}<div class="tiles">${times(8, '<i class="skel tile"></i>')}</div>`,
    market: () => `${head}${tabs}<div class="tiles">${times(8, '<i class="skel tile"></i>')}</div>`,
    places: () => `${head}${tabs}<div class="places">${times(6, `<div><i class="skel pl-img"></i>${bar('60%', 18, 'sk-gap')}${bar('40%', 14, 'sk-gap')}</div>`)}</div>`,
    messages: () => `<div class="msgr"><div class="convs"><div class="sk-pad">${times(6, row)}</div></div><section class="thread"></section></div>`,
    people: () => `${head}${tabs}<div class="sk-acts">${bar('100%', 44)}</div><div>${times(7, row)}</div>`,
    notifications: () => `${bar('min(220px,60%)', 32)}<div class="sk-acts">${times(8, row)}</div>`,
    list: () => `${head}${tabs}<div>${times(7, row)}</div>`,
  };
  KIND.chat = KIND.messages;
  const skeleton = (page) => `<div class="sk" aria-hidden="true">${(KIND[page] || KIND.list)()}</div><p class="sr-only" role="status">Загружаем страницу</p>`;

  /* ---------- прокрутка: F5 и «Назад» возвращают на то же место, новый раздел открывается сверху ---------- */
  // У каждой записи истории свой ключ. Положение хранится отдельно, поэтому переживает перезагрузку
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const SCROLL = 'cg-scroll';
  let key = '', frozen = false;
  function saveScroll() {
    if (!key || frozen) return;
    const m = read(SCROLL, {});
    delete m[key]; m[key] = Math.round(scrollY);      // свежая запись — в конец
    const ks = Object.keys(m);
    for (const k of ks.slice(0, Math.max(0, ks.length - 40))) delete m[k];
    write(SCROLL, m);
  }
  let t = 0;
  addEventListener('scroll', () => { if (!t) t = setTimeout(() => { t = 0; saveScroll(); }, 150); }, { passive: true });
  addEventListener('pagehide', saveScroll);
  // Начало перехода: возвращает, куда прокрутить готовую страницу
  function enter() {
    saveScroll();                                      // место на странице, с которой уходим
    clearTimeout(t); t = 0;
    const known = history.state?.k;
    key = known || Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!known) history.replaceState({ ...history.state, k: key }, '');
    frozen = true;                                     // пока страница грузится, прокрутка не настоящая
    return known ? read(SCROLL, {})[key] || 0 : 0;
  }
  // more() догружает ленту, если сохранённое место ниже первых публикаций
  async function settle(y, more) {
    const my = key;
    const fits = () => document.documentElement.scrollHeight - innerHeight >= y - 4;
    for (let i = 0; i < 8 && y && more && !fits(); i++) { if (!(await more()) || my !== key) break; }
    if (my !== key) return;
    if (y) scrollTo(0, y);
    frozen = false;
  }
  const historyKey = () => (key ? { k: key } : {});

  /* ---------- черновики ---------- */
  const DRAFT = 'cg-draft:';
  let owner = '';
  const setOwner = (id) => { owner = id || ''; };
  const skip = (el) => !el.name || el.disabled || ['password', 'file', 'hidden', 'submit', 'button'].includes(el.type);
  const fields = (form) => [...form.elements].filter((el) => !skip(el));
  const snapshot = (form) => fields(form).map((el) => [el.name, el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 1 : 0) : el.value]);
  // Запоминает поля формы и возвращает их после перезагрузки. forget() — после отправки
  function keepForm(form, name, { note = true, lost = '' } = {}) {
    const k = DRAFT + owner + ':' + name;
    const blank = JSON.stringify(snapshot(form));
    const saved = read(k, null);
    const apply = (vals) => { const els = fields(form); vals.forEach(([n, v], i) => { const el = els[i]; if (!el || el.name !== n) return; if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v; else el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }); };
    let done = false, tm = 0;
    const save = () => { clearTimeout(tm); tm = 0; if (done || !form.isConnected) return; const s = snapshot(form); if (JSON.stringify(s) === blank) drop(k); else write(k, s); };
    const forget = () => { done = true; clearTimeout(tm); drop(k); removeEventListener('pagehide', save); };
    if (saved && saved.length === fields(form).length && JSON.stringify(saved) !== blank) {
      apply(saved);
      if (note) {
        form.insertAdjacentHTML('afterbegin', `<p class="draft-note small muted" role="status">Вернули несохранённый текст${lost ? '. ' + lost : ''} <button type="button" class="link-btn">Очистить</button></p>`);
        $('.draft-note button', form).onclick = () => { apply(JSON.parse(blank)); drop(k); $('.draft-note', form).remove(); };
      }
    }
    form.addEventListener('input', () => { if (!tm) tm = setTimeout(save, 250); });
    form.addEventListener('change', () => { if (!tm) tm = setTimeout(save, 250); });
    addEventListener('pagehide', save);
    return forget;
  }
  // Одно поле без подписи «черновик»: сообщение, комментарий, ответ
  function keepText(el, name) {
    const k = DRAFT + owner + ':' + name;
    const saved = read(k, '');
    if (saved && !el.value) { el.value = saved; el.dispatchEvent(new Event('input', { bubbles: true })); }
    const save = () => { if (el.value.trim()) write(k, el.value); else drop(k); };
    el.addEventListener('input', save);
    return () => drop(k);
  }
  const drop = (k) => { try { sessionStorage.removeItem(k); } catch {} };
  // При выходе из аккаунта черновики и прокрутка не должны достаться следующему человеку
  function wipe() { try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(DRAFT) || k === SCROLL) sessionStorage.removeItem(k); } catch {} setSignedHint(false); }

  /* ---------- картинки: сервер отдаёт уменьшенную копию под реальный размер на экране ---------- */
  const own = (src) => /^\/img\/[\w-]+$/.test(src || '');
  const thumb = (src, w) => (own(src) ? `${src}?w=${w}` : src || '');
  // srcset + sizes для фотографий ленты; для чужих адресов и data: остаётся обычный src
  const srcAttrs = (src, sizes, escape) => (own(src)
    ? `src="${escape(thumb(src, 480))}" srcset="${escape(thumb(src, 480))} 480w, ${escape(thumb(src, 960))} 960w, ${escape(src)} 1440w" sizes="${sizes}"`
    : `src="${escape(src || '')}"`);

  return { signedHint, setSignedHint, skeleton, enter, settle, saveScroll, historyKey, setOwner, keepForm, keepText, wipe, thumb, srcAttrs };
})();
