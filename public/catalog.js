/* Cosplaygram — каталоги: локации для съёмок, прокат и барахолка.
   Пользуется общими помощниками из app.js: api, $, $$, esc, ic, sheet, openOverlay, closeOverlay, toast, route, readImage… */

/* ================= фото в формах ================= */
// Плитки выбранных фото: добавить сразу несколько (кнопкой или перетаскиванием), убрать, сделать обложкой, подписать.
// list — массив { image, caption }, который меняется на месте; ready() дожидается обработки выбранных файлов
function photoPicker(box, list, { max = 12, caption = null, side = 1440 } = {}) {
  box.classList.add('pp');
  let reading = Promise.resolve(), waiting = 0;
  const file = document.createElement('input');
  Object.assign(file, { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const grid = document.createElement('div');
  grid.className = 'pp-grid';
  box.append(grid, file);
  const draw = () => {
    grid.innerHTML = list.map((x, i) => `<div class="pp-item"><div class="pp-ph"><img src="${esc(S.thumb(x.image, 480))}" alt="Фото ${i + 1}">
        ${i ? '' : '<span class="ptag">Обложка</span>'}<button type="button" class="iconbtn" data-pprm="${i}" aria-label="Убрать фото ${i + 1}">${ic.close}</button>
        ${i ? `<button type="button" class="pp-first" data-ppfirst="${i}" aria-label="Сделать фото ${i + 1} обложкой">На обложку</button>` : ''}</div>
      ${caption ? `<input class="input" data-ppcap="${i}" maxlength="60" value="${esc(x.caption || '')}" placeholder="${esc(caption())}" aria-label="Подпись к фото ${i + 1}">` : ''}</div>`).join('')
      + '<div class="pp-item"><div class="pp-ph skel"></div></div>'.repeat(waiting)
      + (list.length + waiting < max ? `<button type="button" class="pp-add ${list.length + waiting ? '' : 'wide'}" data-ppadd>${ic.image}<b>${list.length ? 'Ещё фото' : 'Выбрать фото'}</b><span>${list.length ? `${list.length} из ${max}` : `Можно сразу несколько, до ${max}`}</span></button>` : '');
  };
  const add = (files) => {
    const pics = [...files].filter((f) => /^image\//.test(f.type));
    const free = max - list.length - waiting;
    if (pics.length > free) toast(`Можно не больше ${max} фото`);
    const take = pics.slice(0, Math.max(0, free));
    if (!take.length) return;
    waiting += take.length;
    draw();
    reading = reading.then(async () => {
      for (const f of take) {
        try { list.push({ image: await readImage(f, side), caption: '' }); } catch (x) { toast(x.message); }
        waiting--;
        draw();
      }
    });
  };
  grid.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('ppadd' in b.dataset) return file.click();
    if (b.dataset.pprm) list.splice(+b.dataset.pprm, 1);
    else if (b.dataset.ppfirst) list.unshift(...list.splice(+b.dataset.ppfirst, 1));
    draw();
    ($('[data-ppadd]', grid) || $('button', grid))?.focus({ preventScroll: true });
  };
  grid.addEventListener('input', (e) => { const i = e.target.dataset.ppcap; if (i) list[i].caption = e.target.value; });
  file.onchange = () => { add(file.files); file.value = ''; };
  box.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); });
  box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drop'); add(e.dataTransfer.files); });
  draw();
  return { ready: () => reading, redraw: draw };
}
// Просмотр фото во весь экран: кнопки, стрелки на клавиатуре, свайп
function openPhotos(photos, start = 0) {
  let i = start;
  const o = openOverlay(`<div class="pv" role="dialog" aria-modal="true" aria-label="Фото"><button class="iconbtn pv-x" data-close aria-label="Закрыть">${ic.close}</button>
    <img class="pv-img" alt=""><p class="pv-cap" role="status"></p>
    ${photos.length > 1 ? `<button class="iconbtn pv-prev" aria-label="Предыдущее фото">${ic.back}</button><button class="iconbtn pv-next" aria-label="Следующее фото">${ic.back}</button>` : ''}</div>`, { full: true });
  const box = $('.pv', o);
  const show = (n) => {
    i = (n + photos.length) % photos.length;
    $('.pv-img', o).src = photos[i].image;
    $('.pv-img', o).alt = photos[i].caption || `Фото ${i + 1}`;
    $('.pv-cap', o).textContent = [photos[i].caption, photos.length > 1 ? `${i + 1} из ${photos.length}` : ''].filter(Boolean).join(', ');
  };
  show(i);
  $('.pv-prev', o)?.addEventListener('click', () => show(i - 1));
  $('.pv-next', o)?.addEventListener('click', () => show(i + 1));
  box.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
  let x0 = null;
  box.addEventListener('pointerdown', (e) => { x0 = e.pointerType === 'mouse' ? null : e.clientX; });
  box.addEventListener('pointerup', (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 50) show(i + (e.clientX < x0 ? 1 : -1)); x0 = null; });
}

/* ================= локации для съёмок ================= */
// Два вида: места на улице и фотостудии. С кафе и другими помещениями договариваются напрямую, их здесь нет
const PLACE_SETTING = { studio: 'Фотостудии', outdoor: 'На улице' };
const PLACE_ONE = { studio: 'Фотостудия', outdoor: 'На улице' };
const PLACE_ACCESS = { free: 'Свободный вход', paid: 'Платно', permission: 'По договорённости' };
// Подсказки тегов; свои теги тоже можно
const PLACE_TAGS = {
  studio: ['готика', 'замок', 'фэнтези', 'киберпанк', 'неон', 'японский интерьер', 'школа', 'библиотека', 'ретро', 'лофт', 'минимализм', 'тёмный фон', 'белый фон', 'циклорама', 'гримёрка'],
  outdoor: ['лес', 'парк', 'озеро', 'горы', 'поле', 'цветы', 'сад', 'мост', 'старый город', 'современная архитектура', 'ночной город'],
};
const placeHref = (o) => {
  const q = new URLSearchParams();
  for (const [k, v] of [['s', o.s], ['q', o.q], ['t', o.t], ['city', o.city], ['a', o.a], ['sf', o.sf ? '1' : '']]) if (v) q.set(k, v);
  const str = q.toString();
  return '#/places' + (str ? '?' + str : '');
};
// Студия записывает сама: ведём в её Instagram или на её страницу записи
const bookingText = (url) => { const m = /instagram\.com\/([^/?#]+)/.exec(url); return m ? '@' + m[1] : CGUrls.displayHost(url); };

async function pagePlaces(params) {
  const f = {
    s: PLACE_SETTING[params.get('s')] ? params.get('s') : '', city: params.get('city') || '', a: PLACE_ACCESS[params.get('a')] ? params.get('a') : '',
    sf: params.get('sf') === '1', t: (params.get('t') || '').toLowerCase(), q: params.get('q') || '',
  };
  if (f.s === 'studio') f.a = ''; // студии всегда платные
  let places;
  try { ({ places } = await api('/places')); }
  catch (e) { view().innerHTML = `<div class="empty" role="alert"><h2>Локации не загрузились</h2><p>${esc(e.message)}</p><button class="btn" id="plRetry">Повторить</button></div>`; $('#plRetry').onclick = () => route(); return; }
  const href = (o) => placeHref({ ...f, ...o });
  const inTab = places.filter((p) => !f.s || p.setting === f.s);
  const count = (list) => Object.entries(list.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).map(([x]) => x);
  const cities = count(places.map((p) => p.city));
  // чипы — теги, которые правда есть у локаций этого раздела; выбранный виден всегда
  const tags = [...new Set([...(f.t ? [f.t] : []), ...count(inTab.flatMap((p) => p.tags)).slice(0, 14)])];
  const found = () => inTab.filter((p) => (!f.city || p.city === f.city) && (!f.a || p.access === f.a) && (!f.sf || p.stepFree) && (!f.t || p.tags.includes(f.t))
    && (!f.q.trim() || CGSearch.score([[p.name, ...p.tags, ...p.photos.map((x) => x.caption), p.city, p.address, p.description].join(' ')], f.q) > 0));
  view().innerHTML = `<div class="page-head"><div><h1>Локации для съёмок</h1><p class="muted">Фотостудии с фото залов и места на улице: парки, озёра, дворы</p></div>
      <div class="head-acts"><button class="btn primary" id="plAdd">${ic.plus}Добавить локацию</button></div></div>
    <div class="filters">${textTabs('Где снимать', [[href({ s: '', a: '' }), 'Все', !f.s], ...Object.entries(PLACE_SETTING).map(([k, t]) => [href({ s: k, a: '' }), t, k === f.s])])}</div>
    ${places.length ? `<div class="fbar" role="group" aria-label="Поиск и фильтры">
      <label class="fsearch">${ic.search}<input class="input" id="plQ" type="search" enterkeyhint="search" autocomplete="off" value="${esc(f.q)}" placeholder="Готика, неон, лес, название" aria-label="Найти локацию"></label>
      ${cities.length > 1 || f.city ? navSelect('Город', [[href({ city: '' }), 'Все города', !f.city], ...cities.map((c) => [href({ city: c }), c, c === f.city])]) : ''}
      ${f.s === 'outdoor' ? navSelect('Доступ', [[href({ a: '' }), 'Любой доступ', !f.a], ...Object.entries(PLACE_ACCESS).map(([k, t]) => [href({ a: k }), t, k === f.a])]) : ''}
      <a class="chip ${f.sf ? 'on' : ''}" href="${href({ sf: !f.sf })}"${f.sf ? ' aria-current="true"' : ''}>Без ступенек</a></div>` : ''}
    ${tags.length ? `<nav class="pl-tags" aria-label="Теги">${tags.map((t) => `<a class="chip ${t === f.t ? 'on' : ''}" href="${href({ t: t === f.t ? '' : t })}"${t === f.t ? ' aria-current="true"' : ''}>${esc(t)}</a>`).join('')}</nav>` : ''}
    <p class="small muted mk-found" id="plN" role="status"></p>
    <div class="places" id="plL"></div>`;
  const draw = () => {
    const list = found();
    $('#plN').textContent = list.length ? `${list.length} ${plural(list.length, 'локация', 'локации', 'локаций')}` : '';
    $('#plL').innerHTML = list.map(placeCard).join('') || `<div class="empty"><h2>${!places.length ? 'Локаций пока нет' : inTab.length ? 'Ничего не нашлось' : f.s === 'studio' ? 'Студий пока нет' : 'Мест на улице пока нет'}</h2>
      <p>${inTab.length ? 'Измените запрос или сбросьте фильтры' : 'Знаете студию или красивое место? Добавьте с фото: кнопка «Добавить локацию» вверху'}</p>
      ${inTab.length ? `<a class="btn sm" href="${placeHref({ s: f.s })}">Сбросить фильтры</a>` : ''}</div>`;
  };
  draw();
  $('#plAdd').onclick = () => openPlaceForm(null, f.s);
  $('#plQ')?.addEventListener('input', (e) => { f.q = e.target.value; history.replaceState(history.state, '', href({})); draw(); $$('.pl-tags a').forEach((a) => { const t = a.textContent; a.href = href({ t: t === f.t ? '' : t }); }); });
}
function placeCard(p) {
  const n = p.photos.length;
  return `<a class="place" href="#/places/${p.id}"><span class="pl-img">${n ? `<img ${S.srcAttrs(p.image, '(max-width: 620px) 100vw, (max-width: 1000px) 50vw, 360px', esc)} alt="" loading="lazy" decoding="async">` : ic.pin}${n > 1 ? `<span class="ptag">${n} фото</span>` : ''}</span>
    <h2 class="h3">${esc(p.name)}</h2>
    <span class="small muted">${PLACE_ONE[p.setting]}, ${esc(p.city)}</span>
    <span class="small">${p.setting === 'studio' ? esc(p.priceNote) || 'Цену уточняйте у студии' : PLACE_ACCESS[p.access] + (p.priceNote ? ': ' + esc(p.priceNote) : '')}</span>
    ${p.tags.length ? `<span class="small muted pl-t">${p.tags.map(esc).join(', ')}</span>` : ''}</a>`;
}
async function pagePlace(id) {
  let p;
  try { ({ place: p } = await api('/places/' + id)); }
  catch (e) { if (!isGone(e)) throw e; view().innerHTML = `<div class="narrow"><div class="empty"><h2>Локация не найдена</h2><p>${esc(e.message)}</p><a class="btn" href="#/places">Все локации</a></div></div>`; return; }
  const own = state.me && (state.me.id === p.authorId || isMod(state.me));
  const studio = p.setting === 'studio';
  const where = [p.city, C.name(p.country)].filter(Boolean).join(', ');
  const fact = (icon, name, value) => (value ? `<div><dt>${icon}${name}</dt><dd>${esc(value)}</dd></div>` : '');
  view().innerHTML = `<div class="pl-page"><a class="btn ghost sm ev-back" href="${placeHref({ s: p.setting })}">${ic.back}${PLACE_SETTING[p.setting]}</a>
    ${p.photos.length ? `<div class="pl-gal ${p.photos.length === 1 ? 'one' : ''}">${p.photos.map((x, i) => `<figure><button type="button" data-ph="${i}" aria-label="Открыть фото ${i + 1}${x.caption ? ': ' + esc(x.caption) : ''}"><img ${S.srcAttrs(x.image, '(max-width: 700px) 86vw, 520px', esc)} alt="${esc(x.caption || p.name)}" ${i > 1 ? 'loading="lazy"' : ''} decoding="async"></button>${x.caption ? `<figcaption>${esc(x.caption)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
    <h1>${esc(p.name)}</h1>
    <p class="muted">${PLACE_ONE[p.setting]}, ${esc(where)}</p>
    <div class="acts pl-acts">${p.bookingUrl ? `<a class="btn primary" href="${esc(p.bookingUrl)}" target="_blank" rel="noopener noreferrer nofollow">${ic.link}Записаться: ${esc(bookingText(p.bookingUrl))}</a>` : ''}
      ${p.mapUrl ? `<a class="btn" href="${esc(p.mapUrl)}" target="_blank" rel="noopener noreferrer nofollow">${ic.pin}На карте</a>` : ''}
      <button class="btn ghost" id="plShare">${ic.share}Поделиться</button>
      ${own ? `<button class="btn ghost" id="plEdit">${ic.edit}Изменить</button><button class="btn ghost danger" id="plDel">${ic.trash}Удалить</button>` : ''}</div>
    <dl class="ev-facts">${fact('', studio ? 'Стоимость' : 'Доступ', studio ? p.priceNote || 'Уточняйте у студии' : PLACE_ACCESS[p.access] + (p.priceNote ? ': ' + p.priceNote : ''))}
      ${fact(ic.clock, 'Когда можно снимать', p.hours)}${fact(ic.pin, 'Адрес', p.address)}${p.stepFree ? fact('', 'Проход', 'Без ступенек') : ''}</dl>
    ${p.description ? `<section class="ev-sec"><h2 class="h4">Описание</h2><p style="white-space:pre-wrap">${esc(p.description)}</p></section>` : ''}
    ${p.tags.length ? `<section class="ev-sec"><h2 class="h4">Теги</h2><div class="pl-tags">${p.tags.map((t) => `<a class="chip" href="${placeHref({ t })}">${esc(t)}</a>`).join('')}</div></section>` : ''}
    <section class="ev-sec">${p.author ? who(p.author, 'добавил(а) ' + ago(p.createdAt)) : ''}
      <p class="small muted" style="margin-top:10px">${studio ? 'Свободное время, цену и правила уточняйте у самой студии.' : 'Перед съёмкой проверьте, не изменились ли доступ и часы.'}</p>
      ${p.author && !own ? `<div class="acts"><a class="btn sm ghost" href="#/messages/${encodeURIComponent(p.author.username)}">${ic.mail}Спросить у @${esc(p.author.username)}</a><button class="btn sm ghost" data-report="user:${p.authorId}">${ic.flag}Пожаловаться</button></div>` : ''}</section></div>`;
  bindReports(view());
  $$('[data-ph]').forEach((b) => (b.onclick = () => openPhotos(p.photos, +b.dataset.ph)));
  $('#plShare').onclick = () => share(`#/places/${p.id}`, p.name);
  $('#plEdit')?.addEventListener('click', () => openPlaceForm(p));
  $('#plDel')?.addEventListener('click', confirmTwice(async () => {
    await api('/places/' + p.id, { method: 'DELETE' });
    toast('Локация удалена');
    location.hash = placeHref({ s: p.setting });
  }, 'Нажмите ещё раз, чтобы удалить локацию'));
  document.title = `${p.name} — Cosplaygram`;
}
function openPlaceForm(p = null, setting = '') {
  const photos = p ? p.photos.map((x) => ({ ...x })) : [];
  const kind = p?.setting || setting || 'studio';
  const more = p && (p.address || p.hours || p.mapUrl || p.stepFree);
  const o = openOverlay(sheet(p ? 'Изменить локацию' : 'Новая локация', `<form class="form" id="plF" novalidate>
    <fieldset class="field ne-group"><legend class="sr-only">Что добавляете</legend><div class="seg">${Object.entries(PLACE_ONE).map(([k, t]) => `<label><input type="radio" name="setting" value="${k}" ${k === kind ? 'checked' : ''}><span>${k === 'outdoor' ? 'Место на улице' : t}</span></label>`).join('')}</div></fieldset>
    <div class="field"><span class="label" id="plPhT"></span><div id="plPh" role="group" aria-labelledby="plPhT"></div></div>
    <div class="field"><label for="pl-n">Название</label><input class="input" id="pl-n" name="name" required maxlength="100" value="${esc(p?.name || '')}"></div>
    <div class="row"><div class="field"><label for="pl-c">Город</label><input class="input" id="pl-c" name="city" required maxlength="40" value="${esc(p?.city || state.me?.city || '')}"></div>
      <div class="field"><label for="pl-co">Страна</label><select class="input" id="pl-co" name="country">${countryOptions(p?.country || state.me?.country || '', 'Не указана')}</select></div></div>
    <div class="field" data-only="studio"><label for="pl-b">Instagram студии</label><input class="input" id="pl-b" name="bookingUrl" maxlength="300" autocapitalize="none" autocorrect="off" spellcheck="false" inputmode="url" placeholder="@ник или ссылка" value="${esc(p?.bookingUrl ? (/instagram\.com/.test(p.bookingUrl) ? bookingText(p.bookingUrl) : p.bookingUrl) : '')}">
      <span class="hint">По этой ссылке будут записываться. Нет Instagram — вставьте ссылку на сайт</span></div>
    <div class="field"><label for="pl-t">Теги <span class="muted">(через запятую)</span></label><input class="input" id="pl-t" name="tags" maxlength="250" autocapitalize="none" placeholder="Какое там настроение" value="${esc(p?.tags.join(', ') || '')}">
      <div class="pl-tags pick" id="plTags" role="group" aria-label="Подсказки тегов"></div></div>
    <div class="field" data-only="outdoor"><label for="pl-ac">Доступ</label><select class="input" id="pl-ac" name="access">${Object.entries(PLACE_ACCESS).map(([k, t]) => `<option value="${k}" ${k === (p?.access || 'free') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="field" id="plPriceBox"><label for="pl-pr" id="plPrT"></label><input class="input" id="pl-pr" name="priceNote" maxlength="120" value="${esc(p?.priceNote || '')}"></div>
    <div class="field"><label for="pl-d">Описание <span class="muted" id="plDo"></span></label><textarea class="input" id="pl-d" name="description" maxlength="1500">${esc(p?.description || '')}</textarea></div>
    <details class="pl-more" ${more ? 'open' : ''}><summary>Адрес, часы и карта</summary>
      <div class="field"><label for="pl-a">Адрес или ориентир</label><input class="input" id="pl-a" name="address" maxlength="160" value="${esc(p?.address || '')}"></div>
      <div class="field"><label for="pl-h">Когда можно снимать</label><input class="input" id="pl-h" name="hours" maxlength="120" placeholder="Ежедневно 9:00–21:00" value="${esc(p?.hours || '')}"></div>
      <div class="field"><label for="pl-m">Ссылка на карту</label><input class="input" id="pl-m" name="mapUrl" type="url" inputmode="url" placeholder="https://2gis.kz/…" value="${esc(p?.mapUrl || '')}"></div>
      <label class="check"><input type="checkbox" name="stepFree" ${p?.stepFree ? 'checked' : ''}> Можно пройти без ступенек (коляска, тяжёлый реквизит)</label></details>
    <p class="error" id="plE" role="alert" hidden></p><button class="btn primary lg block" id="plB">${p ? 'Сохранить' : 'Добавить локацию'}</button></form>`));
  const f = $('#plF', o), err = $('#plE', o);
  const picker = photoPicker($('#plPh', o), photos, { max: 12, caption: () => (f.setting.value === 'studio' ? 'Название зала' : 'Подпись') });
  const isStudio = () => f.setting.value === 'studio';
  const tagsNow = () => [...new Set(f.tags.value.split(',').map((t) => t.replace(/^[\s#]+/, '').trim().toLowerCase()).filter(Boolean))];
  const drawTags = () => {
    const on = tagsNow();
    $('#plTags', o).innerHTML = PLACE_TAGS[f.setting.value].map((t) => `<button type="button" class="chip ${on.includes(t) ? 'on' : ''}" data-tag="${t}" aria-pressed="${on.includes(t)}">${t}</button>`).join('');
  };
  const sync = () => {
    const st = isStudio();
    $$('[data-only]', o).forEach((x) => (x.hidden = x.dataset.only !== f.setting.value));
    $('#plPhT', o).innerHTML = st ? 'Фото залов' : 'Фото места <span class="muted">(необязательно)</span>';
    $('#plPrT', o).textContent = st ? 'Сколько стоит' : 'Стоимость или условия';
    f.priceNote.placeholder = st ? 'от 8 000 ₸ в час' : '500 ₸ за вход, нужно разрешение охраны';
    $('#plPriceBox', o).hidden = !st && f.access.value === 'free';
    f.description.placeholder = st ? 'Сколько залов, какой свет, есть ли гримёрка и реквизит' : 'Что там снимать, где лучше свет, есть ли где переодеться';
    $('#plDo', o).textContent = st ? '(необязательно)' : '';
    drawTags();
    picker.redraw();
  };
  $$('[name=setting]', o).forEach((r) => r.addEventListener('change', sync));
  f.access.addEventListener('change', sync);
  f.tags.addEventListener('input', drawTags);
  $('#plTags', o).onclick = (e) => {
    const t = e.target.closest('[data-tag]')?.dataset.tag;
    if (!t) return;
    const on = tagsNow();
    if (!on.includes(t) && on.length >= 10) return toast('Не больше 10 тегов');
    f.tags.value = (on.includes(t) ? on.filter((x) => x !== t) : [...on, t]).join(', ');
    f.tags.dispatchEvent(new Event('input', { bubbles: true }));
    $(`[data-tag="${t}"]`, o).focus({ preventScroll: true });
  };
  sync();
  const forget = p ? () => {} : S.keepForm(f, 'place', { lost: 'Фото нужно выбрать заново.' });
  f.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    const btn = $('#plB', o);
    const fail = (m, el) => { btn.disabled = false; err.textContent = m; err.hidden = false; (el || err).scrollIntoView({ block: 'center' }); el?.focus?.({ preventScroll: true }); };
    btn.disabled = true;
    await picker.ready();
    const fd = Object.fromEntries(new FormData(f));
    const st = fd.setting === 'studio';
    const body = { ...fd, stepFree: !!fd.stepFree, photos, tags: tagsNow(), priceNote: !st && fd.access === 'free' ? '' : fd.priceNote, bookingUrl: st ? fd.bookingUrl.trim() : '' };
    if (body.mapUrl && !/^https?:\/\//.test(body.mapUrl)) body.mapUrl = 'https://' + body.mapUrl;
    // те же проверки, что на сервере: ошибка видна сразу и у нужного поля
    if (st && !photos.length) return fail('Добавьте хотя бы одно фото зала', $('[data-ppadd]', o));
    if (!body.name.trim()) return fail('Укажите название', f.name);
    if (!body.city.trim()) return fail('Укажите город', f.city);
    if (st && !body.bookingUrl) return fail('Укажите Instagram студии или ссылку, где записаться', f.bookingUrl);
    if (!photos.length && body.description.trim().length < 20) return fail('Добавьте фото или опишите место хотя бы парой предложений', f.description);
    try {
      const r = await api(p ? '/places/' + p.id : '/places', { method: p ? 'PUT' : 'POST', body });
      forget();
      closeOverlay({ silent: true });
      toast(p ? 'Сохранено' : 'Локация добавлена');
      if (p) route(); else location.hash = '#/places/' + r.id;
    } catch (x) { fail(x.message); }
  };
}

/* ================= прокат и барахолка ================= */
const MK_KIND = { sale: 'Барахолка', rent: 'Прокат' };
const MK_CAT = { costume: 'Костюмы', wig: 'Парики', props: 'Реквизит', armor: 'Броня', shoes: 'Обувь', accessories: 'Аксессуары', lenses: 'Линзы', materials: 'Материалы', other: 'Другое' };
const MK_COND = { new: 'Новое', like_new: 'Как новое', good: 'Хорошее', fair: 'Есть следы носки' };
const MK_DELIVERY = { pickup: 'Самовывоз', meet: 'Встреча в городе', courier: 'Курьер', post: 'Почта' };
const MK_STATUS = { sale: { active: 'В продаже', reserved: 'Забронировано', sold: 'Продано' }, rent: { active: 'Можно арендовать', rented: 'Сейчас сдано', paused: 'Пауза' } };
const money = (n, c) => (n ? `${n.toLocaleString('ru-RU')} ${CUR[c] || c}` : 'Бесплатно или договорная');
// Доступно ли для проката: в выбранный день — по датам доступности; без дня — не сдано и срок не истёк
const rentFreeOn = (l, day, today) => l.status === 'active' && (day ? (!l.availableFrom || l.availableFrom <= day) && (!l.availableTo || l.availableTo >= day) : !l.availableTo || l.availableTo >= today);

async function pageMarket(params) {
  const kind = params.get('k') === 'rent' ? 'rent' : 'sale';
  const f = {
    city: params.get('city') || '', cat: MK_CAT[params.get('cat')] ? params.get('cat') : '', cond: MK_COND[params.get('cond')] ? params.get('cond') : '',
    dlv: MK_DELIVERY[params.get('dlv')] ? params.get('dlv') : '', min: Number(params.get('min')) || 0, max: Number(params.get('max')) || 0,
    avail: params.get('avail') !== '0', day: /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') || '') ? params.get('day') : '', q: params.get('q') || '',
  };
  let listings;
  try { ({ listings } = await api('/listings?kind=' + kind)); }
  catch (e) { view().innerHTML = `<div class="narrow"><div class="empty" role="alert"><h2>Объявления не загрузились</h2><p>${esc(e.message)}</p><button class="btn" id="mkRetry">Повторить</button></div></div>`; $('#mkRetry').onclick = () => route(); return; }
  const href = (o) => {
    const v = { k: kind, ...f, ...o };
    const q = new URLSearchParams();
    if (v.k === 'rent') q.set('k', 'rent');
    for (const key of ['city', 'cat', 'cond', 'dlv', 'q']) if (v[key]) q.set(key, v[key]);
    if (v.min) q.set('min', v.min);
    if (v.max) q.set('max', v.max);
    if (!v.avail) q.set('avail', '0');
    if (v.day && v.k === 'rent') q.set('day', v.day);
    const s = q.toString();
    return '#/market' + (s ? '?' + s : '');
  };
  const today = todayLocal();
  const cities = Object.entries(listings.reduce((m, l) => ((m[l.city] = (m[l.city] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const t = f.q.toLowerCase();
  const list = listings.filter((l) => (!f.city || l.city === f.city) && (!f.cat || l.category === f.cat) && (!f.cond || l.condition === f.cond) && (!f.dlv || l.delivery.includes(f.dlv))
    && (!f.min || l.price >= f.min) && (!f.max || l.price <= f.max)
    && (!f.avail || (kind === 'rent' ? rentFreeOn(l, f.day, today) : l.status !== 'sold'))
    && (!t || [l.title, l.description, l.size].join(' ').toLowerCase().includes(t)));
  const sel = (name, label, map, cur) => `<label class="fsel mk-sel"><span class="sr-only">${label}</span><select data-f="${name}" aria-label="${label}"><option value="">${label}: все</option>${Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('')}</select>${ic.down}</label>`;
  view().innerHTML = `<div class="page-head"><div><h1>${MK_KIND[kind]}</h1><p class="muted">${kind === 'rent' ? 'Костюмы, парики и реквизит напрокат — на фестиваль или фотосет.' : 'Продайте костюм, который уже отслужил, или найдите готовый образ.'}</p></div>
      <div class="head-acts"><button class="btn primary" id="mkAdd">${ic.plus}${kind === 'rent' ? 'Сдать в прокат' : 'Продать вещь'}</button></div></div>
    <div class="filters">${textTabs('Раздел', [['#/market', 'Барахолка', kind === 'sale'], ['#/market?k=rent', 'Прокат', kind === 'rent']])}</div>
    <form class="mk-filters" id="mkF" role="search">
      <input class="input" type="search" name="q" value="${esc(f.q)}" placeholder="Что ищете: парик, плащ, катана…" aria-label="Поиск по объявлениям">
      <div class="mk-row">${sel('cat', 'Категория', MK_CAT, f.cat)}${sel('cond', 'Состояние', MK_COND, f.cond)}${sel('dlv', 'Передача', MK_DELIVERY, f.dlv)}</div>
      <div class="mk-row"><label class="mk-price"><span>Цена${kind === 'rent' ? ' за день' : ''} от</span><input class="input sm num" type="number" min="0" inputmode="numeric" name="min" value="${f.min || ''}"></label>
        <label class="mk-price"><span>до</span><input class="input sm num" type="number" min="0" inputmode="numeric" name="max" value="${f.max || ''}"></label>
        ${kind === 'rent' ? `<label class="mk-price"><span>Свободно на</span><input class="input sm" type="date" name="day" min="${today}" value="${f.day}"></label>` : ''}
        <button class="btn sm">Показать</button></div>
    </form>
    <div class="fbar" role="group" aria-label="Город и наличие">
      ${cities.length ? navSelect('Город', [[href({ city: '' }), 'Все города', !f.city], ...cities.map((c) => [href({ city: c }), c, c === f.city])]) : ''}
      <a class="chip ${f.avail ? 'on' : ''}" href="${href({ avail: !f.avail })}"${f.avail ? ' aria-current="true"' : ''}>${kind === 'rent' ? 'Только свободные' : 'Скрыть проданные'}</a></div>
    <p class="small muted mk-found" role="status">${list.length ? `${list.length} ${plural(list.length, 'объявление', 'объявления', 'объявлений')}` : ''}</p>
    <div class="mk-grid">${list.map((l) => mkCard(l, today)).join('') || `<div class="empty"><h2>${listings.length ? 'По фильтрам ничего нет' : 'Объявлений пока нет'}</h2>
      <p>${listings.length ? 'Измените фильтры или загляните позже.' : kind === 'rent' ? 'Сдайте свой костюм в прокат — кому-то он нужен на ближайший фестиваль.' : 'Разместите первое объявление.'}</p>
      <div class="row">${listings.length ? `<a class="btn sm" href="#/market${kind === 'rent' ? '?k=rent' : ''}">Сбросить фильтры</a>` : ''}</div></div>`}</div>`;
  $('#mkAdd').onclick = () => openListingForm(kind);
  const go = () => {
    const fd = Object.fromEntries(new FormData($('#mkF')));
    $$('[data-f]').forEach((s) => (fd[s.dataset.f] = s.value));
    location.hash = href({ q: fd.q.trim(), min: Number(fd.min) || 0, max: Number(fd.max) || 0, day: fd.day || '', cat: fd.cat, cond: fd.cond, dlv: fd.dlv });
  };
  $('#mkF').onsubmit = (e) => { e.preventDefault(); go(); };
  $$('[data-f]').forEach((s) => (s.onchange = go));
}
function mkCard(l, today) {
  const st = MK_STATUS[l.kind][l.status];
  const off = l.status !== 'active';
  return `<a class="mk-card ${off ? 'is-off' : ''}" href="#/market/${l.id}"><span class="mk-img"><img ${S.srcAttrs(l.images[0], '(max-width: 700px) 50vw, 280px', esc)} alt="" loading="lazy" decoding="async">${off ? `<span class="pill dark">${st}</span>` : ''}</span>
    <b class="num mk-price-t">${money(l.price, l.currency)}${l.kind === 'rent' && l.price ? ' / день' : ''}</b>
    <span class="mk-t">${esc(l.title)}</span>
    <span class="small muted">${esc(l.city)} · ${MK_COND[l.condition] || ''}${l.kind === 'rent' ? (l.availableTo && l.availableTo < today ? ' · срок истёк' : l.availableFrom > today ? ` · с ${l.availableFrom.slice(8)}.${l.availableFrom.slice(5, 7)}` : '') : ''}</span></a>`;
}
async function pageListing(id) {
  let l;
  try { ({ listing: l } = await api('/listings/' + id)); }
  catch (e) { if (!isGone(e)) throw e; view().innerHTML = `<div class="narrow"><div class="empty"><h2>Объявление не найдено</h2><p>${esc(e.message)}</p><a class="btn" href="#/market">Все объявления</a></div></div>`; return; }
  const own = state.me && (state.me.id === l.authorId || isMod(state.me));
  const rent = l.kind === 'rent';
  const fmt = (d) => d.split('-').reverse().join('.');
  const avail = rent ? (l.availableFrom || l.availableTo ? `${l.availableFrom ? 'с ' + fmt(l.availableFrom) : ''}${l.availableTo ? ' по ' + fmt(l.availableTo) : ''}` : 'Без ограничений по датам') : '';
  view().innerHTML = `<div class="narrow mk-page"><a class="link small" href="#/market${rent ? '?k=rent' : ''}">${ic.back}${MK_KIND[l.kind]}</a>
    <div class="mk-gallery">${l.images.map((im, i) => `<img src="${esc(im)}" alt="${esc(l.title)}, фото ${i + 1}" ${i ? 'loading="lazy"' : ''}>`).join('')}</div>
    <div class="ev-meta"><span class="pill ${l.status === 'active' ? 'ok-pill' : ''}">${MK_STATUS[l.kind][l.status]}</span><span class="etype">${MK_CAT[l.category]}</span></div>
    <h1 style="margin:6px 0 4px">${esc(l.title)}</h1>
    <p class="mk-big num">${money(l.price, l.currency)}${rent && l.price ? ' за день' : ''}</p>
    <dl class="ev-facts">
      <div><dt>Состояние</dt><dd>${MK_COND[l.condition] || '—'}</dd></div>
      ${l.size ? `<div><dt>Размер</dt><dd>${esc(l.size)}</dd></div>` : ''}
      <div><dt>${ic.pin}Город</dt><dd>${esc([l.city, C.name(l.country)].filter(Boolean).join(', '))}</dd></div>
      <div><dt>Передача</dt><dd>${l.delivery.map((d) => MK_DELIVERY[d]).join(', ')}</dd></div>
      ${rent ? `<div><dt>Залог</dt><dd>${l.deposit ? money(l.deposit, l.currency) : 'Без залога'}</dd></div><div><dt>${ic.calendar}Доступно</dt><dd>${avail}</dd></div>` : ''}
    </dl>
    ${l.description ? `<section class="ev-sec"><h2 class="h4">Описание</h2><p style="white-space:pre-wrap">${esc(l.description)}</p></section>` : ''}
    <section class="ev-sec">${who(l.author, 'разместил(а) ' + ago(l.createdAt))}
      <div class="acts" style="margin-top:10px">${own ? '' : `<a class="btn primary" href="#/messages/${encodeURIComponent(l.author.username)}">${ic.mail}Написать продавцу</a>`}
        ${own ? `<label class="mk-sel"><span class="sr-only">Статус</span><select class="input sm" id="mkSt" aria-label="Статус объявления">${Object.entries(MK_STATUS[l.kind]).map(([k, v]) => `<option value="${k}" ${k === l.status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <button class="btn sm ghost" id="mkEdit">${ic.edit}Изменить</button><button class="btn sm ghost danger" id="mkDel">${ic.trash}Удалить</button>`
          : `<button class="btn sm ghost" data-report="user:${l.authorId}">${ic.flag}Пожаловаться</button>`}</div>
      <p class="small muted" style="margin-top:10px">Договаривайтесь в личных сообщениях. Не переводите предоплату незнакомым людям и не отправляйте данные карты — лучше встречайтесь лично или пользуйтесь доставкой с оплатой при получении.</p></section></div>`;
  bindReports(view());
  $('#mkSt')?.addEventListener('change', async (e) => { try { await api(`/listings/${l.id}/status`, { body: { status: e.target.value } }); toast('Статус обновлён'); } catch (x) { toast(x.message); route(); } });
  $('#mkEdit')?.addEventListener('click', () => openListingForm(l.kind, l));
  $('#mkDel')?.addEventListener('click', confirmTwice(async () => {
    await api('/listings/' + l.id, { method: 'DELETE' });
    toast('Объявление удалено');
    location.hash = '#/market' + (rent ? '?k=rent' : '');
  }, 'Нажмите ещё раз, чтобы удалить объявление'));
  document.title = `${l.title} — Cosplaygram`;
}
// Форма объявления: общие поля + поля только для проката (залог, даты доступности)
function openListingForm(kind, l = null) {
  const rent = kind === 'rent';
  const imgs = l ? l.images.map((image) => ({ image })) : [];
  const o = openOverlay(sheet(l ? 'Изменить объявление' : rent ? 'Сдать в прокат' : 'Продать вещь', `<form class="form" id="lsF" novalidate>
    <div class="field"><span class="label" id="lsPhT">Фото</span><div id="lsImgs" role="group" aria-labelledby="lsPhT"></div></div>
    <div class="field"><label for="ls-t">Что ${rent ? 'сдаёте' : 'продаёте'}</label><input class="input" id="ls-t" name="title" required maxlength="100" placeholder="Парик Фрирен, серебристый, 80 см" value="${esc(l?.title || '')}"></div>
    <div class="row"><div class="field"><label for="ls-c">Категория</label><select class="input" id="ls-c" name="category">${Object.entries(MK_CAT).map(([k, v]) => `<option value="${k}" ${k === (l?.category || 'costume') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="ls-co">Состояние</label><select class="input" id="ls-co" name="condition" required><option value="">Выберите</option>${Object.entries(MK_COND).map(([k, v]) => `<option value="${k}" ${k === l?.condition ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label for="ls-p">Цена${rent ? ' за день' : ''}</label><input class="input num" id="ls-p" name="price" type="number" min="0" inputmode="numeric" placeholder="0 — договорная" value="${l?.price ?? ''}"></div>
      <div class="field" style="flex:0 1 120px"><label for="ls-cur">Валюта</label><select class="input" id="ls-cur" name="currency">${Object.keys(CUR).map((c) => `<option value="${c}" ${c === (l?.currency || 'KZT') ? 'selected' : ''}>${CUR[c]}</option>`).join('')}</select></div></div>
    ${rent ? `<div class="row"><div class="field"><label for="ls-dp">Залог <span class="muted">(0 — без залога)</span></label><input class="input num" id="ls-dp" name="deposit" type="number" min="0" inputmode="numeric" value="${l?.deposit ?? ''}"></div></div>
      <div class="row"><div class="field"><label for="ls-af">Доступно с</label><input class="input" id="ls-af" name="availableFrom" type="date" value="${esc(l?.availableFrom || '')}"></div>
        <div class="field"><label for="ls-at">по</label><input class="input" id="ls-at" name="availableTo" type="date" value="${esc(l?.availableTo || '')}"></div></div>` : ''}
    <div class="row"><div class="field"><label for="ls-sz">Размер <span class="muted">(необязательно)</span></label><input class="input" id="ls-sz" name="size" maxlength="40" placeholder="S, 44, обхват груди 90" value="${esc(l?.size || '')}"></div></div>
    <div class="row"><div class="field"><label for="ls-cn">Страна</label><select class="input" id="ls-cn" name="country">${countryOptions(l?.country || state.me?.country || '', 'Не указана')}</select></div>
      <div class="field"><label for="ls-ci">Город</label><input class="input" id="ls-ci" name="city" required maxlength="40" value="${esc(l?.city || state.me?.city || '')}"></div></div>
    <fieldset class="field ne-group"><legend class="label">Как передадите</legend><div class="chips wrap">${Object.entries(MK_DELIVERY).map(([k, v]) => `<label class="chip-check"><input type="checkbox" name="delivery" value="${k}" ${l ? (l.delivery.includes(k) ? 'checked' : '') : k === 'meet' ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></fieldset>
    <div class="field"><label for="ls-d">Описание</label><textarea class="input" id="ls-d" name="description" maxlength="2000" placeholder="Персонаж, что входит в комплект, недочёты, ${rent ? 'условия возврата и чистки' : 'почему продаёте'}">${esc(l?.description || '')}</textarea></div>
    <p class="error" id="lsE" role="alert" hidden></p><button class="btn primary lg block" id="lsB">${l ? 'Сохранить' : 'Разместить объявление'}</button></form>`));
  const f = $('#lsF', o), err = $('#lsE', o);
  const picker = photoPicker($('#lsImgs', o), imgs, { max: 5 });
  const forget = l ? () => {} : S.keepForm(f, 'listing:' + kind, { lost: 'Фото нужно выбрать заново.' });
  f.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
    const fd = Object.fromEntries(new FormData(f));
    await picker.ready();
    const body = { ...fd, kind, delivery: $$('[name=delivery]:checked', o).map((x) => x.value), images: imgs.map((x) => x.image), status: l?.status };
    if (!imgs.length) return fail('Добавьте хотя бы одно фото вещи');
    if (!body.title.trim()) return fail('Напишите, что предлагаете');
    if (!body.condition) return fail('Укажите состояние');
    if (!body.city.trim()) return fail('Укажите город');
    if (!body.delivery.length) return fail('Выберите хотя бы один способ передачи');
    if (rent && body.availableFrom && body.availableTo && body.availableTo < body.availableFrom) return fail('«По» не может быть раньше «с»');
    $('#lsB', o).disabled = true;
    try {
      const r = await api(l ? '/listings/' + l.id : '/listings', { method: l ? 'PUT' : 'POST', body });
      forget();
      closeOverlay({ silent: true });
      toast(l ? 'Сохранено' : 'Объявление размещено');
      if (l) route(); else location.hash = '#/market/' + r.id;
    } catch (x) { $('#lsB', o).disabled = false; fail(x.message); }
  };
}
