/* Cosplaygram — главная: круги историй, публикации одной колонкой с кнопками под фото,
   справа — рекомендации, костюм месяца и ближайшее мероприятие.
   Пользуется помощниками из app.js (api, $, $$, esc, ic, ava, sheet…), но загружается раньше него:
   на верхнем уровне здесь только функции и простые значения. */

const FILTERS = [['', 'Все'], ['following', 'Подписки'], ['near', 'Моя страна'], ['process', 'Процесс'], ['video', 'Видео'], ['anime', 'Аниме'], ['manga', 'Манга'], ['book', 'Книги'], ['film', 'Фильмы'], ['game', 'Игры'], ['original', 'Ориджинал']];
const FEED_PAGE = 20;
const WIDE = matchMedia('(min-width: 1100px)'); // есть место для правой колонки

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

/* ---------- истории ---------- */
// Круги с кольцом: новая история — цветное, просмотренная — серое. Первым стоит свой круг с плюсом
async function storiesRow() {
  const { groups } = await api('/stories');
  state.groups = groups;
  const seen = seenMap();
  return `<section class="stories" aria-label="Истории участников"><div class="st-row">
    <button class="st own" data-act="create-story" aria-label="Добавить историю"><span class="st-ring">${ava(state.me, 64)}<i class="st-plus">${ic.plus}</i></span><span class="st-n">Добавить</span></button>
    ${groups.map((g, i) => `<button class="st ${seen[g.author.id] === g.items.at(-1).id ? 'seen' : ''}" data-story="${i}" aria-label="История: ${esc(g.author.username)}">
      <span class="st-ring">${ava(g.author, 64)}</span><span class="st-n notranslate" translate="no">${esc(g.author.username)}</span></button>`).join('')}
    </div><button class="st-go" aria-label="Листать истории дальше" hidden>${ic.right}</button></section>`;
}
function bindStories(root) {
  $$('[data-story]', root).forEach((b) => (b.onclick = () => openStory(+b.dataset.story)));
  const row = $('.st-row', root), go = $('.st-go', root);
  if (!row) return;
  // стрелка нужна, только когда круги не поместились и дальше что-то есть
  const draw = () => { go.hidden = row.scrollWidth - row.clientWidth - Math.abs(row.scrollLeft) < 8; };
  row.addEventListener('scroll', draw, { passive: true });
  go.onclick = () => row.scrollBy({ left: row.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
  draw();
}

/* ---------- публикация ---------- */
// Форма места под фото: как у снимка, но не выше 4:5 и не шире 1.91:1 — иначе фото не помещается на экран
const postRatio = (p) => Math.min(1.91, Math.max(0.8, p.slides[0]?.ratio || 0.8));
const POST_PIC = '(max-width: 560px) 100vw, 500px';
// «5 ч назад» → «5 ч»: рядом с ником важна каждая буква
const agoShort = (ts) => ago(ts).replace(/ назад$/, '').replace(/ (день|дня|дней)$/, ' дн');

function postCard(p, i) {
  const a = p.author || {};
  const n = p.slides.length;
  const name = esc(p.character || '');
  const hero = !name ? '' : p.charId && CG.get(p.charId).id === p.charId ? `<a href="#/?char=${p.charId}">${name}</a>` : name;
  const src = sourceLine(p);
  const about = [hero && `<span class="notranslate" translate="no">${hero}</span>`, src].filter(Boolean).join(', ');
  const tags = (p.tags || []).filter((t) => !String(p.caption).toLowerCase().includes('#' + t)).slice(0, 5); // теги из подписи не повторяем
  const badge = p.video ? 'Видео' : p.kind === 'process' ? 'Процесс' : '';
  const nick = `<a class="pc-nick notranslate" translate="no" href="${userLink(a)}">${esc(a.username)}</a>`;
  return `<article class="post" data-post="${p.id}" aria-label="${name || 'Публикация'}, ${esc(a.username)}">
    <header class="pc-h"><a href="${userLink(a)}" tabindex="-1" aria-hidden="true">${ava(a, 40)}</a>
      <div class="pc-id"><p class="pc-top">${nick}${vmark(a)}<a class="pc-time" href="#/p/${p.id}">${agoShort(p.createdAt)}</a></p>
        ${about ? `<p class="pc-sub">${about}</p>` : ''}</div>
      <button class="iconbtn" data-pmenu="${p.id}" aria-label="Действия с публикацией">${ic.more}</button></header>
    <div class="pc-media" data-n="${n}" style="--ratio:${postRatio(p)}">
      <div class="pc-track">${p.slides.map((s, j) => `<button class="pc-slide" data-view="${p.id}"${j ? ' tabindex="-1"' : ''} aria-label="${openLabel(p)}${n > 1 ? `, фото ${j + 1} из ${n}` : ''}"><img ${S.srcAttrs(s.image, POST_PIC, esc)} alt="" ${i < 2 && !j ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></button>`).join('')}</div>
      ${badge ? `<span class="ptag tl">${badge}</span>` : ''}
      ${p.video ? `<span class="pc-play" aria-hidden="true">${ic.play}</span><span class="vbadge"><span class="num">${mmss(p.video.duration)}</span></span>` : ''}
      ${n > 1 ? `<span class="ptag tr num" aria-hidden="true"><b class="pc-cur">1</b>/${n}</span>
        <button class="pc-nav prev" tabindex="-1" aria-label="Предыдущее фото" hidden>${ic.left}</button><button class="pc-nav next" tabindex="-1" aria-label="Следующее фото">${ic.right}</button>` : ''}
      <div class="heart" aria-hidden="true">${ic.heart}</div>
    </div>
    ${n > 1 ? `<div class="pc-dots" aria-hidden="true">${p.slides.map((_, j) => `<i class="${j ? '' : 'on'}"></i>`).join('')}</div>` : ''}
    ${postActions(p)}
    <div class="pc-b">
      ${p.hours ? tape(p.hours) : ''}
      ${p.caption ? `<div class="pc-cap"><p>${nick} <span ${ugcAttr}>${esc(p.caption)}</span></p><button class="pc-more" hidden>ещё</button></div>${mtLink(p.caption)}` : ''}
      ${tags.length ? `<p class="pc-tags">${tags.map((t) => `<a href="#/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join(' ')}</p>` : ''}
      ${p.commentCount > p.comments.length ? `<button class="pc-all" data-talk="${p.id}">Посмотреть все комментарии (<span class="num">${p.commentCount}</span>)</button>` : ''}
      ${p.comments.map((c) => `<p class="pc-c"><a class="pc-nick notranslate" translate="no" href="${userLink(c.author)}">${esc(c.author?.username)}</a> <span ${ugcAttr}>${esc(c.text)}</span></p>`).join('')}
    </div></article>`;
}
// Ряд кнопок под фото — один и тот же в ленте и в открытой публикации. Ноль рядом со значком не пишем
const countOf = (n, attr = '') => `<span class="num" ${attr} data-n="${n}">${n}</span>`;
function postActions(p) {
  return `<div class="pc-acts">
    <button class="pa like ${p.liked ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}" aria-label="Нравится">${ic.heart}${countOf(p.likeCount, `data-likes="${p.id}"`)}</button>
    <button class="pa" data-talk="${p.id}" aria-label="Комментарии">${ic.comment}${countOf(p.commentCount, `data-talks="${p.id}"`)}</button>
    <button class="pa" data-send="${p.id}" aria-label="Поделиться">${ic.mail}</button>
    <span class="grow"></span>
    <button class="pa save ${p.saved ? 'on' : ''}" data-save="${p.id}" aria-pressed="${p.saved}" aria-label="${p.saved ? 'Убрать из сохранённого' : 'Сохранить'}">${ic.save}</button></div>`;
}

// Листание — обычная прокрутка браузера с остановкой на каждом фото: пальцем, тачпадом, стрелками
function bindTrack(box) {
  const track = $('.pc-track', box), n = +box.dataset.n;
  if (n < 2) return;
  const slides = [...track.children], dots = [...(box.nextElementSibling?.matches('.pc-dots') ? box.nextElementSibling.children : [])];
  const prev = $('.prev', box), next = $('.next', box);
  let cur = 0, asked = 0;
  const draw = () => {
    asked = 0;
    const i = Math.min(n - 1, Math.round(Math.abs(track.scrollLeft) / (track.clientWidth || 1)));
    if (i === cur) return;
    cur = i;
    $('.pc-cur', box).textContent = i + 1;
    dots.forEach((d, j) => d.classList.toggle('on', j === i));
    slides.forEach((x, j) => (x.tabIndex = j === i ? 0 : -1));
    prev.hidden = i === 0;
    next.hidden = i === n - 1;
  };
  const go = (to) => slides[Math.max(0, Math.min(n - 1, to))].scrollIntoView({ block: 'nearest', inline: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  track.addEventListener('scroll', () => { asked ||= requestAnimationFrame(draw); }, { passive: true });
  track.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const to = Math.max(0, Math.min(n - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
    go(to);
    slides[to].focus({ preventScroll: true });
  });
  prev.onclick = () => go(cur - 1);
  next.onclick = () => go(cur + 1);
}

function likeByDoubleTap(box, id) {
  const h = $('.heart', box);
  h.classList.remove('go'); void h.offsetWidth; h.classList.add('go');
  if (!$(`[data-like="${id}"]`)?.classList.contains('on')) requireAuth(() => toggleLike(id).catch((e) => toast(e.message)));
}

function bindPosts(root, posts) {
  const byId = new Map(posts.map((p) => [p.id, p]));
  $$('.pc-media', root).forEach((box) => {
    bindTrack(box);
    // одно нажатие открывает публикацию, двойное ставит «нравится»; с клавиатуры и у видео ждать второго не нужно
    let timer = 0;
    $$('[data-view]', box).forEach((b) => (b.onclick = (e) => {
      const id = b.dataset.view, at = [...b.parentNode.children].indexOf(b);
      if (!e.detail || byId.get(id)?.video) return openPost(id, { at });
      if (timer) { clearTimeout(timer); timer = 0; return likeByDoubleTap(box, id); }
      timer = setTimeout(() => { timer = 0; openPost(id, { at }); }, 260);
    }));
  });
  $$('[data-talk]', root).forEach((b) => (b.onclick = () => openPost(b.dataset.talk, { talk: true })));
  $$('[data-pmenu]', root).forEach((b) => (b.onclick = () => openPostMenu(byId.get(b.dataset.pmenu))));
  $$('[data-send]', root).forEach((b) => (b.onclick = () => openShare(byId.get(b.dataset.send))));
  bindCards(root);
}
// «ещё» появляется только там, где подпись не поместилась в две строки. Измеряем, когда карточка уже на странице
function fitCaptions(root) {
  $$('.pc-cap:not([data-fit])', root).forEach((box) => {
    const text = $('p', box), more = $('.pc-more', box);
    box.dataset.fit = '1';
    if (text.scrollHeight <= text.clientHeight + 2) return;
    more.hidden = false;
    more.onclick = () => { box.classList.add('open'); more.remove(); };
  });
}

function openPostMenu(p) {
  if (!p) return;
  const own = state.me && (state.me.id === p.authorId || isMod(state.me));
  const mine = state.me?.id === p.authorId;
  const row = (attr, icon, text, cls = '') => `<button type="button" class="act ${cls}" ${attr}>${icon}<b>${text}</b></button>`;
  const o = openOverlay(sheet(esc(p.character || 'Публикация'), `<div class="act-list">
    ${row('data-a="open"', ic.image, 'Открыть публикацию')}
    ${row('data-a="copy"', ic.link, 'Скопировать ссылку')}
    ${mine ? '' : row('data-a="user"', ic.user, `Профиль @${esc(p.author?.username)}`)}
    ${own ? row('data-a="edit"', ic.edit, 'Изменить') + row('data-a="del"', ic.trash, 'Удалить', 'danger') : ''}
    ${mine ? '' : row('data-a="report"', ic.flag, 'Пожаловаться', 'danger')}</div>`));
  const on = (k, fn) => { const b = $(`[data-a="${k}"]`, o); if (b) b.onclick = fn; };
  on('open', () => openPost(p.id));
  on('copy', () => { copyText(postUrl(p.id)); closeOverlay(); });
  on('user', () => { closeOverlay({ silent: true }); location.hash = userLink(p.author); });
  on('edit', () => openEdit(p));
  on('report', () => openReport('post', p.id));
  on('del', confirmTwice(() => deletePost(p.id), 'Нажмите ещё раз, чтобы удалить публикацию'));
}

/* ---------- поделиться ---------- */
const postUrl = (id) => `${location.origin}/p/${id}`;
// Отправить знакомым в сообщения, скопировать ссылку или открыть «Поделиться» телефона
function openShare(p) {
  if (!p) return;
  const url = postUrl(p.id);
  const o = openOverlay(sheet('Поделиться', `<div class="act-list">
    <button type="button" class="act" id="shCopy">${ic.link}<b>Скопировать ссылку</b></button>
    ${navigator.share ? `<button type="button" class="act" id="shApp">${ic.share}<b>Отправить через другое приложение</b></button>` : ''}</div>
    <h3 class="sh-h">Отправить в сообщениях</h3><div class="sh-list" id="shList"><p class="muted small">Загружаем переписки…</p></div>`));
  $('#shCopy', o).onclick = () => { copyText(url); closeOverlay(); };
  $('#shApp', o)?.addEventListener('click', () => navigator.share({ title: p.character || 'Cosplaygram', url }).then(() => closeOverlay()).catch(() => {}));
  const list = $('#shList', o);
  api('/dm').then(({ conversations }) => {
    const people = conversations.filter((c) => !c.request).slice(0, 12).map((c) => c.user);
    list.innerHTML = people.map((u) => `<div class="item">${ava(u, 44)}<span class="sh-u"><b>${esc(u.name)}${vmark(u)}</b><span class="meta">@${esc(u.username)}</span></span>
      <button type="button" class="btn sm" data-to="${esc(u.username)}" aria-label="Отправить: ${esc(u.name)}">Отправить</button></div>`).join('')
      || '<p class="muted small">Переписок пока нет. Напишите кому-нибудь, и здесь появится этот человек.</p>';
    $$('[data-to]', list).forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await api('/dm/' + encodeURIComponent(b.dataset.to), { body: { text: url } }); b.textContent = 'Отправлено'; }
      catch (e) { b.disabled = false; toast(e.message); }
    }));
  }).catch((e) => { list.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
}

/* ---------- костюм месяца ---------- */
const monthLabel = (m) => { const s = String(m || '').replace(/\s*г\.?$/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };
// Часы работы — отрезок сантиметровой ленты: чем дольше шили, тем он длиннее (целая лента — 150 часов)
const tape = (hours) => `<span class="tape" role="img" aria-label="${hours} ${plural(hours, 'час', 'часа', 'часов')} работы">
  <span class="tape-l" style="--len:${Math.max(24, Math.min(100, Math.round(hours / 1.5)))}%"><b class="num">${hours}</b></span><small>${plural(hours, 'час', 'часа', 'часов')} работы</small></span>`;
const votes = (n) => `<b class="num">${n}</b> ${plural(n, 'голос', 'голоса', 'голосов')}`;
// Лидер голосования и следующие места
function spotlight(top, month) {
  const p = top[0];
  if (!p) return '';
  return `<section class="month" aria-label="Костюм месяца">
    <h2 class="mo-kick">Костюм месяца, ${esc(monthLabel(month).toLowerCase())}</h2>
    <div class="mo-lead"><button class="mo-pic" data-open="${p.id}" tabindex="-1" aria-hidden="true"><img src="${esc(S.thumb(p.slides[0]?.image, 480))}" alt="" loading="lazy" decoding="async"></button>
      <div class="mo-body"><h3 class="mo-name notranslate" translate="no"><button type="button" data-open="${p.id}">${esc(p.character)}</button></h3>
        ${authorLink(p.author || {}, 20)}
        <div class="mo-acts"><button class="btn primary sm like ${p.liked ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}">${ic.heart}<span class="vt">${p.liked ? 'Голос учтён' : 'Голосовать'}</span></button>
          <span class="votes muted">${votes(p.score)}</span></div></div></div>
    ${top.length > 1 ? `<ol class="mo-rank" start="2" aria-label="Следующие места">${top.slice(1).map((x, i) => `<li><button data-open="${x.id}"><span class="pl num">${i + 2}</span><img src="${esc(S.thumb(x.slides[0]?.image, 160))}" alt="" loading="lazy" decoding="async"><span class="t notranslate" translate="no">${esc(x.character)}</span><span class="v num" aria-label="${x.score} ${plural(x.score, 'голос', 'голоса', 'голосов')}">${x.score}</span></button></li>`).join('')}</ol>` : ''}
    </section>`;
}

/* ---------- правая колонка ---------- */
const nextEvent = (e) => `<a class="next-ev" href="#/events/${e.id}"><span class="d"><b class="num">${+e.date.slice(8)}</b>${MONTHS[+e.date.slice(5, 7) - 1]}</span>
  <span class="t"><span class="k">Ближайшее мероприятие</span><b>${esc(e.title)}</b><span>${[eventStatus(e, todayLocal()).text.toLowerCase(), esc(e.city), e.goingCount ? `идут ${e.goingCount}` : ''].filter(Boolean).join(', ')}</span></span></a>`;
const suggBlock = (users) => `<section class="sugg" id="sugg" aria-label="Рекомендации"><div class="sugg-h"><h2>Рекомендации для вас</h2><button class="sc-link" id="sgMore">Все</button></div>
  <div class="sugg-list">${users.map((u) => `<div class="sg"><a class="sg-u" href="${userLink(u)}">${ava(u, 44)}<span><b>${esc(u.name)}${vmark(u)}</b><span class="meta">${esc(u.reason)}</span></span></a>
    <button class="sc-link" data-fol="${esc(u.username)}" aria-label="Подписаться: ${esc(u.name)}">Подписаться</button></div>`).join('')}</div></section>`;
const sideFoot = () => `<nav class="sc-foot" aria-label="О сайте"><a href="/support">Поддержка</a><a href="/rules">Правила</a><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/copyright">Авторские права</a><button type="button" data-act="lang">Язык</button><span>© Cosplaygram, ${new Date().getFullYear()}</span></nav>`;
const sideMe = (me) => `<div class="sc-me"><a class="sg-u" href="${userLink(me)}">${ava(me, 52)}<span><b class="notranslate" translate="no">${esc(me.username)}</b><span class="meta">${esc(me.name)}</span></span></a><a class="sc-link" href="#/settings">Настройки</a></div>`;

// Блоки одни и те же, меняется место: на широком экране — в колонке справа, на телефоне — между публикациями
function placeBlocks(root) {
  const side = $('.side-col', root), list = $('#cards', root);
  const at = { '.month': 1, '.sugg': 3, '.next-ev': 5 };
  const foot = $('.sc-foot', side);
  for (const sel of ['.sugg', '.month', '.next-ev']) {
    const el = $(sel, root);
    if (!el) continue;
    if (WIDE.matches || !list) { if (list) side.insertBefore(el, foot); else side.append(el); continue; }
    const posts = $$('.post', list);
    const after = posts[Math.min(at[sel], posts.length) - 1];
    if (after) after.after(el); else list.append(el);
  }
}
// Кнопка «Сообщения» в углу: последние собеседники и число непрочитанных
async function messagesPill() {
  const { conversations } = await api('/dm', { quiet: true, keep: true });
  const el = $('.msg-pill');
  if (!el) return;
  $('.mp-a', el).innerHTML = conversations.filter((c) => !c.request).slice(0, 3).map((c) => ava(c.user, 28)).join('');
}

/* ---------- страница ---------- */
async function pageFeed(params) {
  const charF = params.get('char') && CG.get(params.get('char')).id === params.get('char') ? params.get('char') : '';
  if (charF) return pageCharFeed(charF);
  if (params.get('tag')) return pageTagFeed(params.get('tag'));
  const f = FILTERS.some(([k]) => k === params.get('f')) ? params.get('f') : '';
  const none = (v) => () => v;
  const [stories, { posts }, contest, { events }, sugg] = await Promise.all([
    storiesRow().catch(none('')), api(feedQuery(f)),
    api('/contest').catch(none({ top: [] })), api('/events').catch(none({ events: [] })), api('/suggestions?limit=5').catch(none({ users: [] })),
  ]);
  const next = events.find((e) => e.date >= todayLocal());
  const label = FILTERS.find(([k]) => k === f)[1];
  const empty = {
    following: ['Здесь будут работы тех, на кого вы подписаны', 'Подпишитесь на косплееров и мастеров — их публикации соберутся здесь.', '<a class="btn" href="#/people">Найти людей</a>'],
    near: ['В вашей стране пока нет публикаций', 'Опубликуйте свою работу — она появится здесь.', '<button class="btn primary" data-act="create">Опубликовать</button>'],
    process: ['Пока нет пошаговых публикаций', 'Покажите, как вы делали свой костюм.', '<button class="btn primary" data-act="create-process">Показать процесс</button>'],
    video: ['Пока нет видео о создании костюмов', 'Снимите, как шьёте или красите, и покажите другим.', '<button class="btn primary" data-act="create-video">Опубликовать видео</button>'],
  }[f] || [f ? `Пока нет работ в разделе «${label}»` : 'Пока нет публикаций', 'Опубликуйте свою работу — она появится здесь.', '<button class="btn primary" data-act="create">Опубликовать</button>'];
  const tabs = FILTERS.filter(([k]) => (k !== 'near' || C.valid(state.me?.country)) && ((k !== 'process' && k !== 'video') || k === f));
  const root = document.createElement('div');
  root.className = 'home';
  root.innerHTML = `<div class="home-main"><h1 class="sr-only">Лента работ</h1>
      ${stories}
      <div class="filters">${textTabs('Фильтр работ', tabs.map(([k, v]) => [`#/${k ? '?f=' + k : ''}`, k === 'near' ? C.name(state.me.country) : v, k === f]))}</div>
      <div class="posts" id="cards">${posts.map(postCard).join('') || `<div class="empty"><h2>${empty[0]}</h2><p>${empty[1]}</p>${empty[2]}</div>`}</div>
      <div class="more" id="more"></div></div>
    <aside class="side-col" aria-label="Рекомендации и события">${sideMe(state.me)}${sugg.users.length ? suggBlock(sugg.users) : ''}${spotlight(contest.top, contest.month)}${next ? nextEvent(next) : ''}${sideFoot()}</aside>
    <a class="msg-pill" href="#/messages">${ic.mail}<b>Сообщения</b><span class="mp-n">${badge(state.unreadDm)}</span><span class="mp-a" aria-hidden="true"></span></a>`;
  placeBlocks(root);
  view().replaceChildren(root);
  bindStories(root);
  bindPosts(root, posts);
  bindFollow(root);
  fitCaptions(root);
  const more = $('#sgMore', root);
  if (more) more.onclick = () => openFollowSuggest(false);
  const move = () => placeBlocks(root);
  WIDE.addEventListener('change', move);
  state.cleanup = () => WIDE.removeEventListener('change', move);
  if (WIDE.matches) messagesPill().catch(() => {});
  if (posts.length >= FEED_PAGE) infinite(posts, f);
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
      wrap.innerHTML = r.posts.map((p, i) => postCard(p, from + i)).join('');
      bindPosts(wrap, r.posts);
      const added = [...wrap.children];
      $('#cards').append(...added);
      added.forEach(fitCaptions);
      if (r.posts.length < FEED_PAGE) { done = true; more.innerHTML = '<span class="muted small">Вы посмотрели всё</span>'; state.observer?.disconnect(); } else more.innerHTML = '';
    } catch { ok = false; more.innerHTML = '<button class="btn" id="moreB">Показать ещё</button>'; $('#moreB').onclick = load; }
    busy = false;
    return ok;
  };
  state.more = load;
  state.observer = new IntersectionObserver((en) => en[0].isIntersecting && load(), { rootMargin: '900px' });
  state.observer.observe(more);
}
