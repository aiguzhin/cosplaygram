// Голосовые сообщения: отправка в личку и общий чат, кто может слушать запись, удаление, проверки.
// Запускает сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 4500 + Math.floor(Math.random() * 400);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-voice-'));
// Короткий «звук»: сервер смотрит только на первые байты (WebM), сам звук не разбирает
const AUDIO = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('test-voice-bytes-'.repeat(40))]);
const VOICE = { data: 'data:audio/webm;codecs=opus;base64,' + AUDIO.toString('base64'), duration: 3.4, peaks: '123456789'.repeat(6) };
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
  for (const u of ['mod.vera', 'dana', 'erik', 'fara']) await reg(u);
  for (const [a, b] of [['dana', 'erik'], ['erik', 'dana']]) await api(a, `/users/${b}/follow`, {});
});
test.after(() => { srv?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('голосовое в личке слышат только двое, удаление стирает запись', async () => {
  const sent = await api('dana', '/dm/erik', { voice: VOICE });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const v = sent.json.message.voice;
  assert.ok(v && v.url.startsWith('/voice/'));
  assert.equal(v.duration, 3.4);
  assert.equal(v.peaks.length, 48);

  const got = (await api('erik', '/dm/dana?after=0')).json.messages.at(-1);
  assert.equal(got.voice.url, v.url, 'собеседник получает голосовое');
  assert.equal(got.text, '');
  const list = (await api('erik', '/dm')).json.conversations[0];
  assert.equal(list.last, 'Голосовое сообщение');

  const r = await listen('erik', v.url);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /audio\/webm/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), AUDIO);
  const part = await listen('erik', v.url, { range: 'bytes=0-9' });
  assert.equal(part.status, 206, 'перемотка (Range) работает — нужна Safari');
  assert.equal((await part.arrayBuffer()).byteLength, 10);

  assert.equal((await listen('fara', v.url)).status, 403, 'посторонний не слышит');
  assert.equal((await fetch(U + v.url)).status, 401, 'гость не слышит');

  assert.equal((await api('dana', `/dm-messages/${sent.json.message.id}`, null, 'DELETE')).status, 200);
  assert.equal((await listen('dana', v.url)).status, 404, 'после удаления записи нет на сервере');
  const after = (await api('erik', '/dm/dana?after=0')).json.messages.at(-1);
  assert.equal(after.deleted, true);
  assert.equal(after.voice, null);
});

test('голосовое в общем чате, удаление модератором и обжалование', async () => {
  const sent = await api('fara', '/chat/general', { voice: VOICE });
  assert.equal(sent.status, 200);
  const v = sent.json.message.voice;
  assert.equal((await listen('dana', v.url)).status, 200, 'участники чата слышат');
  const msg = (await api('dana', '/chat/general?after=0')).json.messages.find((m) => m.id === sent.json.message.id);
  assert.equal(msg.voice.url, v.url);

  assert.equal((await api('mod.vera', `/messages/${msg.id}`, { category: 'spam' }, 'DELETE')).status, 200);
  assert.equal((await listen('dana', v.url)).status, 403, 'удалённое модератором другие уже не слышат');
  assert.equal((await listen('mod.vera', v.url)).status, 200, 'модератор слышит для обжалования');

  const { json } = await api('fara', '/me/moderation');
  const logId = json.items[0]?.id;
  assert.ok(logId, 'решение модератора видно автору');
  {
    await api('fara', '/appeals', { logId, text: 'Это было обычное приветствие голосом, без спама' });
    const ap = (await api('mod.vera', '/admin/appeals')).json.appeals[0];
    await api('mod.vera', `/admin/appeals/${ap.id}`, { decision: 'accept' });
    const back = (await api('dana', '/chat/general?after=0')).json.messages.find((m) => m.id === msg.id);
    assert.equal(back.deleted, false, 'после обжалования голосовое вернулось');
    assert.equal(back.voice?.url, v.url);
    assert.equal(back.text, '');
  }
});

test('проверки: формат, длина, пустое сообщение, запрет писать в личку чужому', async () => {
  const bad = await api('dana', '/chat/general', { voice: { ...VOICE, data: 'data:text/html;base64,PGI+' } });
  assert.equal(bad.status, 400);
  assert.equal((await api('dana', '/chat/general', { voice: { ...VOICE, duration: 400 } })).status, 400, 'больше 2 минут нельзя');
  assert.equal((await api('dana', '/chat/general', { voice: { ...VOICE, duration: 0.1 } })).status, 400, 'слишком короткое');
  assert.equal((await api('dana', '/chat/general', {})).status, 400);
  // fara не взаимный подписчик dana: по умолчанию личка только для взаимных
  assert.notEqual((await api('fara', '/dm/dana', { voice: VOICE })).status, 200);
});
