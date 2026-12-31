// Безопасность сообщества: блокировки, приватность, жалобы, «без звука», удаление, модерация, сеансы.
// Запускает сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 4100 + Math.floor(Math.random() * 400);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-safety-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let srv;
const jars = {};

async function api(who, p, body, method) {
  const r = await fetch(U + '/api' + p, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', cookie: jars[who] || '', 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = r.headers.get('set-cookie');
  if (sc && /sid=[a-f0-9]/.test(sc)) jars[who] = sc.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
const reg = (u, extra = {}) => api(u, '/register', { username: u, password: 'kitsune-mask-7', email: u.replace('.', '') + '@example.com', name: u, ageOk: true, termsOk: true, ...extra });
const ids = {};

test.before(async () => {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: DATA, NODE_ENV: 'test', DEV_USERNAMES: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился')), 40000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => fail(new Error('сервер завершился с кодом ' + c)));
  });
  // первый участник становится модератором
  for (const u of ['mod.anna', 'alice', 'bob', 'carol']) ids[u] = (await reg(u, { city: 'Алматы', country: 'KZ' })).json.user.id;
});
test.after(() => { srv?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

const follow = (a, b) => api(a, `/users/${b}/follow`, {});
const chat = async (who, room = 'general') => (await api(who, `/chat/${room}?after=0`)).json.messages;

test('новый профиль: безопасные настройки по умолчанию', async () => {
  const { json } = await api('alice', '/me');
  assert.equal(json.user.visibility, 'members');
  assert.equal(json.user.cityVisible, false);
  assert.equal(json.user.dmPolicy, 'mutual');
  assert.equal(json.user.city, 'Алматы', 'свой город человек видит');
  const other = (await api('bob', '/users/alice')).json.user;
  assert.equal(other.city, '', 'другим город не виден');
  assert.equal((await fetch(U + '/api/users')).status, 401, 'гостю каталог участников закрыт');
  assert.equal((await fetch(U + '/api/users/alice')).status, 401, 'гостю профиль закрыт');
});

test('блокировка запрещает личные сообщения, комментарии и подписки, о блокировке не сообщает', async () => {
  await follow('alice', 'bob'); await follow('bob', 'alice');
  assert.equal((await api('bob', '/dm/alice', { text: 'привет до блокировки' })).status, 200);
  await api('alice', '/dm/bob', { text: 'привет' });
  const post = (await api('alice', '/posts', { slides: [{ image: PNG }], character: 'Мику', kind: 'costume' })).json.post;
  ids.post = post.id;
  assert.equal((await api('alice', '/users/bob/block', {})).status, 200);
  assert.equal((await api('bob', '/users/alice/follow', {})).status, 403, 'подписаться нельзя');
  assert.equal((await api('alice', '/users/bob')).json.isFollowing, false, 'подписки сняты');
  assert.equal((await api('bob', `/posts/${post.id}/comments`, { text: 'злой комментарий' })).status, 403, 'комментарий не проходит');
  const sent = await api('bob', '/dm/alice', { text: 'после блокировки' });
  assert.equal(sent.status, 200, 'отправителю выглядит как обычная отправка');
  const bobView = (await api('bob', '/dm/alice?after=0')).json.messages.map((m) => m.text);
  assert.ok(bobView.includes('после блокировки'), 'отправитель видит своё сообщение');
  const aliceView = (await api('alice', '/dm/bob?after=0')).json.messages.map((m) => m.text);
  assert.ok(!aliceView.includes('после блокировки'), 'получателю сообщение не доставлено');
  assert.equal((await api('alice', '/me')).json.unreadDm, 0);
  assert.ok(!(await api('alice', '/dm')).json.conversations.some((c) => c.user.username === 'bob'), 'диалог скрыт из списка');
  assert.equal((await api('alice', '/dm/bob', { text: 'ответ' })).status, 403, 'заблокировавший сам тоже не пишет, пока не разблокирует');
  assert.deepEqual((await api('alice', '/blocks')).json.users.map((u) => u.username), ['bob']);
});

test('сообщения заблокированного не видны в общих чатах и на форуме', async () => {
  await api('bob', '/chat/general', { text: 'сообщение боба' });
  await api('carol', '/chat/general', { text: 'сообщение кэрол' });
  assert.ok(!(await chat('alice')).some((m) => m.text === 'сообщение боба'));
  assert.ok((await chat('alice')).some((m) => m.text === 'сообщение кэрол'));
  assert.ok((await chat('carol')).some((m) => m.text === 'сообщение боба'), 'другим участникам видно');
  const t = (await api('bob', '/forum', { title: 'Тема боба', body: 'текст', category: 'sewing' })).json.thread;
  const ct = (await api('carol', '/forum', { title: 'Тема кэрол', body: 'текст', category: 'sewing' })).json.thread;
  await api('bob', `/forum/${ct.id}/replies`, { text: 'ответ боба' });
  const list = (await api('alice', '/forum')).json.threads.map((x) => x.title);
  assert.ok(!list.includes('Тема боба') && list.includes('Тема кэрол'));
  assert.equal((await api('alice', `/forum/${t.id}`)).status, 404);
  assert.equal((await api('alice', `/forum/${ct.id}`)).json.thread.replies.length, 0);
  assert.equal((await api('carol', `/forum/${ct.id}`)).json.thread.replies.length, 1);
});

test('разблокировка возвращает обычное поведение', async () => {
  assert.equal((await api('alice', '/users/bob/block', null, 'DELETE')).status, 200);
  assert.ok((await chat('alice')).some((m) => m.text === 'сообщение боба'));
  assert.equal((await follow('bob', 'alice')).status, 200);
  // Алиса писала Бобу сама — ему можно ответить, даже без взаимной подписки
  assert.equal((await api('bob', '/dm/alice', { text: 'снова привет' })).status, 200);
  assert.ok((await api('alice', '/dm/bob?after=0')).json.messages.some((m) => m.text === 'снова привет'));
});

test('настройки приватности и личных сообщений применяются на сервере', async () => {
  const set = await api('carol', '/me/privacy', { dmPolicy: 'none', commentPolicy: 'none', visibility: 'friends', cityVisible: false });
  assert.equal(set.json.privacy.dmPolicy, 'none');
  assert.equal((await api('carol', '/me/privacy', { dmPolicy: 'everyone' })).status, 400, 'неизвестное значение отклоняется');
  const dm = await api('alice', '/dm/carol', { text: 'можно спросить?' });
  assert.equal(dm.status, 403);
  assert.match(dm.json.error, /не принимает/);
  const prof = (await api('alice', '/users/carol')).json;
  assert.equal(prof.locked, 'friends');
  assert.equal(prof.posts.length, 0);
  const post = (await api('carol', '/posts', { slides: [{ image: PNG }], character: 'Эльза', kind: 'costume' })).json.post;
  assert.equal((await api('alice', `/posts/${post.id}`)).status, 404, 'работа закрытого профиля не открывается');
  assert.equal((await api('mod.anna', `/posts/${post.id}`)).status, 200, 'модератор видит для проверки');
  await api('carol', '/me/privacy', { visibility: 'all' });
  assert.equal((await api('alice', `/posts/${post.id}/comments`, { text: 'красиво' })).status, 403, 'комментарии выключены');
  await api('carol', '/me/privacy', { commentPolicy: 'all', dmPolicy: 'followers' });
  assert.equal((await api('alice', `/posts/${post.id}/comments`, { text: 'красиво' })).status, 200);
  // без подписки сообщение уходит запросом — одно, пока carol его не примет
  const rq = await api('alice', '/dm/carol', { text: 'вопрос' });
  assert.equal(rq.status, 200);
  assert.equal(rq.json.request, true, 'не подписчик пишет через запрос');
  const again = await api('alice', '/dm/carol', { text: 'ещё вопрос' });
  assert.equal(again.status, 403, 'до принятия — только одно сообщение');
  assert.match(again.json.error, /Запрос отправлен/);
  await follow('alice', 'carol');
  assert.equal((await api('alice', '/dm/carol', { text: 'вопрос' })).status, 200);
  const list = (await api('bob', '/users')).json.users;
  assert.equal(list.find((u) => u.username === 'carol').city, '', 'скрытый город не виден другим участникам');
});

test('жалоба: контекст для модераторов, приоритет, без раскрытия пожаловавшегося', async () => {
  const m = (await chat('carol')).find((x) => x.text === 'сообщение боба');
  const r = await api('carol', '/reports', { type: 'message', id: m.id, category: 'threat', comment: 'угрожает' });
  assert.equal(r.status, 200);
  assert.equal(r.json.priority, true);
  assert.equal((await api('carol', '/reports', { type: 'message', id: m.id, category: 'threat' })).json.already, true, 'повтор не создаёт дубль');
  assert.equal((await api('bob', '/reports', { type: 'message', id: m.id, category: 'spam' })).status, 400, 'на себя пожаловаться нельзя');
  await api('alice', '/reports', { type: 'post', id: (await api('carol', '/users/carol')).json.posts[0].id, category: 'spam' });
  assert.equal((await api('alice', '/admin/reports')).status, 403, 'обычный участник не видит очередь');
  const q = (await api('mod.anna', '/admin/reports')).json.reports;
  assert.equal(q[0].category, 'threat', 'приоритетные жалобы первыми');
  assert.equal(q[0].snapshot.text, 'сообщение боба');
  assert.equal(q[0].author.username, 'bob');
  assert.ok(!JSON.stringify(q).includes('carol@'), 'нет почты');
  assert.ok(!('reporter' in q[0]), 'кто пожаловался — не передаётся');
  // автор удаляет сообщение — модератор всё равно видит снимок
  assert.equal((await api('bob', `/messages/${m.id}`, null, 'DELETE')).status, 200);
  assert.equal((await api('mod.anna', '/admin/reports')).json.reports[0].snapshot.text, 'сообщение боба');
  assert.equal((await api('carol', '/me/reports')).json.reports[0].status, 'open');
  const bobNotes = (await api('bob', '/notifications')).json.items.map((n) => n.type);
  assert.ok(!bobNotes.some((t) => /report/.test(t)), 'автор не узнаёт о жалобе');
  assert.equal((await api('bob', '/me/reports')).json.reports.length, 0);
  await api('mod.anna', `/admin/reports/${q[0].id}/resolve`, { outcome: 'removed' });
  const mine = (await api('carol', '/me/reports')).json.reports[0];
  assert.equal(mine.status, 'done');
  assert.equal(mine.outcome, 'removed');
  assert.ok((await api('carol', '/notifications')).json.items.some((n) => n.type === 'report_done'), 'пожаловавшийся получил итог');
});

test('удаление своего сообщения и запрет удаления чужого', async () => {
  const mine = (await api('carol', '/chat/general', { text: 'удалю потом' })).json.message;
  assert.equal((await api('alice', `/messages/${mine.id}`, null, 'DELETE')).status, 403);
  assert.equal((await api('carol', `/messages/${mine.id}`, null, 'DELETE')).status, 200);
  const shown = (await chat('alice')).find((x) => x.id === mine.id);
  assert.ok(shown.deleted && shown.text === '', 'показывается отметка без текста');
  const dm = (await api('alice', '/dm/carol', { text: 'личное, удалю' })).json.message;
  assert.equal((await api('carol', `/dm-messages/${dm.id}`, null, 'DELETE')).status, 403);
  assert.equal((await api('alice', `/dm-messages/${dm.id}`, null, 'DELETE')).status, 200);
  assert.ok((await api('carol', '/dm/alice?after=0')).json.gone.includes(dm.id));
});

test('без звука: уведомления не приходят, после включения — снова приходят', async () => {
  await api('alice', '/users/carol/mute', {});
  assert.deepEqual((await api('alice', '/mutes')).json.users.map((u) => u.username), ['carol']);
  await api('alice', '/notifications/read', {});
  await follow('carol', 'alice');
  assert.equal((await api('alice', '/me')).json.unread, 0);
  await api('carol', '/dm/alice', { text: 'тихое сообщение' });
  assert.equal((await api('alice', '/me')).json.unreadDm, 0, 'счётчик не растёт');
  assert.ok((await api('alice', '/dm/carol?after=0')).json.messages.some((m) => m.text === 'тихое сообщение'), 'но сообщение доходит');
  await api('alice', '/users/carol/mute', null, 'DELETE');
  await follow('carol', 'alice'); await follow('carol', 'alice');
  assert.equal((await api('alice', '/me')).json.unread, 1);
});

test('временные ограничения, права модератора, журнал и обжалование', async () => {
  assert.equal((await api('alice', '/admin/restrict', { userId: ids.bob, duration: 'hour' })).status, 403, 'без прав нельзя');
  assert.equal((await api('mod.anna', '/admin/restrict', { userId: ids.bob, duration: 'year' })).status, 400);
  assert.equal((await api('mod.anna', '/admin/restrict', { userId: ids['mod.anna'], duration: 'hour' })).status, 400);
  const t0 = Date.now();
  for (const [d, ms] of [['hour', 3600e3], ['day', 864e5], ['week', 6048e5]]) {
    const r = await api('mod.anna', '/admin/restrict', { userId: ids.bob, duration: d, category: 'abuse' });
    assert.ok(Math.abs(r.json.until - t0 - ms) < 60e3, `срок «${d}»`);
  }
  const blocked = await api('bob', '/chat/general', { text: 'пишу' });
  assert.equal(blocked.status, 403);
  assert.match(blocked.json.error, /через 7 дн/);
  assert.equal((await api('bob', '/forum', { title: 'x', body: 'y' })).status, 403);
  assert.equal((await api('bob', '/dm/alice', { text: 'x' })).status, 403);
  assert.ok((await api('bob', '/me')).json.user.restriction, 'ограничение видно самому человеку');
  const log = (await api('mod.anna', '/admin/log')).json.log;
  assert.ok(log.some((l) => l.action === 'restrict' && l.mod === 'mod.anna' && l.target === 'bob'));
  assert.equal((await api('alice', '/admin/log')).status, 403);
  const items = (await api('bob', '/me/moderation')).json.items.filter((i) => i.action === 'restrict');
  assert.equal(items.length, 3);
  assert.equal((await api('bob', '/appeals', { logId: items[0].id, text: 'коротко' })).status, 400);
  for (const it of items) assert.equal((await api('bob', '/appeals', { logId: it.id, text: 'Я никого не оскорблял, это недоразумение' })).status, 200);
  assert.equal((await api('bob', '/appeals', { logId: items[0].id, text: 'Ещё раз прошу пересмотреть' })).status, 409);
  assert.equal((await api('alice', '/appeals', { logId: items[0].id, text: 'Чужое решение обжалую' })).status, 404);
  const appeals = (await api('mod.anna', '/admin/appeals')).json.appeals;
  for (const a of appeals) await api('mod.anna', `/admin/appeals/${a.id}`, { decision: 'accept' });
  assert.equal((await api('bob', '/chat/general', { text: 'снова могу писать' })).status, 200);
  assert.ok((await api('bob', '/notifications')).json.items.some((n) => n.type === 'appeal_accepted'));
});

test('модератор удаляет чужое сообщение в чате, удаление можно обжаловать', async () => {
  const m = (await api('bob', '/chat/general', { text: 'спорное сообщение' })).json.message;
  assert.equal((await api('mod.anna', '/admin/remove', { type: 'message', id: m.id, category: 'spam' })).status, 200);
  assert.ok((await chat('carol')).find((x) => x.id === m.id).deleted);
  const item = (await api('bob', '/me/moderation')).json.items.find((i) => i.action === 'remove');
  await api('bob', '/appeals', { logId: item.id, text: 'Это не спам, а объявление о сходке' });
  const a = (await api('mod.anna', '/admin/appeals')).json.appeals[0];
  assert.equal(a.snapshot.text, 'спорное сообщение');
  await api('mod.anna', `/admin/appeals/${a.id}`, { decision: 'accept' });
  assert.equal((await chat('carol')).find((x) => x.id === m.id).text, 'спорное сообщение', 'сообщение возвращено');
});

test('сеансы: список, завершение других и уведомление о смене пароля', async () => {
  jars.alice2 = '';
  await api('alice2', '/login', { username: 'alice', password: 'kitsune-mask-7' });
  const list = (await api('alice', '/me/sessions')).json.sessions;
  assert.equal(list.length, 2);
  assert.equal(list.find((s) => s.current).agent, 'Chrome, Android');
  assert.ok(list.every((s) => s.id.length === 12), 'наружу не отдаётся ключ сеанса');
  assert.equal((await api('alice', '/me/sessions/end-others', {})).json.ended, 1);
  assert.equal((await api('alice2', '/me')).json.user, null, 'другой сеанс завершён');
  await api('alice2', '/login', { username: 'alice', password: 'kitsune-mask-7' });
  const pw = await api('alice', '/me/password', { current: 'kitsune-mask-7', next: 'password456' });
  assert.equal(pw.json.endedSessions, 1, 'смена пароля завершает другие сеансы');
  assert.ok((await api('alice', '/notifications')).json.items.some((n) => n.type === 'sec_password'));
  assert.equal((await api('alice', '/me/email', { email: 'alice.new@example.com' })).status, 400, 'без пароля почту не сменить');
  assert.equal((await api('alice', '/me/email', { email: 'alice.new@example.com', password: 'password456' })).status, 200);
  assert.ok((await api('alice', '/notifications')).json.items.some((n) => n.type === 'sec_email'));
});

test('истории: «нравится», ответ автору и пересылка; кто отметил, видит только автор', async () => {
  for (const u of ['st.author', 'st.friend', 'st.third']) ids[u] = (await reg(u)).json.user.id;
  for (const [a, b] of [['st.author', 'st.friend'], ['st.friend', 'st.author'], ['st.friend', 'st.third'], ['st.third', 'st.friend']]) await follow(a, b);
  const { id } = (await api('st.author', '/stories', { image: PNG })).json.story;
  const mineOf = async (who) => (await api(who, '/stories')).json.groups.find((g) => g.author.id === ids['st.author'])?.items[0];
  assert.equal((await mineOf('st.friend')).liked, false);
  assert.equal((await api('st.friend', `/stories/${id}/like`, {})).json.liked, true);
  assert.equal((await api('st.author', `/stories/${id}/like`, {})).status, 400, 'свою историю не отмечают');
  assert.deepEqual((await mineOf('st.author')).likers.map((u) => u.username), ['st.friend']);
  const seen = await mineOf('st.friend');
  assert.ok(seen.liked && !('likers' in seen), 'чужому список отметивших не отдаётся');
  assert.ok((await api('st.author', '/notifications')).json.items.some((n) => n.type === 'story_like' && n.actor.username === 'st.friend'));
  assert.equal((await api('st.friend', `/stories/${id}/like`, {})).json.liked, false, 'повторное нажатие снимает');

  const reply = await api('st.friend', '/dm/st.author', { text: 'Как ты сделал парик?', storyId: id });
  assert.equal(reply.status, 200, JSON.stringify(reply.json));
  assert.equal(reply.json.message.story.author, 'st.author');
  const got = (await api('st.author', '/dm/st.friend')).json.messages.at(-1);
  assert.ok(got.text === 'Как ты сделал парик?' && got.story.own && got.story.image);

  assert.equal((await api('st.friend', '/dm/st.third', { storyId: id })).status, 200, 'историю можно переслать без текста');
  const sent = async () => (await api('st.third', '/dm/st.friend')).json.messages.at(-1).story;
  assert.equal((await sent()).author, 'st.author');
  assert.equal((await api('st.third', '/dm')).json.conversations[0].last, 'История');
  assert.equal((await api('st.friend', '/dm/st.third', { text: '' })).status, 400, 'пустое сообщение без истории не уходит');
  assert.equal((await api('st.friend', '/dm/st.author', { text: 'привет', storyId: 'нет-такой' })).status, 404);

  // автор закрыл профиль: переславший её друг не раскрывает историю постороннему
  await api('st.author', '/me/privacy', { visibility: 'friends' });
  assert.deepEqual(await sent(), { id, image: null }, 'ни фото, ни автора');
  assert.equal((await api('st.third', `/stories/${id}/like`, {})).status, 404);
  assert.equal((await api('st.third', '/dm/st.friend', { storyId: id })).status, 404);
  // удалённая история пропадает и из переписки, текст ответа остаётся
  await api('st.author', '/stories/' + id, undefined, 'DELETE');
  const after = (await api('st.author', '/dm/st.friend')).json.messages.at(-1);
  assert.ok(after.text && after.story.image === null);
});

test('истории: незнакомому человеку чужую историю переслать нельзя, ответ автору уходит запросом', async () => {
  await reg('st.new');
  const { id } = (await api('st.author', '/stories', { image: PNG })).json.story;
  await api('st.author', '/me/privacy', { visibility: 'all' });
  assert.equal((await api('st.new', '/dm/st.third', { storyId: id })).status, 400);
  const r = await api('st.new', '/dm/st.author', { text: 'Классный образ', storyId: id });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.request, true);
});
