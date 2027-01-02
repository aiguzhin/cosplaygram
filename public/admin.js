/* Cosplaygram — админ-панель. Загружается только у модераторов и разработчиков (openAdmin в app.js).
   Каждый раздел сам запрашивает свои данные и рисует себя в переданный блок. Права проверяет сервер. */

const ADM_SECTIONS = [
  ['overview', 'Обзор', adminOverview], ['users', 'Участники', adminUsers], ['content', 'Записи', adminContent], ['reports', 'Жалобы', adminSafety],
  ['plans', 'Тарифы и оплата', adminPlans, 'dev'], ['catalog', 'Персонажи и музыка', adminCatalog],
  ['site', 'Сайт', adminSite, 'dev'], ['keys', 'Вход и почта', adminKeys, 'dev'], ['guard', 'Безопасность', adminGuard, 'dev'],
];
async function pageAdmin(params) {
  const dev = state.me.role === 'dev';
  const list = ADM_SECTIONS.filter(([, , , role]) => !role || dev);
  const [key, title, draw] = list.find(([k]) => k === params.get('s')) || list[0];
  view().innerHTML = `<div class="adm"><nav class="adm-nav" aria-label="Разделы админ-панели">${list.map(([k, t]) => `<a href="#/admin${k === 'overview' ? '' : '?s=' + k}"${k === key ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    <section class="adm-body"><div class="page-head"><h1>${key === 'overview' ? 'Админ-панель' : title}</h1></div><div id="admB"><div class="skel" style="height:220px"></div></div></section></div>`;
  $('.adm-nav .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const box = $('#admB');
  try { await draw(box, params); } catch (e) {
    if (!box.isConnected) return;
    box.innerHTML = errorBox(e, 'admRetry');
    $('#admRetry').onclick = () => route();
  }
}
const nothing = (text) => `<p class="adm-none">${text}</p>`;
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------- обзор ---------- */
function dayBars(title, days) {
  const top = Math.max(1, ...days), sum = days.reduce((a, b) => a + b, 0);
  return `<figure class="adm-bars"><figcaption><b>${title}</b><span class="muted small">за 14 дней: ${sum}</span></figcaption>
    <div class="bars14" role="img" aria-label="${title} по дням, от старых к новым: ${days.join(', ')}">${days.map((n, i) => `<i title="${i === 13 ? 'Сегодня' : `${13 - i} дн. назад`}: ${n}" style="--h:${(n / top) * 100}%"></i>`).join('')}</div>
    <div class="bars14-x"><span>14 дней назад</span><span>Сегодня</span></div></figure>`;
}
async function adminOverview(box) {
  const { total: t, plans, joined, posted } = await api('/admin/overview');
  const tile = (n, label, sub = '') => `<div><b class="num">${n}</b><span>${label}</span>${sub ? `<span class="muted small">${sub}</span>` : ''}</div>`;
  const todo = [[t.reports, 'Открытые жалобы', 'reports'], [t.appeals, 'Обжалования', 'reports'], [t.themes, 'Персонажи на проверке', 'catalog']].filter(([n]) => n);
  box.innerHTML = `<div class="section"><h2>Требует внимания</h2>${todo.length ? `<div class="list">${todo.map(([n, label, s]) => `<a class="item plain" href="#/admin?s=${s}"><span>${label}</span><b class="num">${n}</b></a>`).join('')}</div>` : nothing('Жалоб, обжалований и персонажей на проверке нет.')}</div>
    <div class="adm-tiles section">${tile(t.users, plural(t.users, 'участник', 'участника', 'участников'), t.usersWeek ? `за неделю +${t.usersWeek}` : 'за неделю новых нет')}
      ${tile(t.activeDay, 'заходили за сутки', `за неделю ${t.activeWeek}`)}${tile(t.posts, plural(t.posts, 'публикация', 'публикации', 'публикаций'), t.postsWeek ? `за неделю +${t.postsWeek}` : 'за неделю новых нет')}
      ${tile(t.events, plural(t.events, 'мероприятие', 'мероприятия', 'мероприятий'))}${tile(t.listings, plural(t.listings, 'объявление', 'объявления', 'объявлений'))}${tile(t.threads, plural(t.threads, 'тема', 'темы', 'тем') + ' форума')}</div>
    <div class="adm-two section">${dayBars('Новые участники', joined)}${dayBars('Публикации', posted)}</div>
    <div class="section"><h2>Подписки</h2><div class="list">${Object.entries(plans).map(([id, n]) => `<div class="item plain"><span>${esc(planName(id))}</span><b class="num">${n}</b></div>`).join('')}</div></div>`;
}

/* ---------- участники ---------- */
const USER_FILTERS = [['all', 'Все'], ['new', 'Новые за неделю'], ['paid', 'С подпиской'], ['verified', 'С галочкой'], ['staff', 'Администрация'], ['limited', 'С запретом писать']];
const PLAN_TERMS = [[0, 'Без срока'], [30, '30 дней'], [90, '3 месяца'], [180, 'Полгода'], [365, 'Год']];
async function adminUsers(box, params) {
  let filter = USER_FILTERS.some(([k]) => k === params.get('f')) ? params.get('f') : 'all', users = [];
  box.innerHTML = `<label class="cv-search adm-q">${ic.search}<input type="search" id="auQ" placeholder="Ник или имя" aria-label="Найти участника" autocomplete="off"></label>
    <div class="chips adm-chips" role="group" aria-label="Какие участники">${USER_FILTERS.map(([k, t]) => `<button type="button" class="chip ${k === filter ? 'on' : ''}" aria-pressed="${k === filter}" data-uf="${k}">${t}</button>`).join('')}</div>
    <div class="list" id="auL"></div><button type="button" class="btn block" id="auM" hidden>Показать ещё</button>`;
  const list = $('#auL', box), more = $('#auM', box), q = $('#auQ', box);
  const row = (u) => `<div class="item">${ava(u, 48)}<span style="min-width:0"><b>${esc(u.name)}</b>${vmark(u)} ${rolePill(u)}<span class="meta" style="display:block">${nt('@' + u.username)} · ${u.posts} ${plural(u.posts, 'работа', 'работы', 'работ')}${u.planUntil ? ` · подписка до ${dateLong(u.planUntil)}` : ''}</span></span><button type="button" class="btn sm" data-uid="${u.id}">Управлять</button></div>`;
  let my = 0;
  const load = async (next = false) => {
    const id = ++my;
    const r = await api(`/admin/users?filter=${filter}&q=${encodeURIComponent(q.value.trim())}${next ? '&before=' + users.at(-1).createdAt : ''}`);
    if (id !== my) return;
    users = next ? [...users, ...r.users] : r.users;
    list.innerHTML = users.map(row).join('') || nothing('Никого не нашли.');
    more.hidden = !r.more;
  };
  const safe = (...a) => load(...a).catch((e) => toast(e.message));
  q.oninput = debounce(() => safe());
  more.onclick = () => safe(true);
  box.onclick = (e) => {
    const f = e.target.closest('[data-uf]'), u = e.target.closest('[data-uid]');
    if (f) { filter = f.dataset.uf; $$('[data-uf]', box).forEach((b) => { b.classList.toggle('on', b === f); b.setAttribute('aria-pressed', String(b === f)); }); safe(); }
    if (u) openUserCard(u.dataset.uid, () => safe()).catch((x) => toast(x.message));
  };
  await load();
}
// Карточка участника: подписка, галочка, роль, запрет писать, чистка профиля и история решений
async function openUserCard(id, changed) {
  const [{ user: u, counts: n, limit, log, plans: history }, { plans }] = await Promise.all([api('/admin/users/' + id), api('/admin/plans')]);
  const dev = state.me.role === 'dev', self = u.id === state.me.id, locked = u.role === 'dev' && !dev;
  const staff = ['admin', 'dev'].includes(u.role);
  const o = openOverlay(sheet('Участник', `<div class="adm-card">
    <div class="adm-who">${ava(u, 64)}<span style="min-width:0"><b>${esc(u.name)}</b>${vmark(u)} ${rolePill(u)}<span class="meta" style="display:block">${nt('@' + u.username)}, с нами с ${dateLong(u.createdAt)}</span><a class="link small" href="${userLink(u)}">Открыть профиль</a></span></div>
    <p class="adm-nums">${[[n.posts, 'работ'], [n.comments, 'комментариев'], [n.followers, 'подписчиков'], [n.reports, n.openReports ? `жалоб, открыто ${n.openReports}` : 'жалоб']].map(([x, t]) => `<span><b class="num">${x}</b> ${t}</span>`).join('')}</p>
    ${locked ? nothing('Профиль разработчика меняет только разработчик.') : `
    <form class="form adm-box" id="ucP"><h3>Подписка</h3>
      <div class="row"><div class="field"><label for="ucT">Тариф</label><select class="input" id="ucT" name="plan">${plans.map((p) => `<option value="${p.id}" ${p.id === u.plan ? 'selected' : ''}>${esc(p.name)}${p.on ? '' : ' (скрыт)'}</option>`).join('')}</select></div>
        <div class="field"><label for="ucD">Срок</label><select class="input" id="ucD" name="days" required>${u.planUntil ? '<option value="" selected disabled>Выберите новый срок</option>' : ''}${PLAN_TERMS.map(([d, t]) => `<option value="${d}">${t}</option>`).join('')}</select></div></div>
      <div class="field"><label for="ucN">За что или почему (видит только администрация)</label><input class="input" id="ucN" name="note" maxlength="200" autocomplete="off" placeholder="Например: победитель конкурса"></div>
      <p class="hint">${u.plan === 'free' ? 'Сейчас бесплатный тариф.' : `Сейчас «${esc(planName(u.plan))}» ${u.planUntil ? 'до ' + dateLong(u.planUntil) : 'без срока'}.`}</p>
      <button class="btn primary">Сохранить подписку</button>
      ${history.length ? `<details><summary>История подписок</summary>${history.map((h) => `<p class="small"><b>${esc(planName(h.plan))}</b> ${h.until ? 'до ' + dateLong(h.until) : ''} <span class="muted">${when(h.createdAt)}${h.mod ? ', ' + nt('@' + h.mod) : ''}${h.note ? ': ' + esc(h.note) : ''}</span></p>`).join('')}</details>` : ''}</form>
    <div class="adm-box"><h3>Статус</h3><div class="adm-acts"><button type="button" class="btn sm" data-uc="verify">${u.verified ? 'Снять галочку' : 'Дать галочку'}</button>
      ${dev && u.role !== 'dev' ? '<button type="button" class="btn sm" data-uc="link">Ссылка для нового пароля</button>' : ''}</div>
      ${dev && !self ? `<div class="field"><label for="ucR">Роль</label><select class="input" id="ucR">${[['user', 'Участник'], ['admin', 'Модератор'], ['dev', 'Разработчик']].map(([k, t]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>` : ''}</div>
    ${self ? '' : `<div class="adm-box"><h3>Нарушения</h3>
      ${limit ? `<p>Писать запрещено до ${when(limit.until)}.</p>` : ''}
      <div class="adm-acts">${staff ? '' : limit ? '<button type="button" class="btn sm" data-uc="lift">Снять запрет</button>' : '<button type="button" class="btn sm" data-uc="restrict">Запретить писать</button>'}
        ${staff && !dev ? '' : `${u.avatar ? '<button type="button" class="btn sm" data-clean="avatar">Убрать фото</button>' : ''}${u.cover ? '<button type="button" class="btn sm" data-clean="cover">Убрать обложку</button>' : ''}${u.bio ? '<button type="button" class="btn sm" data-clean="bio">Очистить описание</button>' : ''}${u.name !== u.username ? '<button type="button" class="btn sm" data-clean="name">Сбросить имя</button>' : ''}`}
        ${u.role !== 'dev' && (dev || u.role !== 'admin') ? `<button type="button" class="btn sm ghost danger" data-uc="delete">${ic.trash}Удалить профиль</button>` : ''}</div></div>`}`}
    ${log.length ? `<details class="adm-box"><summary><b>Решения администрации</b></summary>${log.map((l) => `<p class="small">${ACTION_NAME[l.action] || esc(l.action)} <span class="muted">${when(l.createdAt)}${l.mod ? ', ' + nt('@' + l.mod) : ''}</span></p>`).join('')}</details>` : ''}</div>`));
  const again = async (text) => { toast(text); changed?.(); await openUserCard(id, changed); };
  const run = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  const save = (body, text) => run(async () => { await api('/admin/users/' + id, { body }); await again(text); });
  const on = (sel, fn) => { const b = $(sel, o); if (b) b.onclick = fn; };
  if (!locked) { // у бесплатного тарифа срока нет
    const plan = $('#ucT', o), sync = () => { $('#ucD', o).disabled = plan.value === 'free'; };
    plan.onchange = sync;
    sync();
  }
  if (!locked) $('#ucP', o).onsubmit = (e) => { e.preventDefault(); save(Object.fromEntries(new FormData(e.target)), 'Подписка сохранена')(); };
  on('[data-uc=verify]', save({ verified: !u.verified }, u.verified ? 'Галочка снята' : 'Галочка выдана'));
  on('[data-uc=link]', run(() => adminResetLink(u)));
  on('[data-uc=restrict]', () => openRestrict(u.id, u.username, () => { changed?.(); openUserCard(id, changed); }));
  on('[data-uc=lift]', run(async () => { await api(`/admin/restrictions/${limit.id}/lift`, { method: 'POST' }); await again('Запрет снят'); }));
  on('[data-uc=delete]', confirmTwice(async () => { await api('/admin/users/' + id, { method: 'DELETE' }); closeOverlay({ silent: true }); toast('Профиль удалён'); changed?.(); }, 'Нажмите ещё раз: профиль и все его записи удалятся навсегда'));
  $$('[data-clean]', o).forEach((b) => (b.onclick = confirmTwice(async () => { await api(`/admin/users/${id}/clean`, { body: { what: b.dataset.clean } }); await again('Убрано'); }, 'Нажмите ещё раз, вернуть будет нельзя')));
  const role = $('#ucR', o);
  if (role) role.onchange = async () => { const to = role.value; try { await api('/admin/users/' + id, { body: { role: to } }); await again('Роль изменена'); } catch (e) { role.value = u.role; toast(e.message); } };
}

/* ---------- записи участников ---------- */
const CONTENT_TYPES = [['post', 'Публикации'], ['story', 'Истории'], ['comment', 'Комментарии'], ['event', 'Мероприятия'], ['listing', 'Барахолка и прокат'], ['place', 'Локации'], ['thread', 'Темы форума'], ['reply', 'Ответы на форуме'], ['message', 'Общие чаты']];
const CONTENT_LINK = { post: (x) => '#/p/' + x.ref, comment: (x) => '#/p/' + x.ref, event: (x) => '#/events/' + x.ref, listing: (x) => '#/market/' + x.ref, place: (x) => '#/places/' + x.ref, thread: (x) => '#/forum/' + x.ref, reply: (x) => '#/forum/' + x.ref, message: (x) => '#/chat?r=' + x.ref };
async function adminContent(box, params) {
  const type = CONTENT_TYPES.some(([k]) => k === params.get('t')) ? params.get('t') : 'post';
  let items = [], my = 0;
  box.innerHTML = `<div class="chips adm-chips" role="group" aria-label="Вид записей">${CONTENT_TYPES.map(([k, t]) => `<a class="chip ${k === type ? 'on' : ''}"${k === type ? ' aria-current="true"' : ''} href="#/admin?s=content&t=${k}">${t}</a>`).join('')}</div>
    <label class="cv-search adm-q">${ic.search}<input type="search" id="acQ" placeholder="Текст, ник или имя" aria-label="Найти запись" autocomplete="off"></label>
    <div class="list" id="acL"></div><button type="button" class="btn block" id="acM" hidden>Показать ещё</button>
    <p class="hint" style="margin-top:12px">Личные сообщения здесь не показываются. Модератор видит только то сообщение, на которое пожаловался участник переписки.</p>`;
  $('.adm-chips .on', box)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const list = $('#acL', box), more = $('#acM', box), q = $('#acQ', box);
  const row = (x) => `<div class="item adm-x">${x.image ? `<img class="thumb" src="${esc(S.thumb(x.image, 160))}" alt="" loading="lazy" decoding="async">` : '<span></span>'}<span style="min-width:0">
      ${x.title ? `<b class="notranslate" translate="no">${esc(type === 'message' ? roomName(x.title) : x.title)}</b>` : ''}${x.text ? `<span class="adm-txt notranslate" translate="no">${esc(x.text)}</span>` : ''}
      <span class="meta" style="display:block">${x.author ? `<a href="${userLink(x.author)}">${nt('@' + x.author.username)}</a>` : 'Автор удалён'} · ${ago(x.createdAt)}</span>
      <span class="adm-acts">${CONTENT_LINK[type] ? `<a class="btn sm" href="${esc(CONTENT_LINK[type](x))}">Открыть</a>` : ''}${type === 'event' ? `<button type="button" class="btn sm" data-maj="${x.id}">${x.major ? 'Снять «крупное»' : 'Отметить крупным'}</button>` : ''}<button type="button" class="btn sm ghost danger" data-rm="${x.id}">${ic.trash}Удалить</button></span></span></div>`;
  const load = async (next = false) => {
    const id = ++my;
    const r = await api(`/admin/content?type=${type}&q=${encodeURIComponent(q.value.trim())}${next ? '&before=' + items.at(-1).createdAt : ''}`);
    if (id !== my) return;
    items = next ? [...items, ...r.items] : r.items;
    list.innerHTML = items.map(row).join('') || nothing(q.value.trim() ? 'По этому запросу ничего нет.' : 'Здесь пока пусто.');
    more.hidden = !r.more;
  };
  const safe = (...a) => load(...a).catch((e) => toast(e.message));
  q.oninput = debounce(() => safe());
  more.onclick = () => safe(true);
  list.onclick = async (e) => {
    const rm = e.target.closest('[data-rm]'), maj = e.target.closest('[data-maj]');
    if (rm) openRemove(type, rm.dataset.rm, () => safe());
    if (maj) { try { const r = await api(`/admin/events/${maj.dataset.maj}/major`, { method: 'POST' }); items.find((x) => x.id === maj.dataset.maj).major = r.major; maj.textContent = r.major ? 'Снять «крупное»' : 'Отметить крупным'; } catch (x) { toast(x.message); } }
  };
  await load();
}
function openRemove(type, id, done) {
  const o = openOverlay(sheet('Удалить запись', `<form class="form" id="rmF"><p>${TYPE_NAME[type]}: запись пропадёт с сайта навсегда. Автор получит уведомление и сможет обжаловать решение.</p>
    <div class="field"><label for="rmC">Причина (увидит автор)</label><select class="input" id="rmC" name="category">${Object.entries(REPORT_CATS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
    <button class="btn danger-solid block">Удалить</button></form>`));
  $('#rmF', o).onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/admin/remove', { body: { type, id, category: new FormData(e.target).get('category') } });
      closeOverlay({ silent: true });
      toast('Запись удалена');
      done?.();
    } catch (x) { toast(x.message); }
  };
}

/* ---------- тарифы и оплата ---------- */
const PAY_STEPS = [
  ['business', 'Оформлен ИП или ТОО', 'Договор с платёжным сервисом заключает бизнес. Если владельцу нет 18 лет, ИП оформляет родитель или нужно согласие обоих родителей.'],
  ['contract', 'Подписан договор с платёжным сервисом', 'Нужен сервис, который умеет списывать оплату каждый месяц по сохранённой карте.'],
  ['documents', 'Проверены условия оплаты, отмены и возврата', 'Их смотрит юрист, потом они появляются на странице «Условия».'],
  ['price', 'Утверждены окончательные цены', 'Сейчас на странице подписок написано, что цена предварительная.'],
  ['test', 'Прошла пробная оплата', 'В тестовом режиме сервиса, без настоящих денег.'],
];
async function adminPlans(box) {
  const { plans, steps } = await api('/admin/plans');
  let list = plans.map((p) => ({ ...p }));
  box.innerHTML = `<form class="form section" id="plF"><p class="muted">Эти тарифы видят участники на странице <a class="link" href="#/plans">«Подписки»</a>. Каждый пункт списка пишите с новой строки.</p><div id="plL" class="adm-plans"></div>
      <div class="adm-acts"><button type="button" class="btn" id="plA">${ic.plus}Добавить тариф</button><button class="btn primary">Сохранить тарифы</button></div></form>
    <section class="section" id="payS"><h2>Онлайн-оплата</h2><p class="muted" style="margin:4px 0 12px">Сейчас не подключена: купить подписку на сайте нельзя, её включает администрация в карточке участника. Отмечайте, что уже готово.</p>
      <div class="adm-steps">${PAY_STEPS.map(([k, t, d]) => `<label class="opt"><input type="checkbox" name="step" value="${k}" ${steps.includes(k) ? 'checked' : ''}><span><b>${t}</b><span class="opt-d">${d}</span></span></label>`).join('')}</div>
      <p class="hint" id="payR" role="status" style="margin-top:12px"></p></section>`;
  const holder = $('#plL', box);
  const read = () => $$('.adm-plan', holder).forEach((el, i) => {
    const v = (n) => $(`[name="${n}"]`, el);
    Object.assign(list[i], { name: v('name').value, price: Number(v('price')?.value || 0), period: v('period')?.value || 'month', tag: v('tag').value, now: v('now').value.split('\n'), later: v('later').value.split('\n'), on: v('on') ? v('on').checked : true });
  });
  const draw = () => {
    holder.innerHTML = list.map((p, i) => {
      const free = p.id === 'free', f = (name, label, html) => `<div class="field"><label for="pl-${name}-${i}">${label}</label>${html(`id="pl-${name}-${i}" name="${name}"`)}</div>`;
      return `<fieldset class="adm-plan"><legend class="sr-only">Тариф ${esc(p.name || 'новый')}</legend>
        ${f('name', 'Название', (a) => `<input class="input" ${a} required maxlength="24" value="${esc(p.name)}">`)}
        ${free ? '<p class="hint">Бесплатный тариф есть всегда, цену у него поставить нельзя.</p>' : `<div class="row">${f('price', 'Цена, ₸', (a) => `<input class="input" ${a} type="number" inputmode="numeric" min="1" max="10000000" step="1" required value="${p.price || ''}">`)}
          ${f('period', 'За что платят', (a) => `<select class="input" ${a}>${Object.entries(PERIOD_NAME).map(([k, t]) => `<option value="${k}" ${p.period === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}</div>`}
        ${f('tag', 'Для кого, одной строкой', (a) => `<input class="input" ${a} maxlength="90" value="${esc(p.tag)}">`)}
        ${f('now', 'Работает сейчас', (a) => `<textarea class="input" ${a} rows="4">${esc(p.now.join('\n'))}</textarea>`)}
        ${f('later', 'Появится с запуском оплаты', (a) => `<textarea class="input" ${a} rows="3">${esc(p.later.join('\n'))}</textarea>`)}
        ${free ? '' : `<div class="adm-acts"><label class="check"><input type="checkbox" name="on" ${p.on ? 'checked' : ''}> Показывать на странице</label>${p.used ? `<span class="muted small">Сейчас у ${p.used} ${plural(p.used, 'участника', 'участников', 'участников')}</span>` : `<button type="button" class="btn sm ghost danger" data-pdel="${i}">${ic.trash}Убрать тариф</button>`}</div>`}</fieldset>`;
    }).join('');
    $('#plA', box).disabled = list.length >= 8;
  };
  draw();
  holder.onclick = (e) => { const b = e.target.closest('[data-pdel]'); if (!b) return; read(); list.splice(+b.dataset.pdel, 1); draw(); };
  $('#plA', box).onclick = () => { read(); list.push({ id: '', name: '', price: 0, period: 'month', tag: '', now: [], later: [], on: false, used: 0 }); draw(); $$('.adm-plan [name=name]', holder).at(-1).focus(); };
  $('#plF', box).onsubmit = async (e) => {
    e.preventDefault();
    read();
    try { await api('/admin/plans', { body: { plans: list } }); await refreshMe(); toast('Тарифы сохранены'); adminPlans(box); } catch (x) { toast(x.message); }
  };
  const status = () => {
    const n = $$('[name=step]:checked', box).length;
    $('#payR', box).textContent = n === PAY_STEPS.length ? 'Всё готово. Остаётся написать подключение к выбранному сервису и ввести его ключи здесь, в админ-панели.' : `Готово ${n} из ${PAY_STEPS.length}.`;
  };
  status();
  $('#payS', box).onchange = async () => { status(); try { await api('/admin/site', { body: { steps: $$('[name=step]:checked', box).map((x) => x.value) } }); } catch (x) { toast(x.message); } };
}

/* ---------- персонажи, обложки, музыка ---------- */
async function adminCatalog(box) {
  box.innerHTML = `<section class="section"><h2>Персонажи от участников</h2><p class="muted small" style="margin:4px 0 12px">Участники предлагают своих персонажей в общий каталог. Проверьте, что это косплей, а не официальный арт, и что фото уместное.</p>
      <div class="list" id="adThemes"><div class="skel" style="height:80px"></div></div></section>
    <section class="section"><h2 style="margin-bottom:6px">Музыка для видео</h2><div id="adTracks"><div class="skel" style="height:80px"></div></div></section>
    <section class="section"><h2>Обложки персонажей</h2><p class="muted small" style="margin:6px 0 12px">Фото на карточке персонажа. Подходит только фото косплея, на которое есть разрешение или свободная лицензия.</p>
      <div class="char-grid" id="adChars"></div><input type="file" id="adFile" accept="image/*" hidden></section>`;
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
  adminTracks($('#adTracks', box));
  await Promise.all([loadAdThemes(), loadChars(true)]);
  if (!box.isConnected) return;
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

/* ---------- настройки сайта ---------- */
const SITE_SECTIONS = [['stories', 'Истории'], ['forum', 'Форум'], ['market', 'Барахолка и прокат'], ['places', 'Локации для съёмок'], ['chat', 'Общие чаты'], ['orders', 'Заказы у мастеров']];
async function adminSite(box) {
  const s = await api('/admin/site');
  box.innerHTML = `<form class="form section" id="stN"><h2>Объявление на всех страницах</h2><p class="hint">Полоса сверху. Участник может её закрыть, новый текст покажется снова.</p>
      <div class="field"><label for="stT">Текст</label><textarea class="input" id="stT" name="text" rows="2" maxlength="240">${esc(s.notice.text)}</textarea></div>
      <div class="row"><div class="field"><label for="stL">Ссылка (необязательно)</label><input class="input" id="stL" name="link" value="${esc(s.notice.link || '')}" placeholder="#/events или https://" autocomplete="off" autocapitalize="none"></div>
        <div class="field"><label for="stB">Текст ссылки</label><input class="input" id="stB" name="linkText" maxlength="30" value="${esc(s.notice.linkText || '')}" placeholder="Подробнее"></div></div>
      <label class="check"><input type="checkbox" name="on" ${s.notice.on ? 'checked' : ''}> Показывать объявление</label>
      <button class="btn primary" style="align-self:flex-start">Сохранить объявление</button></form>
    <section class="section" id="stS"><h2>Разделы сайта</h2><p class="hint" style="margin:4px 0 12px">Закрытый раздел пропадает из меню у всех, кроме администрации. Записи в нём сохраняются.</p>
      <div class="adm-steps">${SITE_SECTIONS.map(([k, t]) => `<label class="opt"><input type="checkbox" name="sec" value="${k}" ${s.off.includes(k) ? '' : 'checked'}><span><b>${t}</b></span></label>`).join('')}</div></section>
    <section class="section" id="stR"><h2>Регистрация</h2><div class="adm-steps" style="margin-top:12px"><label class="opt"><input type="checkbox" name="signup" ${s.signup ? 'checked' : ''}><span><b>Новые участники могут регистрироваться</b><span class="opt-d">Если выключить, войти смогут только те, у кого уже есть профиль.</span></span></label></div></section>
    <form class="form section" id="stM"><h2>Уведомление всем участникам</h2><p class="hint">Придёт каждому в «Уведомления». Отозвать нельзя, отправлять можно раз в 10 минут.</p>
      <div class="field"><label for="stX">Текст</label><textarea class="input" id="stX" name="text" rows="2" maxlength="240" required></textarea></div>
      <button type="button" class="btn" id="stGo" style="align-self:flex-start">Отправить всем</button></form>`;
  const save = async (body, text) => { const { site } = await api('/admin/site', { body }); state.site = { ...state.site, ...site }; renderNotice(); renderChrome(); toast(text); };
  $('#stN', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await save({ notice: { text: f.get('text'), link: f.get('link').trim(), linkText: f.get('linkText'), on: f.has('on') } }, f.has('on') ? 'Объявление показано' : 'Объявление сохранено и скрыто'); } catch (x) { toast(x.message); }
  };
  const toggle = (sel, body) => { $(sel, box).onchange = async (e) => { try { await save(body(), 'Сохранено'); } catch (x) { e.target.checked = !e.target.checked; toast(x.message); } }; };
  toggle('#stS', () => ({ off: $$('[name=sec]', box).filter((x) => !x.checked).map((x) => x.value) }));
  toggle('#stR', () => ({ signup: $('[name=signup]', box).checked }));
  $('#stGo', box).onclick = confirmTwice(async () => {
    const r = await api('/admin/broadcast', { body: { text: $('#stX', box).value } });
    $('#stX', box).value = '';
    toast(`Отправлено: ${r.sent} ${plural(r.sent, 'участнику', 'участникам', 'участникам')}`);
  }, 'Нажмите ещё раз, чтобы отправить всем');
}

/* ---------- вход и почта ---------- */
async function adminKeys(box) {
  box.innerHTML = '<p class="muted small" style="margin-bottom:12px">Кнопки «Продолжить с Google» и «Войти через Telegram» появятся на сайте, как только здесь будут ключи.</p><div id="authAdm"></div>';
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
  drawAuth(await api('/admin/auth'));
}

/* ---------- безопасность ---------- */
async function adminGuard(box) {
  box.innerHTML = `<section class="section"><h2>Подозрительные входы</h2><p class="muted small" style="margin:4px 0 10px">Подбор паролей, входы администрации с новых устройств, отказ в доступе к админ-панели. За 30 дней.</p><div class="list" id="secL"></div></section>
    <section class="section"><h2>Журнал администрации</h2><div class="list" id="logA"></div></section>
    <section class="section"><h2>Резервная копия</h2><p class="muted small" style="margin:4px 0 10px">Профили, публикации, форум, мероприятия и заказы одним файлом. Личных сообщений и паролей в нём нет.</p><button class="btn" type="button" id="bkGo">${ic.save}Скачать копию</button></section>`;
  $('#bkGo', box).onclick = () => adminBackup().catch((e) => toast(e.message));
  const [{ log }] = await Promise.all([api('/admin/log'), drawSecurityLog($('#secL', box))]);
  $('#logA', box).innerHTML = log.map((l) => `<div class="item plain"><span style="min-width:0"><b>${ACTION_NAME[l.action] || esc(l.action)}</b><span class="meta" style="display:block">${when(l.createdAt)}${l.mod ? ', ' + nt('@' + l.mod) : ''}${l.type ? ', ' + (TYPE_NAME[l.type] || esc(l.type)).toLowerCase() : ''}${l.target ? ', ' + nt('@' + l.target) : ''}</span></span></div>`).join('') || nothing('Пока пусто.');
}
