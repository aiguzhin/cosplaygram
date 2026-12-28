// Запросы на переписку, как в Instagram: папка «Запросы», принять, удалить, «Просмотрено», настройки.
// Запускает сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 4900 + Math.floor(Math.random() * 400);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-req-'));
let srv;
const jars = {};

async function api(who, p, body, method) {
  const r = await fetch(U + '/api' + p, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', cookie: jars[who] || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = r.headers.get('set-cookie');
  if (sc && /sid=[a-f0-9]/.test(sc)) jars[who] = sc.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
const listen = (who, url, headers = {}) => fetch(U + url, { headers: { cookie: jars[who] || '', ...headers } });
const reg = (u) => api(u, '/register', { username: u, password: 'kitsune-mask-7', email: u.replace('.', '') + '@example.com', name: u, ageOk: true, termsOk: true });

test.before(async () => {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: DATA, NODE_ENV: 'test', DEV_USERNAMES: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился')), 40000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => fail(new Error('сервер завершился с кодом ' + c)));
  });
  for (const u of ['mod.lena', 'ilya', 'kira', 'lev', 'mira']) await reg(u);
});
test.after(() => { srv?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

const VOICE = { data: 'data:audio/webm;base64,' + Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('voice'.repeat(50))]).toString('base64'), duration: 2, peaks: '' };
const conv = async (who, other) => (await api(who, '/dm')).json.conversations.find((c) => c.user.username === other);
const counts = async (who) => { const { json } = await api(who, '/me'); return { dm: json.unreadDm, rq: json.requests }; };

test('сообщение от незнакомого — запрос: в «Запросах», без счётчика и без «Просмотрено»', async () => {
  const sent = await api('ilya', '/dm/kira', { text: 'Привет! Шьёшь костюмы на заказ?' });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.request, true);
  assert.equal((await api('ilya', '/dm/kira', { voice: VOICE })).status, 403, 'второе сообщение — только после принятия');

  const c = await conv('kira', 'ilya');
  assert.equal(c.request, true, 'у получателя — в запросах');
  assert.equal(c.unread, 0);
  assert.deepEqual(await counts('kira'), { dm: 0, rq: 1 }, 'общий счётчик не растёт, растёт счётчик запросов');
  assert.equal((await conv('ilya', 'kira')).request, false, 'у отправителя — в обычных чатах');

  const view = (await api('kira', '/dm/ilya?after=0')).json;
  assert.equal(view.request, true);
  assert.equal(view.messages.length, 1);
  const sender = (await api('ilya', '/dm/kira?after=0')).json;
  assert.equal(sender.seenAt, 0, 'отправитель не видит, что запрос прочитали');
  assert.equal(sender.canWrite, false);
  assert.match(sender.why, /Запрос отправлен/);
});

test('принять запрос: переписка в «Чатах», писать можно дальше, видно «Просмотрено»', async () => {
  assert.equal((await api('kira', '/dm/ilya/accept', {})).status, 200);
  assert.equal((await conv('kira', 'ilya')).request, false);
  assert.deepEqual(await counts('kira'), { dm: 0, rq: 0 });
  const s = (await api('ilya', '/dm/kira?after=0')).json;
  assert.ok(s.seenAt > 0, 'после принятия — «Просмотрено»');
  assert.equal(s.canWrite, true);
  assert.equal((await api('ilya', '/dm/kira', { voice: VOICE })).status, 200, 'после принятия можно и голосовое');
  assert.deepEqual(await counts('kira'), { dm: 1, rq: 0 }, 'новые сообщения уже в общем счётчике');
});

test('удалить запрос: пропадает у получателя, новых сообщений от отправителя нет', async () => {
  await api('lev', '/dm/mira', { text: 'Продам реквизит недорого' });
  assert.equal((await conv('mira', 'lev')).request, true);
  assert.equal((await api('mira', '/dm/lev/clear', {})).status, 200);
  assert.equal(await conv('mira', 'lev'), undefined, 'запрос удалён из списка');
  assert.deepEqual(await counts('mira'), { dm: 0, rq: 0 });
  assert.equal((await api('mira', '/dm/lev?after=0')).json.messages.length, 0, 'история скрыта у удалившего');
  assert.equal((await api('lev', '/dm/mira?after=0')).json.messages.length, 1, 'у отправителя всё на месте — он ничего не узнаёт');
  assert.equal((await api('lev', '/dm/mira', { text: 'ну ответь' })).status, 403, 'повторный запрос не проходит');
});

test('ответ на сообщение и взаимная подписка — сразу «Чаты»; запросы можно выключить', async () => {
  for (const [a, b] of [['kira', 'mira'], ['mira', 'kira']]) await api(a, `/users/${b}/follow`, {});
  const r = await api('kira', '/dm/mira', { text: 'Идёшь на фестиваль?' });
  assert.equal(r.json.request, false, 'взаимные подписчики пишут напрямую');
  assert.equal((await conv('mira', 'kira')).request, false);

  const set = await api('lev', '/me/privacy', { dmRequests: 'off' });
  assert.equal(set.json.privacy.dmRequests, 'off');
  const no = await api('ilya', '/dm/lev', { text: 'привет' });
  assert.equal(no.status, 403);
  assert.match(no.json.error, /не принимает/);
  assert.equal((await api('lev', '/me/privacy', { dmRequests: 'maybe' })).status, 400);
});

test('удалить переписку у себя: старые сообщения скрыты, новое возвращает диалог', async () => {
  assert.equal((await api('ilya', '/dm/kira/clear', {})).status, 200);
  assert.equal(await conv('ilya', 'kira'), undefined);
  await api('kira', '/dm/ilya', { text: 'Да, шью. Какой персонаж?' });
  const c = await conv('ilya', 'kira');
  assert.ok(c && !c.request, 'новое сообщение вернуло диалог в «Чаты»');
  const msgs = (await api('ilya', '/dm/kira?after=0')).json.messages;
  assert.deepEqual(msgs.map((m) => m.text), ['Да, шью. Какой персонаж?']);
});
