/* Cosplaygram — список переписок в разделе «Сообщения»: поиск, друзья, личные и общие чаты, запросы.
   Сама переписка (правая часть) — в app.js. Загружается раньше него: на верхнем уровне только функции. */

// Пустая правая часть: значок в круге, заголовок, пояснение и, если есть что сделать, кнопка
function threadEmpty(icon, title, text, action = '') {
  return `<div class="th-empty"><span class="th-ic" aria-hidden="true">${icon}</span><h2>${title}</h2><p>${text}</p>${action}</div>`;
}
const noThreadYet = () => threadEmpty(ic.mail, 'Ваши сообщения', 'Пишите участникам лично или заходите в общие чаты', '<button type="button" class="btn primary" data-new-dm>Отправить сообщение</button>');

function convRow(c, active) {
  const n = c.unread || c.unreadRequest, on = c.user.username === active;
  return `<a class="conv ${on ? 'on' : ''} ${n && !on ? 'new' : ''}" href="#/messages/${encodeURIComponent(c.user.username)}${c.request ? '?f=requests' : ''}"${on ? ' aria-current="page"' : ''}>${ava(c.user, 56)}
    <span class="t"><b><span class="nm">${esc(c.user.name)}</span>${vmark(c.user)}${c.muted ? `<span class="cv-mute" title="Без звука">${ic.bell}<span class="sr">без звука</span></span>` : ''}</b>
      <span class="ln"><span class="lst ${c.mine ? 'my' : ''} notranslate" translate="no">${c.mine ? 'Вы: ' : ''}${esc(c.last)}</span><span class="tm">${agoShort(c.createdAt)}</span></span></span>${n && !on ? `<span class="dotn" aria-label="Новых сообщений: ${n}">${n}</span>` : ''}</a>`;
}
const roomRow = (k, active) => `<a class="conv room-row ${k === active ? 'on' : ''}" href="#/chat?r=${k}"${k === active ? ' aria-current="page"' : ''}>
    <span class="ava room-ava" style="--s:56px" aria-hidden="true">${roomIcon(k)}</span><span class="t"><b><span class="nm">${esc(roomName(k))}</span></b><span class="ln"><span class="lst">${esc(roomNote(k))}</span></span></span></a>`;
// Общие чаты: мировой, своя страна, срочная помощь и выбор другой страны
function roomsHtml(active) {
  if (sectionOff('chat')) return '';
  const mine = state.me?.country?.toLowerCase();
  const keys = [...new Set(['general', mine, active, 'help'].filter((k) => ROOMS[k]))];
  return `<div class="cv-h"><h2>Общие чаты</h2></div>${keys.map((k) => roomRow(k, active)).join('')}
    <label class="sr-only" for="roomPick">Чат другой страны</label><select class="input room-pick" id="roomPick"><option value="">Чат другой страны…</option>${C.sorted().map(([c, n]) => `<option value="${c.toLowerCase()}">${C.flag(c)} ${n}</option>`).join('')}</select>`;
}

// Левая колонка. username или room — что открыто справа; folder — «chats» или «requests»
function startInbox({ username, room, folder }) {
  const box = $('#convs');
  box.innerHTML = `<div class="cv-top"><b class="notranslate" translate="no">${esc(state.me.username)}</b><button type="button" class="iconbtn" data-new-dm title="Новое сообщение" aria-label="Новое сообщение">${ic.edit}</button></div>
    <label class="cv-search">${ic.search}<input type="search" id="cvQ" placeholder="Поиск" aria-label="Поиск по перепискам и участникам" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
    <div class="conv-scroll" id="cvList" aria-live="polite"><div class="sk-pad">${'<div class="cv-sk"><i class="skel"></i><i class="skel"></i></div>'.repeat(5)}</div></div>`;
  const list = $('#cvList', box), input = $('#cvQ', box);
  let convs = [], friends = [], shown = '', term = '', people = null, seq = 0;

  const friendsHtml = () => (friends.length ? `<div class="friends"><div class="fr-row" role="group" aria-label="Друзья: взаимные подписки">${friends.map((f) => `<a class="fr ${f.username === username ? 'on' : ''}" href="#/messages/${encodeURIComponent(f.username)}" title="Написать ${esc(f.name)}">${ava(f, 64)}<span>${esc(f.name.split(' ')[0])}</span></a>`).join('')}</div><button type="button" class="st-go" aria-label="Ещё друзья" hidden>${ic.right}</button></div>` : '');
  const chatsHtml = (chats, reqs) => {
    const fresh = reqs.filter((c) => c.unreadRequest).length;
    return `${friendsHtml()}<div class="cv-h"><h2>Сообщения</h2><button type="button" class="cv-req" data-folder="requests">Запросы${reqs.length ? ` <span class="rq-n ${fresh ? 'new' : ''}">${reqs.length}</span>` : ''}</button></div>
      ${chats.map((c) => convRow(c, username)).join('') || '<p class="cv-none">Личных переписок пока нет. Нажмите на карандаш сверху и выберите, кому написать.</p>'}${roomsHtml(room)}`;
  };
  const requestsHtml = (reqs) => `<div class="cv-h back"><button type="button" class="iconbtn" data-folder="chats" aria-label="Назад к сообщениям">${ic.back}</button><h2>Запросы</h2></div>
    ${reqs.length ? `<p class="rq-note">Сообщения от тех, кого вы ещё не приняли. Пока вы не примете запрос, человек не узнает, что вы прочитали сообщение, и не сможет написать ещё.</p>${reqs.map((c) => convRow(c, username)).join('')}`
      : threadEmpty(ic.mail, 'Запросов нет', 'Если вам напишет человек, с которым вы не подписаны друг на друга, сообщение появится здесь.')}
    <a class="rq-set" href="#/safety">Кто может вам писать</a>`;
  // Поиск: сначала свои переписки и общие чаты, потом остальные участники
  const foundHtml = () => {
    const has = (...s) => s.some((x) => String(x).toLowerCase().includes(term));
    const mine = convs.filter((c) => has(c.user.name, c.user.username));
    const rooms = sectionOff('chat') ? [] : Object.keys(ROOMS).filter((k) => has(roomName(k))).slice(0, 4);
    const others = (people || []).filter((u) => u.id !== state.me.id && !mine.some((c) => c.user.id === u.id));
    const part = (title, rows) => (rows.length ? `<div class="cv-h"><h2>${title}</h2></div>${rows.join('')}` : '');
    return part('Переписки', mine.map((c) => convRow(c, username))) + part('Общие чаты', rooms.map((k) => roomRow(k, room)))
      + part('Участники', others.map((u) => `<a class="conv" href="#/messages/${encodeURIComponent(u.username)}">${ava(u, 56)}<span class="t"><b><span class="nm">${esc(u.name)}</span>${vmark(u)}</b><span class="ln"><span class="lst">@${esc(u.username)}${u.specialty ? ', ' + esc(u.specialty) : ''}</span></span></span></a>`))
      || `<p class="cv-none" role="status">${people ? `Никого не нашли по запросу «${esc(input.value.trim())}»` : 'Ищем…'}</p>`;
  };
  const draw = () => {
    if (!list.isConnected) return;
    const reqs = convs.filter((c) => c.request), keep = list.scrollTop, row = $('.fr-row', list)?.scrollLeft || 0;
    list.innerHTML = term ? foundHtml() : folder === 'requests' ? requestsHtml(reqs) : chatsHtml(convs.filter((c) => !c.request), reqs);
    list.scrollTop = keep;
    const fr = $('.fr-row', list);
    if (fr) { fr.scrollLeft = row; bindRowArrow(fr, $('.st-go', list)); }
  };
  const load = async () => {
    if (shown && document.hidden) return;
    try {
      ({ conversations: convs } = await api('/dm'));
      // перерисовываем, только если что-то изменилось (время «5 мин» обновляем раз в минуту)
      const now = JSON.stringify(convs) + Math.floor(Date.now() / 60000);
      if (now !== shown) { shown = now; draw(); }
    } catch (e) {
      if (shown || !list.isConnected) return;
      list.innerHTML = errorBox(e, 'cvRetry');
      $('#cvRetry').onclick = () => route();
    }
  };
  const openFolder = (to) => {
    if (to === folder) return;
    folder = to;
    const url = '#/messages' + (to === 'requests' ? '?f=requests' : '');
    if (username) { location.hash = url; return; }
    history.replaceState(history.state, '', url);
    draw();
    $('[data-folder]', list)?.focus({ preventScroll: true });
  };

  let typing;
  input.addEventListener('input', () => {
    term = input.value.trim().toLowerCase();
    people = null;
    list.scrollTop = 0;
    draw();
    clearTimeout(typing);
    const my = ++seq;
    if (term) typing = setTimeout(async () => {
      const users = await api('/search?q=' + encodeURIComponent(term)).then((r) => r.users, () => []);
      if (my === seq) { people = users; draw(); }
    }, 220);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && term) $('.conv', list)?.click();
    if (e.key === 'Escape' && term) { input.value = ''; input.dispatchEvent(new Event('input')); }
  });
  list.addEventListener('change', (e) => { if (e.target.id === 'roomPick' && e.target.value) location.hash = '#/chat?r=' + e.target.value; });
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-folder]'); if (b) openFolder(b.dataset.folder); });

  const ready = Promise.all([api('/friends').then((r) => { friends = r.friends; }, () => {}), load()]).then(() => {
    if (shown) draw();
    $('.conv.on', list)?.scrollIntoView({ block: 'nearest' });
  });
  state.timers.convs = setInterval(load, 12000);
  // открытая переписка оказалась запросом — показываем слева запросы
  return { ready, showRequests: () => { folder = 'requests'; draw(); } };
}
