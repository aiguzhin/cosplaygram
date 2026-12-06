/* Cosplaygram — каталоги: локации для съёмок, прокат и барахолка.
   Пользуется общими помощниками из app.js: api, $, $$, esc, ic, sheet, openOverlay, closeOverlay, toast, route, readImage… */

/* ================= локации для съёмок ================= */
const PLACE_SETTING = { outdoor: 'На улице', indoor: 'В помещении', studio: 'Фотостудия' };
const PLACE_ACCESS = { free: 'Свободный вход', paid: 'Платно', permission: 'По договорённости' };

async function pagePlaces(params) {
  const city = params.get('city') || '';
  const setting = PLACE_SETTING[params.get('s')] ? params.get('s') : '';
  const access = PLACE_ACCESS[params.get('a')] ? params.get('a') : '';
  const stepFree = params.get('sf') === '1';
  view().innerHTML = '<div class="narrow"><div class="page-head"><div><h1>Локации для съёмок</h1></div></div><p class="muted" role="status">Загружаем локации…</p></div>';
  let places;
  try { ({ places } = await api('/places')); }
  catch (e) { view().innerHTML = `<div class="narrow"><div class="empty" role="alert"><h2>Локации не загрузились</h2><p>${esc(e.message)}</p><button class="btn" id="plRetry">Повторить</button></div></div>`; $('#plRetry').onclick = () => route(); return; }
  const href = (o) => {
    const v = { city, s: setting, a: access, sf: stepFree, ...o };
    const q = new URLSearchParams();
    if (v.city) q.set('city', v.city);
    if (v.s) q.set('s', v.s);
    if (v.a) q.set('a', v.a);
    if (v.sf) q.set('sf', '1');
    const str = q.toString();
    return '#/places' + (str ? '?' + str : '');
  };
  const cities = Object.entries(places.reduce((m, p) => ((m[p.city] = (m[p.city] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const list = places.filter((p) => (!city || p.city === city) && (!setting || p.setting === setting) && (!access || p.access === access) && (!stepFree || p.stepFree));
  const chip = (on, h, t) => `<a class="chip ${on ? 'on' : ''}" href="${h}"${on ? ' aria-current="true"' : ''}>${t}</a>`;
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>Локации для съёмок</h1><p class="muted">Парки, улицы, студии и интерьеры, где удобно снимать косплей. Добавляют фотографы и косплееры.</p></div>
      <button class="btn primary" id="plAdd">${ic.plus}Добавить локацию</button></div>
    ${cities.length ? `<div class="chips" role="group" aria-label="Город" style="margin-bottom:6px">${chip(!city, href({ city: '' }), 'Все города')}${cities.map((c) => chip(c === city, href({ city: c }), esc(c))).join('')}</div>` : ''}
    <div class="chips" role="group" aria-label="Где снимать" style="margin-bottom:6px">${chip(!setting, href({ s: '' }), 'Любые')}${Object.entries(PLACE_SETTING).map(([k, t]) => chip(k === setting, href({ s: k }), t)).join('')}</div>
    <div class="chips" role="group" aria-label="Доступ" style="margin-bottom:10px">${chip(!access, href({ a: '' }), 'Любой доступ')}${Object.entries(PLACE_ACCESS).map(([k, t]) => chip(k === access, href({ a: k }), t)).join('')}${chip(stepFree, href({ sf: !stepFree }), '♿ Без ступенек')}</div>
    <p class="small muted" role="status">${list.length ? `${list.length} ${plural(list.length, 'локация', 'локации', 'локаций')}` : ''}</p>
    <div class="places">${list.map(placeCard).join('') || `<div class="empty"><h2>${places.length ? 'С такими фильтрами локаций нет' : 'Локаций пока нет'}</h2>
      <p>${places.length ? 'Измените фильтры или добавьте место, которое знаете.' : 'Знаете красивое место для съёмок? Добавьте его — пригодится фотографам и косплеерам.'}</p>
      <div class="row">${places.length ? '<a class="btn sm" href="#/places">Сбросить фильтры</a>' : ''}<button class="btn sm primary" data-pladd>Добавить локацию</button></div></div>`}</div></div>`;
  $('#plAdd').onclick = () => openPlaceForm();
  $('[data-pladd]')?.addEventListener('click', () => openPlaceForm());
  $$('[data-editpl]').forEach((b) => (b.onclick = () => openPlaceForm(places.find((p) => p.id === b.dataset.editpl))));
  $$('[data-delpl]').forEach((b) => (b.onclick = confirmTwice(async () => {
    await api('/places/' + b.dataset.delpl, { method: 'DELETE' });
    toast('Локация удалена');
    route();
  }, 'Нажмите ещё раз, чтобы удалить локацию')));
}
function placeCard(p) {
  const own = state.me && (state.me.id === p.authorId || isMod(state.me));
  return `<article class="place">${p.image ? `<img class="pl-img" src="${esc(p.image)}" alt="" loading="lazy">` : `<span class="pl-img pl-none" aria-hidden="true">${ic.pin}</span>`}
    <div class="pl-body"><div class="ev-meta"><span class="etype">${PLACE_SETTING[p.setting]}</span><span class="pill ${p.access === 'free' ? 'ok-pill' : ''}">${PLACE_ACCESS[p.access]}${p.priceNote ? ': ' + esc(p.priceNote) : ''}</span>${p.stepFree ? '<span class="pill">♿ Без ступенек</span>' : ''}</div>
      <h2 class="h3">${esc(p.name)}</h2>
      <p class="small muted">${[p.city, C.name(p.country)].filter(Boolean).map(esc).join(', ')}${p.address ? ' · ' + esc(p.address) : ''}</p>
      <p class="small pl-desc">${esc(p.description)}</p>
      ${p.hours ? `<p class="small"><b>Когда можно:</b> ${esc(p.hours)}</p>` : ''}
      <div class="acts">${p.mapUrl ? `<a class="btn sm ghost" href="${esc(p.mapUrl)}" target="_blank" rel="noopener noreferrer nofollow">${ic.pin}На карте</a>` : ''}
        ${p.author ? `<a class="btn sm ghost" href="#/messages/${encodeURIComponent(p.author.username)}">${ic.mail}Спросить у @${esc(p.author.username)}</a>` : ''}
        ${own ? `<button class="btn sm ghost" data-editpl="${p.id}" aria-label="Изменить «${esc(p.name)}»">${ic.edit}</button><button class="btn sm ghost danger" data-delpl="${p.id}" aria-label="Удалить «${esc(p.name)}»">${ic.trash}</button>` : ''}</div></div></article>`;
}
function openPlaceForm(p = null) {
  let image = null;
  const o = openOverlay(sheet(p ? 'Изменить локацию' : 'Новая локация', `<form class="form" id="plF" novalidate>
    <div class="field"><label for="pl-n">Название</label><input class="input" id="pl-n" name="name" required maxlength="100" placeholder="Ботанический сад, аллея с сакурами" value="${esc(p?.name || '')}"></div>
    <div class="row"><div class="field"><label for="pl-co">Страна</label><select class="input" id="pl-co" name="country">${countryOptions(p?.country || state.me?.country || '', 'Не указана')}</select></div>
      <div class="field"><label for="pl-c">Город</label><input class="input" id="pl-c" name="city" required maxlength="40" value="${esc(p?.city || state.me?.city || '')}"></div></div>
    <div class="field"><label for="pl-a">Адрес или ориентир <span class="muted">(необязательно)</span></label><input class="input" id="pl-a" name="address" maxlength="160" value="${esc(p?.address || '')}"></div>
    <div class="field"><label for="pl-d">Описание</label><textarea class="input" id="pl-d" name="description" required maxlength="1500" placeholder="Что там снимать, где лучше свет, есть ли где переодеться">${esc(p?.description || '')}</textarea></div>
    <div class="row"><div class="field"><label for="pl-s">Где</label><select class="input" id="pl-s" name="setting">${Object.entries(PLACE_SETTING).map(([k, t]) => `<option value="${k}" ${k === (p?.setting || 'outdoor') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label for="pl-ac">Доступ</label><select class="input" id="pl-ac" name="access">${Object.entries(PLACE_ACCESS).map(([k, t]) => `<option value="${k}" ${k === (p?.access || 'free') ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="field" id="plPriceBox"><label for="pl-pr">Стоимость или условия</label><input class="input" id="pl-pr" name="priceNote" maxlength="120" placeholder="5 000 ₸ в час / нужно разрешение охраны" value="${esc(p?.priceNote || '')}"></div>
    <div class="field"><label for="pl-h">Когда можно снимать <span class="muted">(необязательно)</span></label><input class="input" id="pl-h" name="hours" maxlength="120" placeholder="Ежедневно 9:00–21:00, лучше утром" value="${esc(p?.hours || '')}"></div>
    <label class="check"><input type="checkbox" name="stepFree" ${p?.stepFree ? 'checked' : ''}> Можно пройти без ступенек (коляска, тяжёлый реквизит)</label>
    <div class="field"><label for="pl-m">Ссылка на карту <span class="muted">(необязательно)</span></label><input class="input" id="pl-m" name="mapUrl" type="url" inputmode="url" placeholder="https://2gis.kz/…" value="${esc(p?.mapUrl || '')}"></div>
    <div class="field"><label for="pl-i">Фото места <span class="muted">(своё; необязательно)</span></label><input class="input" id="pl-i" type="file" accept="image/*">
      ${p?.image ? `<label class="check"><input type="checkbox" name="removeImage"> Убрать текущее фото</label>` : ''}</div>
    <p class="error" id="plE" role="alert" hidden></p><button class="btn primary lg block" id="plB">${p ? 'Сохранить' : 'Добавить локацию'}</button></form>`));
  const f = $('#plF', o), err = $('#plE', o);
  const syncPrice = () => { $('#plPriceBox', o).hidden = f.access.value === 'free'; };
  f.access.onchange = syncPrice; syncPrice();
  // фото обрабатывается в фоне; при сохранении дожидаемся его
  let reading = Promise.resolve();
  $('#pl-i', o).onchange = (e) => {
    reading = (async () => { try { image = e.target.files[0] ? await readImage(e.target.files[0], 1600) : null; } catch (x) { toast(x.message); e.target.value = ''; image = null; } })();
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    await reading;
    const fd = Object.fromEntries(new FormData(f));
    const body = { ...fd, stepFree: !!fd.stepFree, removeImage: !!fd.removeImage, image, priceNote: fd.access === 'free' ? '' : fd.priceNote };
    if (body.mapUrl && !/^https?:\/\//.test(body.mapUrl)) body.mapUrl = 'https://' + body.mapUrl;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!body.name.trim() || !body.city.trim()) return fail('Укажите название и город');
    if (body.description.trim().length < 20) return fail('Опишите локацию хотя бы парой предложений');
    $('#plB', o).disabled = true;
    try {
      await api(p ? '/places/' + p.id : '/places', { method: p ? 'PUT' : 'POST', body });
      closeOverlay({ silent: true });
      toast(p ? 'Сохранено' : 'Локация добавлена');
      route();
    } catch (x) { $('#plB', o).disabled = false; fail(x.message); }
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
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>${MK_KIND[kind]}</h1></div></div><p class="muted" role="status">Загружаем объявления…</p></div>`;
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
  const chip = (on, h, txt) => `<a class="chip ${on ? 'on' : ''}" href="${h}"${on ? ' aria-current="true"' : ''}>${txt}</a>`;
  const sel = (name, label, map, cur) => `<label class="mk-sel"><span class="sr-only">${label}</span><select class="input sm" data-f="${name}" aria-label="${label}"><option value="">${label}: все</option>${Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;
  view().innerHTML = `<div class="narrow"><div class="page-head"><div><h1>${MK_KIND[kind]}</h1><p class="muted">${kind === 'rent' ? 'Костюмы, парики и реквизит напрокат — на фестиваль или фотосет.' : 'Продайте костюм, который уже отслужил, или найдите готовый образ.'}</p></div>
      <button class="btn primary" id="mkAdd">${ic.plus}${kind === 'rent' ? 'Сдать в прокат' : 'Продать вещь'}</button></div>
    <div class="tabs-line" role="group" aria-label="Раздел"><a class="${kind === 'sale' ? 'on' : ''}" href="#/market"${kind === 'sale' ? ' aria-current="page"' : ''}>Барахолка</a><a class="${kind === 'rent' ? 'on' : ''}" href="#/market?k=rent"${kind === 'rent' ? ' aria-current="page"' : ''}>Прокат</a></div>
    <form class="mk-filters" id="mkF" role="search">
      <input class="input" type="search" name="q" value="${esc(f.q)}" placeholder="Что ищете: парик, плащ, катана…" aria-label="Поиск по объявлениям">
      <div class="mk-row">${sel('cat', 'Категория', MK_CAT, f.cat)}${sel('cond', 'Состояние', MK_COND, f.cond)}${sel('dlv', 'Передача', MK_DELIVERY, f.dlv)}</div>
      <div class="mk-row"><label class="mk-price"><span>Цена${kind === 'rent' ? ' за день' : ''} от</span><input class="input sm num" type="number" min="0" inputmode="numeric" name="min" value="${f.min || ''}"></label>
        <label class="mk-price"><span>до</span><input class="input sm num" type="number" min="0" inputmode="numeric" name="max" value="${f.max || ''}"></label>
        ${kind === 'rent' ? `<label class="mk-price"><span>Свободно на</span><input class="input sm" type="date" name="day" min="${today}" value="${f.day}"></label>` : ''}
        <button class="btn sm">Показать</button></div>
    </form>
    ${cities.length ? `<div class="chips" role="group" aria-label="Город" style="margin-bottom:6px">${chip(!f.city, href({ city: '' }), 'Все города')}${cities.map((c) => chip(c === f.city, href({ city: c }), esc(c))).join('')}</div>` : ''}
    <div class="chips" style="margin-bottom:10px">${chip(f.avail, href({ avail: !f.avail }), kind === 'rent' ? 'Только свободные' : 'Скрыть проданные')}</div>
    <p class="small muted" role="status">${list.length ? `${list.length} ${plural(list.length, 'объявление', 'объявления', 'объявлений')}` : ''}</p>
    <div class="mk-grid">${list.map((l) => mkCard(l, today)).join('') || `<div class="empty"><h2>${listings.length ? 'По фильтрам ничего нет' : 'Объявлений пока нет'}</h2>
      <p>${listings.length ? 'Измените фильтры или загляните позже.' : kind === 'rent' ? 'Сдайте свой костюм в прокат — кому-то он нужен на ближайший фестиваль.' : 'Разместите первое объявление.'}</p>
      <div class="row">${listings.length ? `<a class="btn sm" href="#/market${kind === 'rent' ? '?k=rent' : ''}">Сбросить фильтры</a>` : ''}</div></div>`}</div></div>`;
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
  return `<a class="mk-card ${off ? 'is-off' : ''}" href="#/market/${l.id}"><span class="mk-img"><img src="${esc(l.images[0] || '')}" alt="" loading="lazy">${off ? `<span class="pill dark">${st}</span>` : ''}</span>
    <b class="num mk-price-t">${money(l.price, l.currency)}${l.kind === 'rent' && l.price ? ' / день' : ''}</b>
    <span class="mk-t">${esc(l.title)}</span>
    <span class="small muted">${esc(l.city)} · ${MK_COND[l.condition] || ''}${l.kind === 'rent' ? (l.availableTo && l.availableTo < today ? ' · срок истёк' : l.availableFrom > today ? ` · с ${l.availableFrom.slice(8)}.${l.availableFrom.slice(5, 7)}` : '') : ''}</span></a>`;
}
async function pageListing(id) {
  let l;
  try { ({ listing: l } = await api('/listings/' + id)); }
  catch (e) { view().innerHTML = `<div class="narrow"><div class="empty"><h2>Объявление не найдено</h2><p>${esc(e.message)}</p><a class="btn" href="#/market">Все объявления</a></div></div>`; return; }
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
  const imgs = l ? [...l.images] : [];
  const o = openOverlay(sheet(l ? 'Изменить объявление' : rent ? 'Сдать в прокат' : 'Продать вещь', `<form class="form" id="lsF" novalidate>
    <div class="field"><span class="label">Фото <span class="muted">(до 5, первое — обложка)</span></span><div class="ls-imgs" id="lsImgs"></div>
      <label class="btn sm ghost" for="lsFile">${ic.image}Добавить фото</label><input type="file" id="lsFile" accept="image/*" multiple hidden></div>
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
  const draw = () => {
    $('#lsImgs', o).innerHTML = imgs.map((im, i) => `<span class="ls-img"><img src="${esc(im)}" alt="Фото ${i + 1}"><button type="button" class="iconbtn" data-rmimg="${i}" aria-label="Убрать фото ${i + 1}">${ic.close}</button></span>`).join('');
    $('label[for=lsFile]', o).hidden = imgs.length >= 5;
  };
  draw();
  $('#lsImgs', o).onclick = (e) => { const b = e.target.closest('[data-rmimg]'); if (b) { imgs.splice(+b.dataset.rmimg, 1); draw(); } };
  $('#lsFile', o).onchange = async (e) => {
    for (const file of [...e.target.files].slice(0, 5 - imgs.length)) { try { imgs.push(await readImage(file, 1440)); } catch (x) { toast(x.message); } }
    e.target.value = '';
    draw();
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
    const fd = Object.fromEntries(new FormData(f));
    const body = { ...fd, kind, delivery: $$('[name=delivery]:checked', o).map((x) => x.value), images: imgs, status: l?.status };
    if (!imgs.length) return fail('Добавьте хотя бы одно фото вещи');
    if (!body.title.trim()) return fail('Напишите, что предлагаете');
    if (!body.condition) return fail('Укажите состояние');
    if (!body.city.trim()) return fail('Укажите город');
    if (!body.delivery.length) return fail('Выберите хотя бы один способ передачи');
    if (rent && body.availableFrom && body.availableTo && body.availableTo < body.availableFrom) return fail('«По» не может быть раньше «с»');
    $('#lsB', o).disabled = true;
    try {
      const r = await api(l ? '/listings/' + l.id : '/listings', { method: l ? 'PUT' : 'POST', body });
      closeOverlay({ silent: true });
      toast(l ? 'Сохранено' : 'Объявление размещено');
      if (l) route(); else location.hash = '#/market/' + r.id;
    } catch (x) { $('#lsB', o).disabled = false; fail(x.message); }
  };
}
