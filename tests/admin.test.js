// Админ-панель: права модератора и разработчика, тарифы и сроки подписок, закрытые разделы, содержимое, рассылка.
// Запускает сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 5300 + Math.floor(Math.random() * 300);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-admin-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const jars = {}, ids = {};
let srv;

async function start() {
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA_DIR: DATA, NODE_ENV: 'test', DEV_USERNAMES: 'chief' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился')), 40000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => { if (c) fail(new Error('сервер завершился с кодом ' + c)); });
  });
}
async function api(who, p, body, method) {
  const r = await fetch(U + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', cookie: jars[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc && /sid=[a-f0-9]/.test(sc)) jars[who] = sc.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
const reg = (u) => api(u, '/register', { username: u, password: 'kitsune-mask-7', email: u + '@example.com', name: 'Имя ' + u, ageOk: true, termsOk: true });

test.before(async () => {
  await start();
  for (const u of ['chief', 'moder', 'anya', 'boris']) ids[u] = (await reg(u)).json.user.id;
  assert.equal((await api('chief', `/admin/users/${ids.moder}`, { role: 'admin' })).status, 200);
});
test.after(() => { srv?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('права: участник не видит панель, модератор не меняет тарифы, сайт и роли', async () => {
  for (const p of ['/admin/overview', '/admin/content?type=post', '/admin/users', '/admin/users/' + ids.boris, '/admin/plans', '/admin/site']) assert.equal((await api('anya', p)).status, 403, p);
  for (const p of ['/admin/overview', '/admin/content?type=post', '/admin/users/' + ids.boris, '/admin/plans']) assert.equal((await api('moder', p)).status, 200, p);
  assert.equal((await api('moder', '/admin/site')).status, 403);
  assert.equal((await api('moder', '/admin/site', { off: ['forum'] })).status, 403);
  assert.equal((await api('moder', '/admin/plans', { plans: [] })).status, 403);
  assert.equal((await api('moder', '/admin/broadcast', { text: 'Всем привет' })).status, 403);
  assert.equal((await api('moder', '/admin/users/' + ids.anya, { role: 'admin' })).status, 403);
  assert.equal((await api('moder', '/admin/users/' + ids.chief, { plan: 'pro' })).status, 403, 'разработчика модератор не меняет');
  assert.equal((await api('moder', `/admin/users/${ids.chief}/clean`, { what: 'bio' })).status, 403);
});

test('карточка участника: без почты; подписка со сроком, история и возврат на бесплатный тариф', async () => {
  const card = (await api('moder', '/admin/users/' + ids.anya)).json;
  assert.ok(card.user && card.counts.posts === 0);
  assert.doesNotMatch(JSON.stringify(card), /@example\.com/, 'почта модератору не показывается');
  const r = await api('moder', '/admin/users/' + ids.anya, { plan: 'pro', days: 30, note: 'Конкурс' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const left = r.json.user.planUntil - Date.now();
  assert.ok(left > 29 * 864e5 && left <= 30 * 864e5);
  const me = (await api('anya', '/me')).json.user;
  assert.ok(me.plan === 'pro' && me.planUntil > 0);
  assert.equal((await api('moder', '/admin/users/' + ids.anya)).json.plans[0].note, 'Конкурс');
  assert.equal((await api('moder', '/admin/users/' + ids.anya, { plan: 'pro', days: 17 })).status, 400);
  assert.equal((await api('moder', '/admin/users/' + ids.anya, { plan: 'gold' })).status, 400);
  assert.equal((await api('moder', '/admin/users?filter=paid')).json.users.length, 1);
});

test('тарифы: цена, новый тариф, нельзя удалить тот, которым пользуются', async () => {
  const { plans } = (await api('chief', '/admin/plans')).json;
  assert.deepEqual(plans.map((p) => p.id), ['free', 'pro', 'max']);
  const save = (list) => api('chief', '/admin/plans', { plans: list });
  assert.equal((await save([{ ...plans[0], price: 100 }, plans[1], plans[2]])).status, 400, 'бесплатный остаётся бесплатным');
  assert.equal((await save([plans[0], plans[2]])).status, 409, 'у участницы тариф «Про»');
  const ok = await save([plans[0], { ...plans[1], price: 2490 }, { ...plans[2], on: false }, { id: '', name: 'Фестиваль', price: 15000, period: 'once', tag: 'Для организаторов', now: 'Афиша на главной\n\nЗначок', later: [], on: true }]);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const site = (await api('anya', '/me')).json.site;
  assert.deepEqual(site.plans.map((p) => p.name), ['Бесплатный', 'Про', 'Фестиваль'], 'скрытый тариф участники не видят');
  assert.equal(site.plans[1].price, 2490);
  assert.deepEqual(site.plans[2].now, ['Афиша на главной', 'Значок']);
  assert.equal(site.planNames.max, 'Макс', 'название нужно для значка тех, у кого он уже есть');
});

test('сайт: объявление, закрытый раздел и закрытая регистрация', async () => {
  assert.equal((await api('chief', '/admin/site', { notice: { on: true, text: 'Сбор заявок', link: 'javascript:alert(1)' } })).status, 400);
  await api('chief', '/admin/site', { notice: { on: true, text: 'Сбор заявок', link: '#/events' }, off: ['forum', 'нет-такого'], signup: false });
  const { site } = (await api('anya', '/me')).json;
  assert.ok(site.notice.text === 'Сбор заявок' && site.notice.link === '#/events');
  assert.deepEqual(site.off, ['forum']);
  assert.equal((await api('anya', '/forum')).status, 403);
  assert.equal((await api('moder', '/forum')).status, 200, 'администрация закрытый раздел видит');
  assert.equal((await api('anya', '/feed')).status, 200);
  const guest = (await api('guest', '/me')).json.site;
  assert.ok(guest.signup === false && !('plans' in guest));
  assert.equal((await reg('newone')).status, 403);
  await api('chief', '/admin/site', { off: [], signup: true });
  assert.equal((await api('anya', '/forum')).status, 200);
  assert.equal((await reg('newone')).status, 200);
});

test('записи: поиск, удаление истории и объявления с фото и уведомлением автору', async () => {
  const story = (await api('boris', '/stories', { image: PNG })).json.story.id;
  const post = (await api('boris', '/posts', { kind: 'costume', character: 'Кики', fandom: 'Ведьмина служба доставки', source: 'anime', caption: 'Платье', slides: [{ image: PNG }] })).json.post.id;
  const list = async (type, q = '') => (await api('moder', `/admin/content?type=${type}&q=${encodeURIComponent(q)}`)).json.items;
  assert.equal((await list('post', 'кики'))[0].id, post);
  assert.equal((await list('post', 'нет такого')).length, 0);
  const [s] = await list('story');
  assert.ok(s.id === story && s.image);
  for (const type of ['comment', 'thread', 'reply', 'message', 'event', 'listing', 'place']) assert.ok(Array.isArray(await list(type)), type);
  assert.equal((await api('moder', '/admin/content?type=dm')).status, 400, 'личных сообщений в панели нет');
  assert.equal((await api('anya', '/admin/remove', { type: 'story', id: story })).status, 403);
  assert.equal((await api('moder', '/admin/remove', { type: 'story', id: story, category: 'spam' })).status, 200);
  assert.equal((await list('story')).length, 0);
  assert.notEqual((await fetch(U + s.image, { headers: { cookie: jars.boris } })).status, 200, 'фото удалено вместе с историей');
  assert.ok((await api('boris', '/notifications')).json.items.some((n) => n.type === 'mod_removed'));
  const thing = (await api('boris', '/listings', { kind: 'sale', title: 'Парик Кики', city: 'Алматы', country: 'KZ', price: 5000, condition: 'good', category: 'wig', delivery: ['pickup'], images: [PNG] })).json.id;
  const [l] = await list('listing', 'парик');
  assert.ok(l.id === thing && l.image);
  assert.equal((await api('moder', '/admin/remove', { type: 'listing', id: thing, category: 'spam' })).status, 200);
  assert.equal((await list('listing')).length, 0);
  assert.notEqual((await fetch(U + l.image, { headers: { cookie: jars.boris } })).status, 200);
});

test('профиль: модератор убирает описание; рассылка приходит всем один раз', async () => {
  await api('boris', '/me', { name: 'Борис', bio: 'реклама' }, 'PATCH');
  assert.equal((await api('moder', `/admin/users/${ids.boris}/clean`, { what: 'bio' })).status, 200);
  assert.equal((await api('moder', `/admin/users/${ids.boris}/clean`, { what: 'password' })).status, 400);
  assert.equal((await api('boris', '/me')).json.user.bio, '');
  const r = await api('chief', '/admin/broadcast', { text: 'Открыт приём работ на конкурс' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.sent, 5);
  assert.equal((await api('chief', '/admin/broadcast', { text: 'Ещё раз' })).status, 429);
  assert.equal((await api('anya', '/notifications')).json.items.filter((n) => n.type === 'news' && n.note.includes('конкурс')).length, 1);
  const { total } = (await api('moder', '/admin/overview')).json;
  assert.ok(total.users === 5 && total.posts === 1);
});

test('срок подписки вышел: после перезапуска тариф бесплатный, участник знает об этом', async () => {
  const gone = new Promise((ok) => srv.once('exit', ok));
  srv.kill();
  await gone;
  const { connect } = require('../db');
  const old = process.env.DATA_DIR;
  process.env.DATA_DIR = DATA;
  const db = await connect();
  await db.query('UPDATE users SET plan_until = $2 WHERE id = $1', [ids.anya, Date.now() - 1000]);
  await db.close?.();
  process.env.DATA_DIR = old || '';
  await start();
  await new Promise((r) => setTimeout(r, 500));
  const me = (await api('anya', '/me')).json.user;
  assert.ok(me.plan === 'free' && me.planUntil === 0);
  assert.ok((await api('anya', '/notifications')).json.items.some((n) => n.type === 'plan_ended'));
});
