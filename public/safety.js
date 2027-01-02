// Cosplaygram — безопасность в интерфейсе: жалобы, блокировка, «без звука», приватность,
// удаление сообщений, сеансы и инструменты модератора. Все решения принимает сервер (safety.js в корне),
// здесь только формы и объяснения. Подключается после app.js и пользуется его помощниками ($, api, sheet…).
'use strict';

const REPORT_CATS = {
  threat: ['Угрозы или преследование', 'Угрожают, запугивают, преследуют в разных местах сайта'],
  personal: ['Личные данные', 'Публикуют чужой адрес, телефон, фото документов или выпрашивают такие данные'],
  abuse: ['Оскорбления и травля', 'Унижают, высмеивают, натравливают других'],
  spam: ['Спам и нежелательные сообщения', 'Реклама, рассылки, навязчивые сообщения'],
  inappropriate: ['Неподходящий контент', 'Откровенные, жестокие или шокирующие материалы'],
  copyright: ['Нарушение авторских прав', 'Ваше фото, видео, работу или музыку опубликовали без разрешения'],
  other: ['Другое', 'Нарушение правил, которого нет в списке'],
};
const REPORT_WHAT = { message: 'сообщение', dm: 'личное сообщение', comment: 'комментарий', post: 'публикацию', thread: 'тему', reply: 'ответ', user: 'профиль', event: 'мероприятие' };
const OUTCOME_TEXT = {
  removed: 'Нарушение подтвердилось, содержимое удалено',
  restricted: 'Нарушение подтвердилось, автору временно запрещено писать',
  no_violation: 'Модератор не нашёл нарушения правил',
};
// Уведомления от Cosplaygram (не от участников): безопасность аккаунта и решения модераторов
const SYS_NOTES = {
  report_done: 'Ваша жалоба рассмотрена. Итог — в разделе «Безопасность».',
  mod_removed: 'Модератор удалил ваше сообщение или публикацию. Решение можно обжаловать.',
  mod_restricted: 'Модератор временно ограничил вам возможность писать. Срок и обжалование — в разделе «Безопасность».',
  appeal_accepted: 'Ваше обжалование принято, решение модератора отменено.',
  appeal_rejected: 'Ваше обжалование рассмотрено, решение модератора осталось в силе.',
  mod_profile: 'Модератор убрал из вашего профиля то, что нарушало правила.',
  plan_ended: 'Срок вашей подписки закончился. Сейчас у вас бесплатный тариф.',
  sec_password: 'Пароль изменён, другие сеансы завершены. Если это были не вы, сразу смените пароль и проверьте сеансы.',
  sec_email: 'Почта для входа изменена. Если это были не вы, смените пароль и завершите другие сеансы.',
  sec_login: 'В ваш профиль вошли с нового устройства или браузера. Если это были не вы, смените пароль и завершите сеанс в разделе «Безопасность».',
  sec_guess: 'Перед последним входом было несколько неверных паролей. Если это были не вы, смените пароль.',
  sec_reset: 'Поддержка создала ссылку для нового пароля по вашей просьбе. Если вы не просили, напишите нам.',
  sec_linked: 'К профилю привязан новый способ входа. Если это были не вы, отвяжите его в настройках.',
  sec_unlinked: 'Способ входа отвязан от профиля.',
};
const waitText = (ms) => {
  const m = Math.max(1, Math.ceil(ms / 60e3));
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d >= 1 ? `${d} дн${h % 24 ? ` ${h % 24} ч` : ''}` : `${h} ч${m % 60 ? ` ${m % 60} мин` : ''}`;
};
const when = (ts) => new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/* ---------- жалобы ---------- */
function openReport(type, id) {
  requireAuth(() => {
    const o = openOverlay(sheet(REPORT_WHAT[type] ? `Пожаловаться на ${REPORT_WHAT[type]}` : 'Пожаловаться', `<form class="form" id="repF">
      <fieldset class="opts"><legend class="label">Что не так?</legend>
        ${Object.entries(REPORT_CATS).map(([k, [t, d]], i) => `<label class="opt"><input type="radio" name="category" value="${k}" ${i === 0 ? 'required' : ''}><span><b>${t}</b><span class="opt-d">${d}</span></span></label>`).join('')}
      </fieldset>
      <div class="field"><label for="rep-c">Что добавить модератору <span class="muted">(необязательно)</span></label>
        <textarea class="input" id="rep-c" name="comment" maxlength="500" rows="2" placeholder="Например, как давно это продолжается"></textarea></div>
      <p class="hint" id="repH">Модератор увидит текст, автора, место и время. Кто пожаловался, автор не узнает. Если вам угрожают, заблокируйте человека — тогда он не сможет вам писать.</p>
      <p class="error" id="repE" role="alert" hidden></p>
      <button class="btn primary block">Отправить жалобу</button></form>`));
    // Для авторских прав модератору нужна ссылка на оригинал и кто правообладатель
    const hint = $('#repH', o).innerHTML;
    $('#repF', o).addEventListener('change', (e) => {
      if (e.target.name !== 'category') return;
      const cr = e.target.value === 'copyright';
      $('#rep-c', o).placeholder = cr ? 'Ссылка на оригинал и кто автор. Например: моё фото, опубликовано в моём профиле 3 мая' : 'Например, как давно это продолжается';
      $('#repH', o).innerHTML = cr ? 'Жалобу на нарушение авторских прав подаёт автор, правообладатель или его представитель. Если нарушение подтвердится, публикацию удалят, а её автор сможет обжаловать решение. Подробнее — <a class="link" href="/copyright" target="_blank" rel="noopener">порядок рассмотрения</a>. Если у вас нет аккаунта, напишите по адресу на той же странице.' : hint;
    });
    $('#repF', o).onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (!f.get('category')) { showErr($('#repE', o), 'Выберите, что не так'); return; }
      const btn = e.target.querySelector('button.primary');
      btn.disabled = true;
      try {
        const r = await api('/reports', { body: { type, id, category: f.get('category'), comment: f.get('comment') } });
        $('.sh-body', o).innerHTML = `<div class="empty" role="status"><h2>${r.already ? 'Жалоба уже отправлена' : 'Жалоба отправлена'}</h2>
          <p>${r.priority ? 'Жалобы на угрозы и личные данные модераторы смотрят в первую очередь.' : 'Модератор её проверит.'} Итог придёт в уведомления, статус видно в разделе «Безопасность».</p>
          <a class="btn" href="#/safety" data-close>Мои жалобы</a></div>`;
      } catch (err) { showErr($('#repE', o), err.message); btn.disabled = false; }
    };
  });
}

/* ---------- блокировка и «без звука» ---------- */
// Действия с человеком: из профиля и из личной переписки
function openUserActions(u, rel = {}, onChange = () => route(), extra = {}) {
  if (!state.me) return openAuth('register');
  const o = openOverlay(sheet(`@${u.username}`, `<div class="act-list">
    ${extra.profile ? `<a class="act" href="${userLink(u)}">${ic.user}<span><b>Открыть профиль</b><span class="opt-d">Работы, услуги и подписки</span></span></a>` : ''}
    ${extra.theme ? `<button type="button" class="act" data-ua="theme">${ic.palette}<span><b>Тема переписки</b><span class="opt-d">Цвет фона и сообщений — для вас двоих или только для вас</span></span></button>` : ''}
    <button type="button" class="act" data-ua="mute">${ic.bell}<span><b>${rel.muted ? 'Вернуть уведомления' : 'Без звука'}</b><span class="opt-d">${rel.muted ? 'Уведомления и счётчик сообщений от этого человека снова будут приходить.' : 'Сообщения доходят, но уведомлений и счётчика непрочитанных от этого человека не будет. Он об этом не узнает.'}</span></span></button>
    <button type="button" class="act ${rel.blocked ? '' : 'danger'}" data-ua="block">${ic.shield}<span><b>${rel.blocked ? 'Разблокировать' : 'Заблокировать'}</b><span class="opt-d">${rel.blocked ? 'Человек снова сможет писать вам и комментировать по вашим настройкам.' : 'Не сможет писать вам, комментировать и подписываться. Он об этом не узнает.'}</span></span></button>
    ${extra.clear ? `<button type="button" class="act" data-ua="clear">${ic.trash}<span><b>${extra.request ? 'Удалить запрос' : 'Удалить переписку у себя'}</b><span class="opt-d">Сообщения пропадут только у вас. Собеседник об этом не узнает.</span></span></button>` : ''}
    <button type="button" class="act" data-ua="report">${ic.flag}<span><b>Пожаловаться на профиль</b><span class="opt-d">Модераторы проверят профиль. Кто пожаловался, человек не узнает.</span></span></button>
    <a class="act" href="/rules" target="_blank" rel="noopener">${ic.link}<span><b>Правила и помощь</b><span class="opt-d">Что запрещено и как работают жалобы</span></span></a></div>`));
  $('[data-ua=mute]', o).onclick = async () => {
    try {
      await api(`/users/${encodeURIComponent(u.username)}/mute`, { method: rel.muted ? 'DELETE' : 'POST' });
      closeOverlay({ silent: true });
      toast(rel.muted ? 'Уведомления включены' : 'Без звука: уведомлений от этого человека не будет');
      onChange();
    } catch (e) { toast(e.message); }
  };
  $('[data-ua=block]', o).onclick = () => (rel.blocked ? unblock(u, onChange) : confirmBlock(u, onChange));
  $('[data-ua=report]', o).onclick = () => { closeOverlay({ silent: true }); openReport('user', u.id); };
  const th = $('[data-ua=theme]', o);
  if (th) th.onclick = () => { closeOverlay({ silent: true }); extra.theme(); };
  $('a.act[href^="#/u/"]', o)?.addEventListener('click', () => closeOverlay({ silent: true }));
  const cl = $('[data-ua=clear]', o);
  if (cl) cl.onclick = () => { closeOverlay({ silent: true }); extra.clear(); };
}
function confirmBlock(u, done) {
  const o = openOverlay(sheet(`Заблокировать @${u.username}?`, `<ul class="what-list">
      <li>Не сможет писать вам в личку. Его новые сообщения до вас не дойдут.</li>
      <li>Не сможет комментировать ваши работы и подписываться на вас. Взаимные подписки снимутся.</li>
      <li>Вы перестанете видеть его сообщения в общих чатах, на форуме и в комментариях.</li>
      <li>Он не получит уведомления о блокировке.</li>
      <li>Ваша переписка с ним сохранится. Разблокировать можно в настройках, в разделе «Безопасность».</li></ul>
    <p class="hint">Блокировка действует на этот профиль. Если человек создаст новый, заблокируйте и его или пожалуйтесь модераторам. От тех, с кем вы не подписаны друг на друга, сообщения и так приходят в «Запросы» — по одному, пока вы их не примете.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn danger-solid" id="cbOk">Заблокировать</button><button class="btn ghost" data-close>Отмена</button></div>`));
  $('#cbOk', o).onclick = async () => {
    try {
      await api(`/users/${encodeURIComponent(u.username)}/block`, { method: 'POST' });
      closeOverlay({ silent: true });
      toast(`@${u.username} заблокирован(а)`);
      done();
    } catch (e) { toast(e.message); }
  };
}
async function unblock(u, done) {
  try {
    await api(`/users/${encodeURIComponent(u.username)}/block`, { method: 'DELETE' });
    closeOverlay({ silent: true });
    toast(`@${u.username} разблокирован(а)`);
    done();
  } catch (e) { toast(e.message); }
}

/* ---------- сообщения: удаление, жалоба, действия модератора ---------- */
function restrictionNotice() {
  const r = state.me?.restriction;
  if (!r || r.until <= Date.now()) return '';
  return `<div class="notice warn" role="status"><b>Вы временно не можете писать</b> — осталось ${waitText(r.until - Date.now())}. Причина: ${esc(r.label)}. <a class="link" href="#/safety">Подробнее и обжаловать</a></div>`;
}
// Голосовое в жалобе или обжаловании: модератор слушает запись (доступ к ней есть только у модераторов и участников)
const snapVoice = (snap) => (snap?.voice && /^[a-z0-9]+$/i.test(snap.voice) ? `<audio class="snap-audio" controls preload="none" src="/voice/${snap.voice}"></audio>` : '');
function markDeleted(msgEl, byMod) {
  if (!msgEl || msgEl.classList.contains('deleted')) return;
  msgEl.classList.add('deleted');
  const b = msgEl.querySelector('.bubble');
  const name = b.querySelector('.w')?.outerHTML || '';
  const t = b.querySelector('time')?.outerHTML || '';
  b.innerHTML = `${name}<i>${byMod ? 'Удалено модератором' : 'Сообщение удалено'}</i>${t}`;
  msgEl.querySelector('.reacts')?.replaceChildren();
  msgEl.querySelector('[data-react]')?.remove();
}
// Кнопки под реакциями: что можно сделать с этим сообщением
function messageActionsHtml(msgEl) {
  const d = msgEl.dataset;
  const acts = [];
  if (d.mine === '1') acts.push(['delete', ic.trash, 'Удалить у всех']);
  else {
    acts.push(['report', ic.flag, 'Пожаловаться']);
    if (d.kind === 'message' && isMod(state.me)) acts.push(['mremove', ic.trash, 'Удалить'], ['mrestrict', ic.shield, 'Ограничить']);
  }
  return `<div class="rp-acts">${acts.map(([k, i, t]) => `<button type="button" role="menuitem" data-mact="${k}">${i}${t}</button>`).join('')}</div>`;
}
async function messageAction(act, msgEl) {
  const d = msgEl.dataset;
  if (act === 'report') return openReport(d.kind, d.mid);
  if (act === 'mrestrict') return openRestrict(d.uid, d.uname);
  if (act === 'delete' || act === 'mremove') {
    const o = openOverlay(sheet(act === 'delete' ? 'Удалить сообщение у всех?' : 'Удалить сообщение участника?', `<p class="muted">${act === 'delete'
      ? 'Вместо текста все увидят «Сообщение удалено». Вернуть его нельзя.' : 'Вместо текста все увидят «Удалено модератором». Автор получит уведомление и сможет обжаловать решение.'}</p>
      ${act === 'mremove' ? `<div class="field" style="margin-top:10px"><label for="mr-c">Причина</label><select class="input" id="mr-c">${Object.entries(REPORT_CATS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></div>` : ''}
      <div class="row" style="gap:8px;margin-top:12px"><button class="btn danger-solid" id="mdOk">Удалить</button><button class="btn ghost" data-close>Отмена</button></div>`));
    $('#mdOk', o).onclick = async () => {
      try {
        await api((d.kind === 'dm' ? '/dm-messages/' : '/messages/') + d.mid, { method: 'DELETE', body: act === 'mremove' ? { category: $('#mr-c', o).value } : undefined });
        closeOverlay({ silent: true });
        markDeleted(msgEl, act === 'mremove');
        toast('Сообщение удалено');
      } catch (e) { toast(e.message); }
    };
  }
}

/* ---------- модерация ---------- */
function openRestrict(userId, username, done) {
  const o = openOverlay(sheet(`Ограничить @${username}`, `<form class="form" id="rsF">
    <fieldset class="opts"><legend class="label">Запретить писать на</legend>
      ${[['hour', 'Час'], ['day', 'День'], ['week', 'Неделю']].map(([k, t], i) => `<label class="opt"><input type="radio" name="duration" value="${k}" ${i === 0 ? 'checked' : ''}><span><b>${t}</b></span></label>`).join('')}</fieldset>
    <div class="field"><label for="rs-c">Причина (увидит участник)</label><select class="input" id="rs-c" name="category">${Object.entries(REPORT_CATS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
    <p class="hint">Участник не сможет писать в чатах, личных сообщениях, комментариях и на форуме. Он увидит срок и причину, но не узнает, кто пожаловался. Решение можно обжаловать.</p>
    <button class="btn danger-solid block">Ограничить</button></form>`));
  $('#rsF', o).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api('/admin/restrict', { body: { userId, duration: f.get('duration'), category: f.get('category') } });
      closeOverlay({ silent: true });
      toast(`@${username}: писать запрещено`);
      done?.();
    } catch (err) { toast(err.message); }
  };
}
const TYPE_NAME = { message: 'Сообщение в чате', dm: 'Личное сообщение', comment: 'Комментарий', post: 'Публикация', thread: 'Тема форума', reply: 'Ответ на форуме', user: 'Профиль', event: 'Мероприятие', photo: 'Фото персонажа', restriction: 'Ограничение', story: 'История', listing: 'Объявление', place: 'Локация' };
const ACTION_NAME = { remove: 'Удалено', restrict: 'Запрет писать', lift: 'Запрет снят', resolve_report: 'Жалоба закрыта', appeal_accepted: 'Обжалование принято', appeal_rejected: 'Обжалование отклонено',
  verify: 'Галочка выдана', unverify: 'Галочка снята', plan_free: 'Подписка: Бесплатный', plan_pro: 'Подписка: Про', plan_max: 'Подписка: Макс',
  role_user: 'Роль: участник', role_admin: 'Роль: модератор', role_dev: 'Роль: разработчик', delete_user: 'Аккаунт удалён',
  plan: 'Изменена подписка', plans: 'Изменены тарифы', site: 'Изменены настройки сайта', broadcast: 'Уведомление всем участникам',
  clean_avatar: 'Убрано фото профиля', clean_cover: 'Убрана обложка профиля', clean_bio: 'Очищено описание', clean_name: 'Сброшено имя',
  reset_link: 'Создана ссылка для пароля', backup: 'Скачана копия данных', auth_keys: 'Изменены ключи входа или почта' };
async function adminSafety(box) {
  const [{ reports }, { appeals }] = await Promise.all([api('/admin/reports'), api('/admin/appeals')]);
  const canRemove = (t) => ['message', 'comment', 'post', 'thread', 'reply', 'event'].includes(t);
  box.innerHTML = `<h2 style="margin-bottom:4px">Жалобы · ${reports.length}</h2>
    <p class="muted small" style="margin-bottom:10px">Сначала угрозы, преследование и личные данные. Кто пожаловался, здесь не показывается.</p>
    <div class="list section" id="rqL">${reports.map((r) => `<div class="item plain rq ${r.priority > 1 ? 'urgent' : ''}" data-rid="${r.id}"><span style="min-width:0;flex:1">
      <span class="rq-h">${r.priority > 1 ? '<span class="pill danger">Срочно</span>' : ''}<b>${esc(r.label || 'Другое')}</b> <span class="meta">${TYPE_NAME[r.type] || esc(r.type)} · ${ago(r.createdAt)}</span></span>
      ${r.type === 'photo' ? `<p class="small">Фото персонажа «${esc(CG.get(r.targetId).name)}»: ${esc(r.comment)}${r.contact ? ` <span class="muted">(контакт: ${esc(r.contact)})</span>` : ''}</p>` : ''}
      ${r.snapshot ? `<blockquote class="snap"><span class="meta">${esc(r.snapshot.place)} · ${when(r.snapshot.at)}${r.author ? ` · автор <a href="${userLink(r.author)}">@${esc(r.author.username)}</a>` : ''}</span><span class="notranslate" translate="no">${esc(r.snapshot.text) || '<i>без текста</i>'}</span>${snapVoice(r.snapshot)}</blockquote>` : ''}
      ${r.comment && r.type !== 'photo' ? `<p class="small muted">Комментарий к жалобе: ${esc(r.comment)}</p>` : ''}
      <span class="adm-acts">${canRemove(r.type) ? `<button class="btn sm danger-solid" data-rq="remove">Удалить</button>` : ''}
        ${r.author && r.type !== 'photo' ? `<button class="btn sm" data-rq="restrict">Запретить писать</button>` : ''}
        ${r.type === 'post' ? `<button class="btn sm ghost" data-open="${esc(r.targetId)}">Открыть</button>` : r.type === 'thread' ? `<a class="btn sm ghost" href="#/forum/${esc(r.targetId)}">Открыть</a>` : ''}
        <button class="btn sm ghost" data-rq="ok">Нарушений нет</button></span></span></div>`).join('') || '<div class="empty"><p>Открытых жалоб нет.</p></div>'}</div>
    <h2 style="margin-bottom:4px">Обжалования · ${appeals.length}</h2>
    <div class="list section" id="apL">${appeals.map((a) => `<div class="item plain" data-aid="${a.id}"><span style="min-width:0;flex:1">
      <b>${ACTION_NAME[a.action] || esc(a.action)}</b> <span class="meta">${TYPE_NAME[a.type] || ''} · ${esc(a.label)} · <a href="${userLink(a.user)}">@${esc(a.user.username)}</a> · ${ago(a.createdAt)}</span>
      ${a.snapshot ? `<blockquote class="snap"><span class="notranslate" translate="no">${esc(a.snapshot.text)}</span>${snapVoice(a.snapshot)}</blockquote>` : ''}
      <p class="small">Почему пересмотреть: ${esc(a.text)}</p>
      <span class="adm-acts"><button class="btn sm primary" data-ap="accept">Отменить решение</button><button class="btn sm ghost" data-ap="reject">Оставить в силе</button></span></span></div>`).join('') || '<div class="empty"><p>Обжалований нет.</p></div>'}</div>
    <details class="section"><summary><b>Журнал модераторов</b></summary><div class="list" id="logL" style="margin-top:8px"><div class="skel" style="height:60px"></div></div></details>`;
  bindCards(box);
  $$('[data-rq]', box).forEach((b) => (b.onclick = async () => {
    const it = b.closest('[data-rid]');
    const r = reports.find((x) => x.id === it.dataset.rid);
    try {
      // запрет писать по жалобе закрывает её с итогом «автор ограничен»
      if (b.dataset.rq === 'restrict') return openRestrict(r.author.id, r.author.username, async () => {
        await api(`/admin/reports/${r.id}/resolve`, { body: { outcome: 'restricted' } }).catch((e) => toast(e.message));
        adminSafety(box);
      });
      if (b.dataset.rq === 'remove') {
        await api('/admin/remove', { body: { type: r.type, id: r.targetId, category: r.category } });
        await api(`/admin/reports/${r.id}/resolve`, { body: { outcome: 'removed' } });
        toast('Удалено, жалоба закрыта');
      } else {
        await api(`/admin/reports/${r.id}/resolve`, { body: { outcome: 'no_violation' } });
        toast('Жалоба закрыта: нарушений нет');
      }
      adminSafety(box);
    } catch (e) { toast(e.message); }
  }));
  $$('[data-ap]', box).forEach((b) => (b.onclick = async () => {
    try {
      await api('/admin/appeals/' + b.closest('[data-aid]').dataset.aid, { body: { decision: b.dataset.ap } });
      toast(b.dataset.ap === 'accept' ? 'Решение отменено' : 'Решение оставлено в силе');
      adminSafety(box);
    } catch (e) { toast(e.message); }
  }));
  $('details', box).addEventListener('toggle', async (e) => {
    if (!e.target.open) return;
    const { log } = await api('/admin/log');
    $('#logL', box).innerHTML = log.map((l) => `<div class="item plain"><span class="meta">${when(l.createdAt)} · @${esc(l.mod || '—')} · ${ACTION_NAME[l.action] || esc(l.action)}${l.type ? ' · ' + (TYPE_NAME[l.type] || esc(l.type)) : ''}${l.target ? ' · @' + esc(l.target) : ''}${l.category ? ' · ' + esc(l.category) : ''}</span></div>`).join('') || '<p class="muted small">Пока пусто.</p>';
  });
}

/* ---------- страница «Безопасность и приватность» ---------- */
const PRIVACY_OPTS = {
  visibility: ['Кто видит профиль и работы', [
    ['members', 'Все участники Cosplaygram', 'Гостям без аккаунта сайт закрыт — им профиль не виден.'],
    ['friends', 'Только взаимные подписчики', 'Остальные видят имя, фото и роль, но не работы, описание и услуги.']]],
  dmPolicy: ['Кто может писать вам напрямую', [
    ['mutual', 'Взаимные подписчики', 'Те, на кого вы подписаны и кто подписан на вас. Их сообщения сразу в «Чатах».'],
    ['followers', 'Подписчики', 'Любой, кто подписался на вас. Подписаться может кто угодно.'],
    ['none', 'Никто новый', 'Писать смогут только те, с кем у вас уже есть переписка.']]],
  dmRequests: ['Запросы от остальных', [
    ['on', 'Принимать запросы', 'Остальные могут отправить одно текстовое сообщение. Оно ляжет в папку «Запросы» без уведомления. Пока вы не примете запрос, человек не узнает, прочитали ли вы его, и не сможет написать ещё.'],
    ['off', 'Не принимать', 'Писать вам смогут только те, кто указан выше.']]],
  commentPolicy: ['Кто может комментировать работы', [
    ['all', 'Все участники', ''],
    ['friends', 'Только взаимные подписчики', ''],
    ['none', 'Никто', 'Уже оставленные комментарии останутся, их можно удалить.']]],
};
async function pageSafety() {
  const u = state.me;
  view().innerHTML = `<div class="narrow safety"><div class="page-head"><div><h1>Безопасность и приватность</h1>
      <p class="muted">Кто видит ваш профиль и может вам писать, блокировки, жалобы и сеансы входа</p></div></div>
    ${restrictionNotice()}
    <form id="prF">${Object.entries(PRIVACY_OPTS).map(([k, [title, opts]]) => `<section class="section"><fieldset class="opts"><legend><h2>${title}</h2></legend>
      ${opts.map(([v, t, d]) => `<label class="opt"><input type="radio" name="${k}" value="${v}" ${u[k] === v || (k === 'visibility' && v === 'members' && u[k] === 'all') ? 'checked' : ''}><span><b>${t}</b>${d ? `<span class="opt-d">${d}</span>` : ''}</span></label>`).join('')}
      ${k === 'dmRequests' ? '<p class="hint">Ответить вам всегда могут те, кому вы написали сами, чей запрос вы приняли, и участники ваших заказов. Заблокированные не могут писать вообще.</p>' : ''}
</fieldset></section>`).join('')}
      <section class="section"><h2>Город</h2><label class="check"><input type="checkbox" name="cityVisible" ${u.cityVisible ? 'checked' : ''}> Показывать город в профиле и каталоге</label>
        <p class="hint">${u.city ? `Сейчас указан: ${esc(u.city)}. ` : ''}Страна видна всегда. Точный адрес мы не спрашиваем и не показываем.</p></section></form>
    <p class="sr-only" id="prS" role="status" aria-live="polite"></p>
    <section class="section"><h2>Заблокированные</h2><div class="list" id="blL"><div class="skel" style="height:50px"></div></div></section>
    <section class="section"><h2>Без звука</h2><div class="list" id="muL"><div class="skel" style="height:50px"></div></div></section>
    <section class="section"><h2>Мои жалобы</h2><div class="list" id="rpL"><div class="skel" style="height:50px"></div></div></section>
    <section class="section"><h2>Решения модераторов</h2><div class="list" id="mdL"><div class="skel" style="height:50px"></div></div></section>
    <section class="section"><h2>Сеансы</h2><p class="muted small" style="margin-bottom:8px">Где выполнен вход в ваш профиль. Если видите незнакомый, завершите его и смените пароль.</p>
      <div class="list" id="ssL"><div class="skel" style="height:50px"></div></div>
      <button class="btn" id="ssAll" style="margin-top:10px" hidden>Завершить все другие сеансы</button></section>
    <section class="section"><h2>Если что-то пошло не так</h2>
      <ul class="what-list"><li>Пишут неприятное — откройте профиль человека или переписку, нажмите «⋯» и выберите «Заблокировать».</li>
        <li>Нарушают правила — нажмите на сообщение (на телефоне подержите палец) или на флажок рядом с публикацией и выберите «Пожаловаться».</li>
        <li>Не согласны с решением модератора — обжалуйте его выше, в «Решениях модераторов».</li>
        <li>Забыли пароль — на экране входа нажмите «Забыли пароль?». Адрес для вопросов есть в <a class="link" href="/rules" target="_blank" rel="noopener">правилах сообщества</a>.</li>
        <li>Если вам угрожают и вы в опасности, звоните в полицию: 102 или единый номер 112 в Казахстане.</li></ul>
      <a class="btn" href="/rules" target="_blank" rel="noopener">Правила сообщества</a></section></div>`;
  $('#prF').onchange = async (e) => {
    const k = e.target.name;
    const body = { [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value };
    try {
      const { privacy } = await api('/me/privacy', { body });
      Object.assign(state.me, privacy);
      $('#prS').textContent = 'Сохранено';
      toast('Сохранено');
    } catch (err) { toast(err.message); }
  };
  const person = (x, btn) => `<div class="item">${ava(x, 36)}<span style="min-width:0;flex:1"><a href="${userLink(x)}"><b>${esc(x.name)}</b></a><span class="meta" style="display:block">@${esc(x.username)}</span></span>${btn}</div>`;
  const loadBlocks = async () => {
    const { users } = await api('/blocks');
    $('#blL').innerHTML = users.map((x) => person(x, `<button class="btn sm" data-unb="${esc(x.username)}">Разблокировать</button>`)).join('') || '<p class="muted small">Вы никого не блокировали.</p>';
    $$('[data-unb]').forEach((b) => (b.onclick = () => unblock({ username: b.dataset.unb }, loadBlocks)));
  };
  const loadMutes = async () => {
    const { users } = await api('/mutes');
    $('#muL').innerHTML = users.map((x) => person(x, `<button class="btn sm" data-unm="${esc(x.username)}">Вернуть уведомления</button>`)).join('') || '<p class="muted small">Уведомления включены от всех.</p>';
    $$('[data-unm]').forEach((b) => (b.onclick = async () => { await api(`/users/${encodeURIComponent(b.dataset.unm)}/mute`, { method: 'DELETE' }); toast('Уведомления включены'); loadMutes(); }));
  };
  const loadReports = async () => {
    const { reports } = await api('/me/reports');
    $('#rpL').innerHTML = reports.map((r) => `<div class="item plain"><span style="min-width:0"><b>${esc(r.label)}</b> <span class="meta">${REPORT_WHAT[r.type] || ''} · ${ago(r.createdAt)}</span>
      <span class="small" style="display:block">${r.status === 'open' ? '<span class="pill">На проверке</span>' : `<span class="pill accent">Рассмотрена</span> ${esc(OUTCOME_TEXT[r.outcome] || '')}`}</span></span></div>`).join('')
      || '<p class="muted small">Вы ещё не отправляли жалоб.</p>';
  };
  const loadMod = async () => {
    const { items } = await api('/me/moderation');
    $('#mdL').innerHTML = items.map((it) => `<div class="item plain" data-lid="${it.id}"><span style="min-width:0;flex:1"><b>${it.action === 'restrict' ? 'Запрет писать' : 'Удалено модератором'}</b>
      <span class="meta" style="display:block">${TYPE_NAME[it.type] && it.action === 'remove' ? TYPE_NAME[it.type] + ' · ' : ''}${esc(it.label)} · ${ago(it.createdAt)}${it.active ? ` · осталось ${waitText(it.until - Date.now())}` : ''}</span>
      ${it.appeal ? `<span class="pill">${{ open: 'Обжалование на рассмотрении', accepted: 'Решение отменено', rejected: 'Решение оставлено в силе' }[it.appeal]}</span>` : '<button class="btn sm" data-appeal>Обжаловать</button>'}</span></div>`).join('')
      || '<p class="muted small">Модераторы не принимали решений о ваших сообщениях.</p>';
    $$('[data-appeal]').forEach((b) => (b.onclick = () => openAppeal(b.closest('[data-lid]').dataset.lid, loadMod)));
  };
  const loadSessions = async () => {
    const { sessions } = await api('/me/sessions');
    $('#ssL').innerHTML = sessions.map((s) => `<div class="item plain"><span style="min-width:0;flex:1"><b>${esc(s.agent)}</b>${s.current ? ' <span class="pill accent">Этот сеанс</span>' : ''}
      <span class="meta" style="display:block">Вход: ${when(s.createdAt)} · активность: ${ago(s.seenAt)}</span></span>${s.current ? '' : `<button class="btn sm ghost" data-end="${s.id}">Завершить</button>`}</div>`).join('');
    $('#ssAll').hidden = sessions.length < 2;
    $$('[data-end]').forEach((b) => (b.onclick = async () => { try { await api('/me/sessions/' + b.dataset.end, { method: 'DELETE' }); toast('Сеанс завершён'); loadSessions(); } catch (e) { toast(e.message); } }));
  };
  $('#ssAll').onclick = async () => { const { ended } = await api('/me/sessions/end-others', { method: 'POST' }); toast(`Завершено сеансов: ${ended}`); loadSessions(); };
  const fail = (id) => () => { const el = $(id); if (el) el.innerHTML = '<p class="error">Не загрузилось. Обновите страницу.</p>'; };
  loadBlocks().catch(fail('#blL'));
  loadMutes().catch(fail('#muL'));
  loadReports().catch(fail('#rpL'));
  loadMod().catch(fail('#mdL'));
  loadSessions().catch(fail('#ssL'));
}
function openAppeal(logId, done) {
  const o = openOverlay(sheet('Обжаловать решение', `<form class="form" id="apF">
    <div class="field"><label for="ap-t">Почему решение стоит пересмотреть</label><textarea class="input" id="ap-t" name="text" required minlength="10" maxlength="1000" rows="4"></textarea></div>
    <p class="hint">Обжалование рассмотрит модератор. Обжаловать одно решение можно один раз.</p>
    <p class="error" id="apE" role="alert" hidden></p><button class="btn primary block">Отправить</button></form>`));
  $('#apF', o).onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/appeals', { body: { logId, text: $('#ap-t', o).value } });
      closeOverlay({ silent: true });
      toast('Обжалование отправлено');
      done();
    } catch (err) { showErr($('#apE', o), err.message); }
  };
}
