/* Cosplaygram — истории: круги над лентой, просмотр и кадрирование фото перед публикацией.
   Пользуется помощниками из app.js (api, $, $$, esc, ic, ava, openOverlay…), но загружается раньше него:
   на верхнем уровне здесь только функции и простые значения. */

const STORY_MS = 5000;

/* ---------- круги над лентой ---------- */
// Круги с кольцом: новая история — цветное, просмотренная — серое. Первым всегда свой круг: пока истории нет,
// он её добавляет; когда есть — вокруг аватара кольцо, нажатие открывает историю, а плюс добавляет ещё одну
async function storiesRow() {
  const { groups } = await api('/stories');
  const mine = groups.find((g) => g.author.id === state.me?.id);
  const others = groups.filter((g) => g !== mine);
  state.groups = mine ? [mine, ...others] : others;
  const seen = seenMap();
  const seenCls = (g) => (seen[g.author.id] === g.items.at(-1).id ? 'st-seen' : '');
  return `<section class="stories" aria-label="Истории участников"><div class="st-row">
    <div class="st own ${mine ? `has ${seenCls(mine)}` : ''}">
      <button class="st-open" ${mine ? 'data-story="0" aria-label="Ваша история: открыть"' : 'data-act="create-story" aria-label="Ваша история: добавить"'}><span class="st-ring">${ava(state.me, 64)}</span><span class="st-n">Ваша история</span></button>
      ${mine ? `<button class="st-plus" data-act="create-story" aria-label="Добавить ещё одну историю">${ic.plus}</button>` : `<i class="st-plus" aria-hidden="true">${ic.plus}</i>`}</div>
    ${others.map((g, i) => `<button class="st ${seenCls(g)}" data-story="${i + (mine ? 1 : 0)}" aria-label="История: ${esc(g.author.username)}">
      <span class="st-ring">${ava(g.author, 64)}</span><span class="st-n notranslate" translate="no">${esc(g.author.username)}</span></button>`).join('')}
    </div><button class="st-go" aria-label="Листать истории дальше" hidden>${ic.right}</button></section>`;
}
function bindStories(root) {
  $$('[data-story]', root).forEach((b) => (b.onclick = () => openStory(+b.dataset.story)));
  bindRowArrow($('.st-row', root), $('.st-go', root));
}
// Ряд кругов с прокруткой вбок. Стрелка нужна, только когда круги не поместились и дальше что-то есть
function bindRowArrow(row, go) {
  if (!row || !go) return;
  const draw = () => { go.hidden = row.scrollWidth - row.clientWidth - Math.abs(row.scrollLeft) < 8; };
  row.addEventListener('scroll', draw, { passive: true });
  go.onclick = () => row.scrollBy({ left: row.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
  draw();
}

/* ---------- просмотр ---------- */
function seenMap() { try { return JSON.parse(localStorage.getItem('cg-seen') || '{}'); } catch { return {}; } }
function markStorySeen(g) {
  const m = seenMap();
  m[g.author.id] = g.items.at(-1).id;
  try { localStorage.setItem('cg-seen', JSON.stringify(m)); } catch { /* память браузера закрыта — кольцо останется цветным */ }
  $$('[data-story]').forEach((b) => { if (state.groups[+b.dataset.story] === g) b.closest('.st').classList.add('st-seen'); });
}
// Низ истории. У чужой — поле ответа, «нравится» и отправка другому человеку; у своей — кто отметил и отправка
function storyFoot(g, s, own) {
  const send = `<button type="button" class="pa" data-stsend aria-label="Отправить историю в сообщениях">${ic.mail}</button>`;
  if (own) {
    const n = s.likers.length;
    return `<div class="st-foot"><button type="button" class="st-likes" data-likers ${n ? '' : 'disabled'}>${ic.heart}<span>${n ? `Нравится: ${n}` : 'Отметок пока нет'}</span></button><span class="grow"></span>${send}</div>`;
  }
  const nick = esc(g.author.username);
  return `<div class="st-foot"><form class="st-reply"><input name="text" maxlength="2000" autocomplete="off" enterkeyhint="send" placeholder="Ответить ${nick}…" aria-label="Ответить ${nick}"><button data-stgo hidden>Отправить</button></form>
    <button type="button" class="pa like ${s.liked ? 'on' : ''}" data-stlike aria-pressed="${s.liked}" aria-label="Нравится">${ic.heart}</button>${send}</div>`;
}
// Фото видно целиком, свободное место вокруг него чёрное. Нажатие справа и слева листает, удержание ставит на паузу
function openStory(gi, ii = 0) {
  const g = state.groups[gi];
  if (!g) return closeOverlay();
  const s = g.items[ii];
  const own = g.author.id === state.me?.id;
  let timer = null, closed = false;
  // отсчёт стоит, пока есть хоть одна причина: палец на экране, начатый ответ, открытый список
  const reasons = new Set();
  const pause = (why) => { reasons.add(why); timer?.pause(); };
  const resume = (why) => { reasons.delete(why); if (!reasons.size && !closed) timer?.play(); };
  if (ii === g.items.length - 1) markStorySeen(g);
  const o = openOverlay(`<div class="story" role="dialog" aria-modal="true" aria-label="История: ${esc(g.author.username)}">
    <img src="${esc(s.image)}" alt="Фото из истории">
    <div class="bars">${g.items.map((_, i) => `<span class="bar"><i style="transform:scaleX(${i < ii ? 1 : 0})"></i></span>`).join('')}</div>
    <a class="sh" href="${userLink(g.author)}">${ava(g.author, 32)}<b>${esc(g.author.username)}</b><span class="small">${ago(s.createdAt)}</span></a>
    <button class="zone l" aria-label="Назад"></button><button class="zone r" aria-label="Дальше"></button>
    <div class="st-tools">${own ? `<button class="iconbtn" data-delstory aria-label="Удалить историю">${ic.trash}</button>` : ''}<button class="iconbtn" data-close aria-label="Закрыть">${ic.close}</button></div>
    ${storyFoot(g, s, own)}</div>`, {
    full: true,
    onClose: () => { closed = true; timer?.cancel(); document.removeEventListener('keydown', keys); },
  });
  // своя история смотрится отдельно: после неё чужие сами не включаются
  const other = (i) => !own && state.groups[i] && state.groups[i].author.id !== state.me?.id;
  const next = () => (ii + 1 < g.items.length ? openStory(gi, ii + 1) : other(gi + 1) ? openStory(gi + 1) : closeOverlay());
  const prev = () => (ii > 0 ? openStory(gi, ii - 1) : other(gi - 1) ? openStory(gi - 1) : null);
  function keys(e) {
    if (e.target.closest?.('input, .st-panel')) return;
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft') prev();
  }
  document.addEventListener('keydown', keys);
  const input = $('.st-reply input', o);
  // удержали дольше четверти секунды — это пауза, а не переход; если открыт ответ, нажатие только убирает клавиатуру
  [['.zone.r', next], ['.zone.l', prev]].forEach(([sel, go]) => {
    const z = $(sel, o);
    let at = 0, typing = false;
    z.onpointerdown = () => { at = performance.now(); typing = !!input && document.activeElement === input; pause('hold'); };
    z.onpointercancel = z.onpointerleave = () => resume('hold');
    z.onclick = (e) => { if (e.detail && (typing || performance.now() - at > 250)) resume('hold'); else go(); };
  });
  const del = $('[data-delstory]', o);
  if (del) {
    const remove = confirmTwice(async () => {
      await api('/stories/' + s.id, { method: 'DELETE' });
      closeOverlay({ silent: true });
      toast('История удалена');
      route();
    }, 'Нажмите ещё раз, чтобы удалить историю');
    del.onclick = (e) => { pause('delete'); setTimeout(() => resume('delete'), 3300); remove(e); };
  }
  if (input) bindStoryReply(o, g, s, { pause, resume });
  $('[data-likers]', o)?.addEventListener('click', () => storyPanel(o, 'Кому понравилось', { pause, resume }, (box) => {
    box.innerHTML = s.likers.map((u) => `<a class="item" href="${userLink(u)}">${ava(u, 44)}<span class="sh-u"><b>${esc(u.name)}${vmark(u)}</b><span class="meta">@${esc(u.username)}</span></span></a>`).join('');
  }));
  $('[data-stsend]', o).onclick = () => storyPanel(o, 'Отправить историю', { pause, resume }, (box) => {
    // автору историю не пересылают — ему отвечают в поле рядом
    shareTargets(box, (to) => api('/dm/' + encodeURIComponent(to), { body: { storyId: s.id } }), own ? '' : g.author.username);
  });
  // отсчёт начинается, когда фото уже видно
  const bar = $$('.bar i', o)[ii];
  $('.story img', o).decode().catch(() => {}).then(() => {
    if (closed) return;
    timer = bar.animate([{ transform: reducedMotion() ? 'scaleX(1)' : 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: STORY_MS, fill: 'forwards' });
    timer.onfinish = next;
    if (reasons.size) timer.pause();
  });
}
// Ответ приходит автору в личные сообщения вместе с историей; отметку «нравится» автор видит в уведомлениях и под историей
function bindStoryReply(o, g, s, { pause, resume }) {
  const form = $('.st-reply', o), input = $('input', form), go = $('[data-stgo]', form), foot = $('.st-foot', o);
  const sync = () => { const has = !!input.value.trim(); go.hidden = !has; foot.classList.toggle('typing', has); };
  input.oninput = sync;
  input.onfocus = () => pause('reply');
  input.onblur = () => { if (!input.value.trim()) resume('reply'); };
  input.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); input.blur(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || go.disabled) return;
    go.disabled = true;
    try {
      const r = await api('/dm/' + encodeURIComponent(g.author.username), { body: { text, storyId: s.id } });
      input.value = '';
      sync();
      input.blur();
      resume('reply');
      toast(r.request ? 'Отправлено как запрос на переписку' : 'Сообщение отправлено');
    } catch (ex) { toast(ex.message); }
    go.disabled = false;
  };
  const like = $('[data-stlike]', o);
  const draw = () => { like.classList.toggle('on', s.liked); like.setAttribute('aria-pressed', String(s.liked)); };
  like.onclick = async () => {
    if (like.disabled) return;
    const was = s.liked;
    like.disabled = true;
    s.liked = !was;
    draw();
    try { s.liked = (await api(`/stories/${s.id}/like`, { method: 'POST' })).liked; }
    catch (ex) { s.liked = was; toast(ex.message); }
    draw();
    like.disabled = false;
  };
}
// Лист внутри истории: сама история под ним остаётся на месте и ждёт
function storyPanel(o, title, { pause, resume }, fill) {
  pause('panel');
  const from = document.activeElement;
  const p = document.createElement('div');
  p.className = 'st-panel';
  p.setAttribute('role', 'group');
  p.setAttribute('aria-label', title);
  p.innerHTML = `<div class="sh-head"><h2>${title}</h2><button type="button" class="iconbtn" aria-label="Закрыть список">${ic.close}</button></div><div class="sh-list"></div>`;
  const shade = document.createElement('div');
  shade.className = 'st-shade';
  const behind = [...$('.story', o).children];
  const close = () => {
    document.removeEventListener('keydown', esc, true);
    behind.forEach((x) => (x.inert = false));
    p.remove();
    shade.remove();
    resume('panel');
    from?.focus?.({ preventScroll: true });
  };
  // Esc закрывает сначала список, и только следующий — историю
  function esc(e) {
    if (!p.isConnected) return document.removeEventListener('keydown', esc, true);
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }
  document.addEventListener('keydown', esc, true);
  shade.onclick = close;
  behind.forEach((x) => (x.inert = true));
  $('.story', o).append(shade, p);
  $('button', p).onclick = close;
  $('button', p).focus({ preventScroll: true });
  fill($('.sh-list', p));
}

/* ---------- история в личных сообщениях ---------- */
// Карточка над текстом сообщения: маленькое фото и чья это история. Нажатие открывает её, пока не прошли сутки
function dmStory(s, mine, text) {
  if (!s.image) return '<span class="dm-story off">История больше недоступна</span>';
  const label = s.own ? (mine ? 'Ваша история' : 'Ответ на вашу историю') : mine && text ? `Ответ на историю @${esc(s.author)}` : `История @${esc(s.author)}`;
  return `<button type="button" class="dm-story" data-dmstory="${esc(s.id)}"><img src="${esc(S.thumb(s.image, 160))}" alt="" decoding="async"><span>${label}</span></button>`;
}
async function openStoryById(id) {
  try {
    const { groups } = await api('/stories');
    const g = groups.find((x) => x.items.some((i) => i.id === id));
    if (!g) return toast('История больше недоступна');
    state.groups = [g];
    openStory(0, g.items.findIndex((i) => i.id === id));
  } catch (e) { toast(e.message); }
}

/* ---------- кадрирование перед публикацией ---------- */
// Кадр 9:16. Сначала фото видно целиком, дальше его можно двигать и увеличивать: пальцами, мышью, ползунком, клавишами.
// z — во сколько раз фото больше размера «целиком»; x и y — сдвиг его центра в долях ширины и высоты кадра
const STORY_W = 1080, STORY_H = 1920;
function storyEditor(box, src, onReplace) {
  box.innerHTML = `<div class="se">
    <div class="se-frame" tabindex="0" role="group" aria-label="Фото в кадре истории. Стрелки двигают, плюс и минус меняют размер"><img alt="Ваше фото" draggable="false"></div>
    <label class="se-zoom">Размер<input type="range" min="0" max="100" step="0.5" aria-label="Размер фото"></label>
    <div class="se-acts"><button type="button" class="btn sm" data-whole>Целиком</button><button type="button" class="btn sm" data-fill>Заполнить</button><button type="button" class="btn sm" data-other>Другое фото</button></div></div>`;
  const frame = $('.se-frame', box), img = $('img', frame), range = $('input', box);
  const lo = 0.5;
  let hi = 5, z = 1, x = 0, y = 0;
  const fitK = (w, h) => Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const fillZ = () => Math.max(STORY_W / img.naturalWidth, STORY_H / img.naturalHeight) / fitK(STORY_W, STORY_H);
  // фото не уходит за край дальше, чем нужно: большое всегда закрывает кадр, маленькое остаётся внутри
  const clamp = (v, size) => { const lim = Math.abs(size - 1) / 2; return Math.min(lim, Math.max(-lim, v)); };
  const draw = () => {
    if (!img.naturalWidth) return;
    const w = frame.clientWidth, h = frame.clientHeight, k = fitK(w, h);
    x = clamp(x, (img.naturalWidth * k * z) / w);
    y = clamp(y, (img.naturalHeight * k * z) / h);
    img.style.width = img.naturalWidth * k + 'px';
    img.style.height = img.naturalHeight * k + 'px';
    img.style.transform = `translate(-50%, -50%) translate(${x * w}px, ${y * h}px) scale(${z})`;
    range.value = (Math.log(z / lo) / Math.log(hi / lo)) * 100;
    const mid = Math.abs(x) < 0.002 && Math.abs(y) < 0.002;
    $('[data-whole]', box).setAttribute('aria-pressed', String(mid && Math.abs(z - 1) < 0.01));
    $('[data-fill]', box).setAttribute('aria-pressed', String(mid && Math.abs(z - fillZ()) < 0.01));
  };
  const set = (nz, nx, ny) => { z = nz; x = nx; y = ny; draw(); };
  // (px, py) — точка кадра, которая при увеличении остаётся на месте
  const zoom = (to, px = 0, py = 0) => { const n = Math.min(hi, Math.max(lo, to)), k = n / z; set(n, px - (px - x) * k, py - (py - y) * k); };
  const place = (px, py) => { const r = frame.getBoundingClientRect(); return [(px - r.left) / r.width - 0.5, (py - r.top) / r.height - 0.5]; };

  const fingers = new Map();
  frame.onpointerdown = (e) => { if (e.button) return; frame.setPointerCapture(e.pointerId); fingers.set(e.pointerId, place(e.clientX, e.clientY)); };
  frame.onpointermove = (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = place(e.clientX, e.clientY);
    const still = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    if (!still) return set(z, x + now[0] - was[0], y + now[1] - was[1]);
    // два пальца: расстояние меняет размер, середина двигает фото. Высота кадра больше ширины — приводим к одной мере
    const far = (p) => Math.hypot(p[0] - still[0], ((p[1] - still[1]) * STORY_H) / STORY_W) || 0.001;
    const mid = (p) => [(p[0] + still[0]) / 2, (p[1] + still[1]) / 2];
    const m0 = mid(was), m1 = mid(now);
    x += m1[0] - m0[0];
    y += m1[1] - m0[1];
    zoom((z * far(now)) / far(was), m1[0], m1[1]);
  };
  frame.onpointerup = frame.onpointercancel = (e) => fingers.delete(e.pointerId);
  frame.addEventListener('wheel', (e) => { e.preventDefault(); zoom(z * Math.exp(-e.deltaY * 0.002), ...place(e.clientX, e.clientY)); }, { passive: false });
  frame.onkeydown = (e) => {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
    if (step) set(z, x + step[0], y + step[1]);
    else if (e.key === '+' || e.key === '=') zoom(z * 1.1);
    else if (e.key === '-') zoom(z / 1.1);
    else return;
    e.preventDefault();
  };
  range.oninput = () => zoom(lo * (hi / lo) ** (range.value / 100));
  $('[data-whole]', box).onclick = () => set(1, 0, 0);
  $('[data-fill]', box).onclick = () => set(fillZ(), 0, 0);
  $('[data-other]', box).onclick = onReplace;
  img.onload = () => { hi = Math.max(5, fillZ() * 2.5); draw(); }; // широкое фото нужно увеличить сильнее, чтобы приблизить деталь
  img.src = src;
  new ResizeObserver(draw).observe(frame);

  // готовый кадр: ровно то, что видно в рамке
  return async () => {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = STORY_W;
    c.height = STORY_H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, STORY_W, STORY_H);
    ctx.imageSmoothingQuality = 'high';
    const k = fitK(STORY_W, STORY_H) * z, w = img.naturalWidth * k, h = img.naturalHeight * k;
    ctx.drawImage(img, STORY_W * (0.5 + x) - w / 2, STORY_H * (0.5 + y) - h / 2, w, h);
    return c.toDataURL('image/jpeg', 0.88);
  };
}
