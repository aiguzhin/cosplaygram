// Защита сайта: вход, сеансы, сброс пароля, админ-панель, лимиты, файлы, заголовки, закрытые данные.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const security = require('../security');

const ROOT = path.join(__dirname, '..');
const PORT = 5000 + Math.floor(Math.random() * 400);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-sec-'));
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-secm-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PASS = 'kitsune-mask-7';
let srv, smtp;
const jars = {};
const letters = [];

// ip — откуда «пришёл» запрос: сервер верит первому прокси, как на настоящем сервере
async function api(who, p, body, { method, ip = '10.0.0.1', headers = {} } = {}) {
  const r = await fetch(U + '/api' + p, {
    method: method || (body ? 'POST' : 'GET'), body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(jars[who] ? { cookie: jars[who] } : {}), ...headers },
  });
  const sc = r.headers.get('set-cookie');
  if (sc && /sid=[a-f0-9]/.test(sc)) jars[who] = sc.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => ({})), cookie: sc };
}
const reg = (u, extra = {}) => api(u, '/register', { username: u, password: PASS, email: u.replace('.', '') + '@example.com', name: u, ageOk: true, termsOk: true, ...extra });
const idOf = async (u) => (await api('mod.aru', '/users/' + u)).json.user.id;

// Маленький почтовый сервер: принимает письма сайта и складывает их в letters
function fakeSmtp() {
  return net.createServer((s) => {
    let data = null;
    s.write('220 test\r\n');
    s.on('error', () => {});
    s.on('data', (chunk) => {
      for (const line of chunk.toString().split('\r\n')) {
        if (data !== null) { if (line === '.') { letters.push(data); data = null; s.write('250 ok\r\n'); } else data += line + '\n'; continue; }
        if (/^DATA/i.test(line)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) s.end('221 bye\r\n'); else if (line) s.write('250 ok\r\n');
      }
    });
  });
}
const lastLink = () => {
  const [head, ...body] = letters.at(-1).split('\n\n');
  let text = body.join('\n\n');
  if (/base64/i.test(head)) text = Buffer.from(text, 'base64').toString();
  else if (/quoted-printable/i.test(head)) text = text.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return /#\/reset\?t=([\w-]+)/.exec(text)[1];
};
const until = async (fn) => { for (let i = 0; i < 50; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error('не дождались'); };

test.before(async () => {
  smtp = fakeSmtp();
  await new Promise((ok) => smtp.listen(0, ok));
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT, DATA_DIR: DATA, MEDIA_DIR: MEDIA, NODE_ENV: 'test', DEV_USERNAMES: 'mod.aru,boss.reserved',
    SMTP_URL: `smtp://localhost:${smtp.address().port}?ignoreTLS=true`, MAIL_FROM: 'help@example.com' } });
  await new Promise((ok, no) => { srv.stdout.on('data', (d) => /запущен на порту/.test(d) && ok()); srv.on('exit', () => no(new Error('сервер не запустился'))); });
  for (const u of ['mod.aru', 'vera', 'oleg', 'lena']) assert.equal((await reg(u)).status, 200, u);
});
test.after(() => { srv?.kill(); smtp?.close(); for (const d of [DATA, MEDIA]) fs.rmSync(d, { recursive: true, force: true }); });

test('пароли: новый хеш стойкий, старые записи подходят и просят обновления', async () => {
  const h = await security.hashPassword('Ночной-Лис');
  assert.match(h, /^scrypt\$16384\$8\$5\$/);
  assert.deepEqual(await security.checkPassword('Ночной-Лис', h), { ok: true, stale: false });
  assert.deepEqual(await security.checkPassword('ночной-лис', h), { ok: false, stale: false });
  const old = 'abcd:' + crypto.scryptSync('старый пароль', 'abcd', 32).toString('hex');
  assert.deepEqual(await security.checkPassword('старый пароль', old), { ok: true, stale: true });
  assert.deepEqual(await security.checkPassword('что угодно', null), { ok: false, stale: false });
  for (const p of ['1234567', 'password123', 'aaaaaaaaaa', 'vera.cosplay']) assert.ok(security.passwordProblem(p, { username: 'vera.cosplay' }), p);
  assert.equal(security.passwordProblem(PASS, { username: 'vera' }), '');
});

test('простой пароль и ник разработчика при регистрации не проходят', async () => {
  assert.equal((await reg('masha', { password: 'qwerty123' })).status, 400);
  assert.equal((await reg('boss.reserved')).status, 409, 'ник из DEV_USERNAMES нельзя занять');
});

test('заголовки: CSP без посторонних скриптов, защита от встраивания, без имени движка', async () => {
  for (const p of ['/', '/rules', '/u/vera']) {
    const r = await fetch(U + p);
    const csp = r.headers.get('content-security-policy');
    const scripts = /script-src ([^;]+)/.exec(csp)[1];
    assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(scripts), scripts);
    assert.match(csp, /object-src 'none'/);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
  }
  // каждый короткий скрипт страницы разрешён по отпечатку
  const r = await fetch(U + '/');
  const html = await r.text(), csp = r.headers.get('content-security-policy');
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(csp.includes(crypto.createHash('sha256').update(code).digest('base64')));
  const https = await fetch(U + '/', { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.match(https.headers.get('strict-transport-security'), /max-age=31536000/);
});

test('cookie: HttpOnly, SameSite, по https — Secure; ключ сеанса из базы не подходит для входа', async () => {
  const r = await api('vera', '/login', { username: 'vera', password: PASS }, { headers: { 'X-Forwarded-Proto': 'https' } });
  for (const flag of ['HttpOnly', 'SameSite=Lax', 'Secure']) assert.ok(r.cookie.includes(flag), flag);
  const key = /sid=([a-f0-9]+)/.exec(jars.vera)[1];
  const stored = crypto.createHash('sha256').update(key).digest('hex');
  jars.thief = 'sid=' + stored.slice(0, 48);
  assert.equal((await api('thief', '/me')).json.user, null);
  assert.equal((await api('vera', '/me')).json.user.username, 'vera');
});

test('запрос с чужого сайта ничего не меняет', async () => {
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'null' }])
    assert.equal((await api('vera', '/me', { bio: 'взломано' }, { method: 'PATCH', headers })).status, 403, JSON.stringify(headers));
  assert.equal((await api('vera', '/me', { bio: 'Шью плащи' }, { method: 'PATCH', headers: { Origin: U } })).status, 200);
});

test('подбор пароля: лимит держится и при одновременных запросах, и при смене адреса', async () => {
  const many = await Promise.all(Array.from({ length: 30 }, () => api('x', '/login', { username: 'oleg', password: 'неверный' }, { ip: '10.1.0.1' })));
  assert.equal(many.filter((r) => r.status === 401).length, 10, 'проверено не больше 10 паролей');
  assert.equal(many.filter((r) => r.status === 429).length, 20);
  // перебор ников с одного адреса
  let checked = 0;
  for (let i = 0; i < 70; i++) if ((await api('x', '/login', { username: 'nobody' + i, password: 'неверный' }, { ip: '10.1.0.2' })).status === 401) checked++;
  assert.equal(checked, 60);
  // один профиль с множества адресов
  let one = 0;
  for (let i = 0; i < 70; i++) if ((await api('x', '/login', { username: 'lena', password: 'неверный' }, { ip: '10.2.0.' + i })).status === 401) one++;
  assert.equal(one, 60);
  const log = (await api('mod.aru', '/admin/security')).json.log;
  assert.ok(log.some((l) => l.kind === 'blocked' && l.username === 'oleg' && l.net === '10.1.0.x'), JSON.stringify(log.slice(0, 5)));
  assert.ok(!JSON.stringify(log).includes('nobody'), 'введённые наугад ники в журнал не попадают');
});

test('удачный вход после неудачных: человек узнаёт об этом', async () => {
  await reg('kira', {});
  for (let i = 0; i < 6; i++) await api('x', '/login', { username: 'kira', password: 'неверный' }, { ip: '10.3.0.1' });
  assert.equal((await api('kira', '/login', { username: 'kira', password: PASS }, { ip: '10.3.0.1', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0' } })).status, 200);
  const types = (await api('kira', '/notifications')).json.items.map((n) => n.type);
  assert.ok(types.includes('sec_guess'), types.join());
  assert.ok(types.includes('sec_login'), 'новый браузер');
});

test('сброс пароля: ссылка в письме работает один раз и выгоняет чужих', async () => {
  const before = letters.length;
  assert.deepEqual((await api('g', '/password/forgot', { email: 'нет@example.com'.replace('нет', 'nobody') })).json, { ok: true }, 'про чужую почту ничего не сообщаем');
  assert.deepEqual((await api('g', '/password/forgot', { email: 'lena@example.com' })).json, { ok: true });
  await until(() => letters.length > before);
  assert.equal(letters.length, before + 1);
  assert.match(letters.at(-1), /To: lena@example\.com/);
  const first = lastLink();
  assert.equal((await api('g', '/password/check', { token: first })).json.username, 'lena');
  // новая ссылка отменяет прежнюю
  await api('g', '/password/forgot', { email: 'lena@example.com' });
  await until(() => letters.length > before + 1);
  const token = lastLink();
  assert.equal((await api('g', '/password/check', { token: first })).status, 410);
  assert.equal((await api('g', '/password/reset', { token, password: '12345678' })).status, 400, 'простой пароль');
  // две одновременные попытки — сработает одна
  const two = await Promise.all([1, 2].map((i) => api('new' + i, '/password/reset', { token, password: 'новая-маска-' + i })));
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 410]);
  const i = two.findIndex((r) => r.status === 200) + 1;
  assert.equal((await api('lena', '/me')).json.user, null, 'прежние сеансы закрыты');
  assert.equal((await api('new' + i, '/me')).json.user.username, 'lena');
  assert.equal((await api('lena', '/login', { username: 'lena', password: PASS }, { ip: '10.4.0.1' })).status, 401, 'старый пароль не подходит');
  assert.equal((await api('lena', '/login', { username: 'lena', password: 'новая-маска-' + i }, { ip: '10.4.0.1' })).status, 200);
});

test('ссылка от поддержки: только разработчик, не для разработчиков', async () => {
  const oleg = await idOf('oleg');
  assert.equal((await api('vera', `/admin/users/${oleg}/reset`, {})).status, 403);
  const { link } = (await api('mod.aru', `/admin/users/${oleg}/reset`, {})).json;
  const token = /t=([\w-]+)$/.exec(link)[1];
  assert.equal((await api('g', '/password/check', { token })).json.username, 'oleg');
  assert.equal((await api('mod.aru', `/admin/users/${await idOf('mod.aru')}/reset`, {})).status, 403);
  assert.ok((await api('mod.aru', '/admin/log')).json.log.some((l) => l.action === 'reset_link' && l.target === 'oleg'));
});

test('админ-панель закрыта от участников, попытка записана', async () => {
  for (const p of ['/admin/reports', '/admin/users', '/admin/backup', '/admin/auth', '/admin/security', '/admin/log', '/admin/themes', '/admin/tracks', '/admin/appeals'])
    assert.equal((await api('vera', p)).status, 403, p);
  assert.equal((await api('vera', `/admin/users/${await idOf('vera')}`, { role: 'dev' })).status, 403);
  assert.equal((await api('guest', '/admin/users')).status, 401);
  assert.ok((await api('mod.aru', '/admin/security')).json.log.some((l) => l.kind === 'admin_denied' && l.username === 'vera'));
  // приём всей базы по сети убран
  assert.equal((await api('mod.aru', '/migrate/import', { tables: {} })).status, 404);
  assert.equal((await api('mod.aru', '/admin/migrate/push', {})).status, 404);
  const backup = (await api('mod.aru', '/admin/backup')).json.tables;
  for (const t of ['dms', 'voices', 'sessions', 'settings', 'identities']) assert.ok(!(t in backup), t);
  assert.ok(!JSON.stringify(backup.users).includes('scrypt$'));
});

test('файлы: под видом фото, голоса и видео не сохранить другое', async () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  assert.equal((await api('vera', '/me/cover', { image: 'data:image/png;base64,' + html })).status, 400);
  assert.equal((await api('vera', '/me/cover', { image: 'data:image/svg+xml;base64,' + html })).status, 400);
  assert.equal((await api('vera', '/chat/general', { voice: { data: 'data:audio/webm;base64,' + html, duration: 2 } })).status, 400);
  const v = await fetch(U + '/api/videos', { method: 'POST', body: Buffer.from(html), headers: { 'Content-Type': 'video/mp4', cookie: jars.vera } });
  assert.equal(v.status, 400);
  // тип берётся из файла, а не из подписи
  const { user } = (await api('vera', '/me/cover', { image: PNG.replace('image/png', 'image/gif') })).json;
  assert.equal((await fetch(U + user.cover, { headers: { cookie: jars.vera } })).headers.get('content-type'), 'image/png');
});

test('размер запроса: гость не пришлёт большой файл', async () => {
  const big = { username: 'x'.repeat(200_000), password: 'x' };
  assert.equal((await api('guest', '/login', big)).status, 413);
  assert.equal((await api('guest', '/posts', big)).status, 401, 'закрытый раздел даже не читает тело');
});

test('объявления: чужое фото и посторонний адрес вместо фото не проходят', async () => {
  const item = { kind: 'sale', title: 'Парик', city: 'Алматы', price: 5000, condition: 'good', delivery: ['pickup'] };
  const own = await api('vera', '/listings', { ...item, images: [PNG] });
  assert.equal(own.status, 200, JSON.stringify(own.json));
  const { listing } = (await api('vera', '/listings/' + own.json.id)).json;
  for (const x of [listing.images[0], '/img///evil.example/x.png', '/img//x" onerror="alert(1)'])
    assert.equal((await api('oleg', '/login', { username: 'oleg', password: PASS }, { ip: '10.5.0.1' })).status && (await api('oleg', '/listings', { ...item, images: [x] })).status, 400, x);
  assert.equal((await api('vera', '/listings/' + own.json.id, { ...item, images: [listing.images[0]] }, { method: 'PUT' })).status, 200, 'своё фото при правке остаётся');
  assert.equal((await api('oleg', '/listings/' + own.json.id, { ...item, images: [PNG] }, { method: 'PUT' })).status, 403);
  assert.equal((await api('oleg', '/listings/' + own.json.id, null, { method: 'DELETE' })).status, 403);
  assert.equal((await api('vera', '/listings', { ...item, price: -5, images: [PNG] })).status, 400, 'цену проверяет сервер');
});

test('закрытый профиль и скрытый город не видны через поиск, каталог и обложки', async () => {
  await reg('tihon', { city: 'Кокшетау', visibility: 'friends' });
  await api('tihon', '/me', { bio: 'секретное описание', city: 'Кокшетау', specialty: 'тайный крой', socials: { instagram: 'tihon_ig' } }, { method: 'PATCH' });
  const { post } = (await api('tihon', '/posts', { kind: 'costume', character: 'Мику', charId: 'miku', slides: [{ image: PNG }] })).json;
  const all = [];
  for (const p of ['/search?q=' + encodeURIComponent('кокшетау'), '/search?q=' + encodeURIComponent('секретное'), '/users', '/suggestions', '/search?q=tihon', '/users/tihon', '/characters', '/feed'])
    all.push(JSON.stringify((await api('vera', p)).json));
  assert.ok(!all[0].includes('tihon') && !all[1].includes('tihon'), 'по скрытому не ищется');
  for (const t of all) for (const secret of ['Кокшетау', 'секретное описание', 'тайный крой', 'tihon_ig', post.slides[0].image]) assert.ok(!t.includes(secret), secret);
  for (const [p, body] of [['like', {}], ['save', {}], ['comments', { text: 'вижу' }]]) assert.equal((await api('vera', `/posts/${post.id}/${p}`, body)).status, 404, p);
  assert.equal((await api('tihon', `/posts/${post.id}/like`, {})).status, 200, 'автору своя работа доступна');
  assert.equal((await api('tihon', '/me')).json.user.bio, 'секретное описание');
});

test('копия своих данных не выдаёт скрытые и удалённые сообщения', async () => {
  await reg('nika'); await reg('zlata');
  await api('nika', '/users/zlata/block', {});
  await api('zlata', '/dm/nika', { text: 'сообщение от заблокированной' });
  const r = await fetch(U + '/api/me/export', { headers: { cookie: jars.nika } });
  assert.ok(!(await r.text()).includes('сообщение от заблокированной'));
});

test('удаление профиля стирает и файлы видео', async () => {
  await reg('video.del');
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(512, 7)]);
  const up = await fetch(U + '/api/videos', { method: 'POST', body: mp4, headers: { 'Content-Type': 'video/mp4', cookie: jars['video.del'] } });
  const { id } = await up.json();
  assert.ok(fs.existsSync(path.join(MEDIA, id + '.mp4')));
  assert.equal((await api('video.del', '/me', { password: PASS }, { method: 'DELETE' })).status, 200);
  assert.ok(!fs.existsSync(path.join(MEDIA, id + '.mp4')));
});

test('рассылка: больше 40 сообщений в минуту не отправить', async () => {
  await reg('spam.er');
  const r = [];
  for (let i = 0; i < 42; i++) r.push((await api('spam.er', '/chat/general', { text: 'реклама ' + i })).status);
  assert.equal(r.filter((s) => s === 200).length, 40);
  assert.equal(r.at(-1), 429);
});

test('частота запросов гостя ограничена', async () => {
  const r = await Promise.all(Array.from({ length: 330 }, () => api('nobody', '/me', null, { ip: '10.9.9.9' })));
  assert.equal(r.filter((x) => x.status === 429).length, 30);
});

test('переезд на другой адрес: вход переносится один раз, чужой пропуск не впускает', async () => {
  const http = require('http');
  // запрос на любой из адресов сайта; UA и сеть — как у одного и того же браузера
  const go = (host, p, { cookie, ip = '10.0.0.7', ua = 'Firefox', method = 'GET', accept = 'text/html' } = {}) => new Promise((ok, bad) => {
    http.request({ host: 'localhost', port: PORT, path: p, method, headers: { Host: host, Accept: accept, 'User-Agent': ua, 'X-Forwarded-For': ip, ...(cookie ? { cookie } : {}) } }, (r) => {
      let body = ''; r.on('data', (d) => (body += d)); r.on('end', () => ok({ status: r.statusCode, to: r.headers.location, cookie: r.headers['set-cookie']?.[0], cache: r.headers['cache-control'], body }));
    }).on('error', bad).end();
  });
  const OLD = 'cosplaygram.com', NEW = 'cosplaygram.kz'; // в тестах главный адрес — .kz, старым считается второй
  const pass = async (cookie, p = '/') => { const r = await go(OLD, p, { cookie }); assert.equal(r.status, 302); assert.match(r.cache, /no-store/); return r.to.replace('https://' + NEW, ''); };
  const me = async (cookie) => JSON.parse((await go(NEW, '/api/me', { cookie })).body).user?.username;
  await api('lena', '/login', { username: 'lena', password: PASS });
  const old = jars.lena;

  // гость и неверная cookie — обычная пересылка без пропуска
  for (const cookie of [undefined, 'sid=' + 'a'.repeat(48)]) {
    const r = await go(OLD, '/p/abc?x=1', { cookie });
    assert.deepEqual([r.status, r.to], [301, 'https://cosplaygram.kz/p/abc?x=1']);
  }
  // открытому приложению — понятный ответ, а не пересылка на чужой для него домен
  const moved = await go(OLD, '/api/me', { cookie: old, accept: '*/*' });
  assert.equal(moved.status, 409);
  assert.equal(JSON.parse(moved.body).code, 'moved');

  // пропуск из другой сети или другого браузера не действует и сгорает
  for (const other of [{ ip: '10.9.9.9' }, { ua: 'Chrome' }]) {
    const link = await pass(old);
    assert.equal((await go(NEW, link, other)).cookie, undefined);
    assert.equal((await go(NEW, link)).cookie, undefined, 'пропуск одноразовый');
  }
  assert.equal(await me(old), 'lena', 'неудачная попытка сеанс не трогает');

  // тот же браузер: сеанс переехал, страница та же, старый ключ больше не подходит
  const link = await pass(old, '/p/abc?x=1');
  const r = await go(NEW, link);
  assert.deepEqual([r.status, r.to], [302, '/p/abc?x=1']);
  for (const flag of ['HttpOnly', 'SameSite=Lax']) assert.ok(r.cookie.includes(flag), flag);
  jars.lena = r.cookie.split(';')[0];
  assert.equal(await me(jars.lena), 'lena');
  assert.equal(await me(old), undefined);
  assert.equal((await go(NEW, link)).cookie, undefined, 'второй раз ссылка не впускает');

  // уже вошедшего ссылка с чужим пропуском не перебрасывает в другой профиль
  await api('oleg', '/login', { username: 'oleg', password: PASS });
  assert.equal((await go(NEW, await pass(jars.oleg), { cookie: jars.lena })).cookie, undefined);

  // /enter не пересылает на другие сайты
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '/enter?to=/enter', 'javascript:1']) assert.equal((await go(NEW, '/enter?to=' + encodeURIComponent(bad))).to, '/', bad);
});
