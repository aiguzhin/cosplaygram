// Устойчивость: уменьшенные копии фото, кэширование файлов, честный 404, состав service worker.
// Сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 5800 + Math.floor(Math.random() * 150);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-stab-'));
const PHOTO = fs.readFileSync(path.join(ROOT, 'public/chars', fs.readdirSync(path.join(ROOT, 'public/chars')).find((f) => f.endsWith('.jpg'))));
let srv, jar = '';
const api = async (p, body, method) => {
  const r = await fetch(U + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', cookie: jar }, body: body && JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const get = (p, auth = true) => fetch(U + p, { headers: auth ? { cookie: jar } : {}, redirect: 'manual' });

test.before(async () => {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: DATA, NODE_ENV: 'test', DEV_USERNAMES: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился')), 40000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => fail(new Error('код ' + c)));
  });
  await api('/register', { username: 'stab.cos', password: 'kitsune-mask-7', email: 'stab@example.com', name: 'Проверка', ageOk: true, termsOk: true });
});
test.after(() => { srv?.kill(); fs.rmSync(DATA, { recursive: true, force: true }); });

test('фото: уменьшенная копия легче, закрыта для гостя и исчезает вместе с фото', async () => {
  const made = await api('/posts', { kind: 'costume', character: 'Проверка', slides: [{ image: 'data:image/jpeg;base64,' + PHOTO.toString('base64') }] });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const { posts } = (await api('/feed')).json;
  const src = posts[0].slides[0].image;
  if (require('../thumbs').enabled()) assert.ok(posts[0].slides[0].ratio > 0, 'у фото известны пропорции — лента не прыгает при загрузке');
  const full = await get(src);
  const small = await get(src + '?w=160');
  assert.equal(small.status, 200);
  const a = (await full.arrayBuffer()).byteLength, b = (await small.arrayBuffer()).byteLength;
  if (require('../thumbs').enabled()) { assert.equal(small.headers.get('content-type'), 'image/webp'); assert.ok(b < a / 2, `${b} должно быть заметно меньше ${a}`); }
  assert.match(small.headers.get('cache-control'), /private/);
  assert.equal((await get(src + '?w=99999')).headers.get('content-type'), 'image/jpeg', 'произвольная ширина не принимается — отдаётся исходник');
  assert.equal((await get(src + '?w=160', false)).status, 401, 'гость не видит и уменьшенную копию');
  await api('/posts/' + posts[0].id, undefined, 'DELETE');
  assert.equal((await get(src)).status, (await get(src + '?w=160')).status, 'после удаления публикации копия ведёт себя как исходник');
});
test('история: видна без подписи, автор удаляет её вместе с фото, чужую удалить нельзя', async () => {
  const image = 'data:image/jpeg;base64,' + PHOTO.toString('base64');
  const { id } = (await api('/stories', { image, text: 'подпись' })).json.story;
  const item = (await api('/stories')).json.groups[0].items.find((x) => x.id === id);
  assert.ok(item.image && !('text' in item), 'у историй нет подписей');
  const mine = jar;
  jar = '';
  assert.equal((await api('/stories/' + id, undefined, 'DELETE')).status, 401, 'гость не удаляет');
  await api('/register', { username: 'stab.other', password: 'kitsune-mask-7', email: 'stab2@example.com', name: 'Другой', ageOk: true, termsOk: true });
  assert.equal((await api('/stories/' + id, undefined, 'DELETE')).status, 403, 'чужую историю удалить нельзя');
  jar = mine;
  assert.equal((await api('/stories/' + id, undefined, 'DELETE')).status, 200);
  assert.equal((await api('/stories/' + id, undefined, 'DELETE')).status, 404);
  assert.equal((await api('/stories')).json.groups.length, 0);
  assert.notEqual((await get(item.image)).status, 200, 'фото удалено вместе с историей');
});
test('файлы: версия кэшируется надолго, страница и service worker — нет, несуществующий файл — 404', async () => {
  const html = await (await get('/')).text();
  const v = /app\.js\?v=(\d+)/.exec(html)[1];
  assert.match((await get('/app.js?v=' + v)).headers.get('cache-control'), /immutable/);
  assert.doesNotMatch((await get('/app.js')).headers.get('cache-control'), /immutable/);
  assert.equal((await get('/')).headers.get('cache-control'), 'no-cache');
  assert.equal((await get('/sw.js')).headers.get('cache-control'), 'no-cache');
  assert.equal((await get('/net-takogo.js')).status, 404);
  assert.equal((await get('/people')).status, 200);
  assert.equal((await get('/u/nik.js')).status, 200, 'ник с точкой — не файл');
});
test('service worker хранит все файлы, без которых страница не запустится', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  const need = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css)\?v=\d+)"/g)].map((m) => m[1]);
  assert.ok(need.length >= 12);
  for (const f of need) assert.ok(sw.includes(`'${f}'`), f + ' нет в service worker');
  for (const f of need) assert.ok(fs.existsSync(path.join(ROOT, 'public', f.split('?')[0])), f);
});
