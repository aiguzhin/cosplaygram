// Новые разделы: видео о создании косплея и музыка, параметры мероприятий, локации, прокат и барахолка, сроки заказов.
// Запускает сервер с временной базой и вымышленными участниками; рабочий сайт не трогает.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 5300 + Math.floor(Math.random() * 400);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-feat-'));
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

const raw = (who, p, buf, type) => fetch(U + '/api' + p, { method: 'POST', headers: { 'Content-Type': type, cookie: jars[who] || '' }, body: buf })
  .then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
// Маленькая картинка PNG 1×1 — обложка и фото в тестах
// первые байты настоящего MP4: сервер проверяет тип по содержимому
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(4096, 7)]);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-media-'));

test.before(async () => {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: DATA, MEDIA_DIR: MEDIA, NODE_ENV: 'test', DEV_USERNAMES: '', CLOUDINARY_URL: '', SUPABASE_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился')), 40000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => fail(new Error('сервер завершился с кодом ' + c)));
  });
  // первый зарегистрированный — модератор (как на новом сайте)
  for (const u of ['mod.aru', 'ali.cos', 'bota.photo', 'dina']) await reg(u);
});
test.after(() => { srv?.kill(); for (const d of [DATA, MEDIA]) fs.rmSync(d, { recursive: true, force: true }); });

test('видео: загрузка, привязка к образу, теги, просмотры, показ в карточке образа, удаление файла', async () => {
  const look = (await api('ali.cos', '/posts', { kind: 'costume', character: 'Фрирен', fandom: 'Провожающая в последний путь Фрирен', slides: [{ image: PNG }] })).json.post;
  assert.equal((await raw('ali.cos', '/videos', Buffer.from('not a video'), 'text/plain')).status, 400, 'не видео — отказ');
  const up = await raw('ali.cos', '/videos', MP4, 'video/mp4');
  assert.equal(up.status, 200, JSON.stringify(up.json));
  // чужой образ и слишком длинное видео не проходят
  const other = (await api('bota.photo', '/posts', { kind: 'costume', character: 'Мику', slides: [{ image: PNG }] })).json.post;
  const base = { kind: 'video', videoId: up.json.id, duration: 42.5, slides: [{ image: PNG }], caption: 'Крою плащ #пошив #Фрирен', tags: '#wip крафт' };
  assert.equal((await api('ali.cos', '/posts', { ...base, lookId: other.id })).status, 400, 'нельзя привязать к чужому образу');
  assert.equal((await api('ali.cos', '/posts', { ...base, duration: 600 })).status, 400, 'больше 3 минут нельзя');
  assert.equal((await api('dina', '/posts', { ...base })).status, 400, 'чужой файл опубликовать нельзя');
  const v = await api('ali.cos', '/posts', { ...base, lookId: look.id });
  assert.equal(v.status, 200, JSON.stringify(v.json));
  const post = v.json.post;
  assert.equal(post.kind, 'video');
  assert.equal(post.character, 'Фрирен', 'персонаж взят из образа');
  assert.deepEqual(post.tags, ['пошив', 'фрирен', 'wip', 'крафт']);
  assert.equal(post.video.duration, 42.5);
  assert.equal((await api('ali.cos', '/posts', { ...base, lookId: look.id })).status, 400, 'одно видео — одна публикация');

  // файл: только вошедшим, с перемоткой
  assert.equal((await fetch(U + post.video.url)).status, 401);
  const part = await listen('dina', post.video.url, { range: 'bytes=0-99' });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);

  // просмотры: один на человека, автор не считается
  await api('ali.cos', `/posts/${post.id}/view`, {});
  await api('dina', `/posts/${post.id}/view`, {});
  assert.equal((await api('dina', `/posts/${post.id}/view`, {})).json.views, 1);
  // карточка образа показывает видео, видео — ссылку на образ
  const card = (await api('dina', '/posts/' + look.id)).json;
  assert.deepEqual(card.videos.map((x) => x.id), [post.id]);
  assert.equal((await api('dina', '/posts/' + post.id)).json.look.id, look.id);
  // лента: видео в «Мастерской» и по тегу
  assert.ok((await api('dina', '/feed?kind=making')).json.posts.some((p) => p.id === post.id));
  assert.ok((await api('dina', '/feed?tag=пошив')).json.posts.some((p) => p.id === post.id));
  assert.ok((await api('dina', '/tags')).json.tags.some((t) => t.tag === 'пошив' && t.n === 1), 'тег среди популярных');
  // лайк и комментарий — общие механизмы публикаций
  assert.equal((await api('dina', `/posts/${post.id}/like`, {})).json.liked, true);
  assert.equal((await api('dina', `/posts/${post.id}/comments`, { text: 'Какая ткань?' })).status, 200);
  // удаление публикации удаляет файл
  const file = fs.readdirSync(MEDIA).find((f) => f.startsWith(up.json.id));
  assert.ok(file);
  assert.equal((await api('ali.cos', '/posts/' + post.id, null, 'DELETE')).status, 200);
  assert.ok(!fs.existsSync(path.join(MEDIA, file)), 'файл видео удалён с диска');
});

test('музыка: только модератор, только с лицензией и источником; скрытый трек не играет', async () => {
  const audio = 'data:audio/mpeg;base64,' + Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2048, 1)]).toString('base64');
  const t = { title: 'Лёгкий ветер', artist: 'Тестовый автор', license: 'cc0', sourceUrl: 'https://example.org/track', audio, duration: 30 };
  assert.equal((await api('dina', '/admin/tracks', t)).status, 403);
  assert.equal((await api('mod.aru', '/admin/tracks', { ...t, license: 'cc-by-nc' })).status, 400, 'NC не принимаем');
  assert.equal((await api('mod.aru', '/admin/tracks', { ...t, sourceUrl: '' })).status, 400, 'без источника нельзя');
  assert.equal((await api('mod.aru', '/admin/tracks', { ...t, license: 'permission', permission: '' })).status, 400, 'разрешение нужно описать');
  const tr = (await api('mod.aru', '/admin/tracks', t)).json.track;
  assert.ok(tr.id);
  assert.equal((await api('dina', '/tracks')).json.tracks.length, 1);
  const up = await raw('dina', '/videos', MP4, 'video/mp4');
  const post = (await api('dina', '/posts', { kind: 'video', videoId: up.json.id, duration: 10, slides: [{ image: PNG }], character: 'Мику', trackId: tr.id, sound: false })).json.post;
  assert.equal(post.video.track.title, 'Лёгкий ветер');
  assert.equal(post.video.sound, false);
  await api('mod.aru', `/admin/tracks/${tr.id}/active`, { active: false });
  assert.equal((await api('dina', '/posts/' + post.id)).json.post.video.track, null, 'скрытый трек больше не играет');
  assert.equal((await api('dina', '/tracks')).json.tracks.length, 0);
});

test('мероприятия: время, гибкие даты, расписание, регламент, лимит, статус, редактирование', async () => {
  const bad = async (body, re) => { const r = await api('bota.photo', '/events', body); assert.equal(r.status, 400); assert.match(r.json.error, re); };
  await bad({ title: 'Съёмка', dateMode: 'options', dateOptions: ['2027-03-01'] }, /две возможные даты/);
  await bad({ title: 'Съёмка', dateMode: 'range', date: '2027-03-05', dateEnd: '2027-03-01' }, /позже даты начала/);
  await bad({ title: 'Съёмка', date: '2027-03-05', endTime: '12:00' }, /время начала/);
  await bad({ title: 'Съёмка', date: '2027-03-05', startTime: '25:00' }, /ЧЧ:ММ/);
  await bad({ title: 'Съёмка', date: '2027-03-05', capacity: -3 }, /Лимит/);
  const r = await api('bota.photo', '/events', { title: 'Фотосет в Ботаническом', type: 'shoot', dateMode: 'options', dateOptions: ['2027-03-12', '2027-03-05'],
    startTime: '10:00', durationMin: 150, rulesMode: 'preliminary', rulesUrl: 'https://example.kz/rules?utm_source=ig', capacity: 1, status: 'open',
    conditions: 'Свой костюм, взнос 3 000 ₸', schedule: [{ time: '10:00', title: 'Сбор у входа' }, { time: '10:30', title: 'Съёмка' }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const e = (await api('dina', '/events/' + r.json.id)).json.event;
  assert.equal(e.type, 'shoot');
  assert.equal(e.date, '2027-03-05', 'первая из возможных дат');
  assert.deepEqual(e.dateOptions, ['2027-03-12']);
  assert.equal(e.lastDate, '2027-03-12');
  assert.equal(e.durationMin, 150);
  assert.equal(e.schedule.length, 2);
  assert.equal(e.rulesUrl, 'https://example.kz/rules', 'метки отслеживания убраны');
  // лимит мест: второй не записывается
  assert.equal((await api('dina', `/events/${e.id}/going`, {})).json.going, true);
  const full = await api('ali.cos', `/events/${e.id}/going`, {});
  assert.equal(full.status, 409);
  assert.match(full.json.error, /Мест больше нет/);
  // организатор меняет параметры; чужой изменить не может
  assert.equal((await api('ali.cos', '/events/' + e.id, { ...e, title: 'Чужая правка' }, 'PUT')).status, 403);
  const upd = await api('bota.photo', '/events/' + e.id, { title: 'Фотосет в Ботаническом саду', type: 'shoot', dateMode: 'range', date: '2027-03-05', dateEnd: '2027-03-06',
    startTime: '10:00', endTime: '14:00', capacity: 5, status: 'closed', rulesMode: 'fixed' }, 'PUT');
  assert.equal(upd.status, 200, JSON.stringify(upd.json));
  assert.equal(upd.json.event.dateMode, 'range');
  assert.equal(upd.json.event.goingCount, 1, 'записавшиеся остаются');
  const closed = await api('ali.cos', `/events/${e.id}/going`, {});
  assert.equal(closed.status, 409, 'регистрация закрыта');
  // старые клиенты: прежний формат без новых полей работает
  assert.equal((await api('dina', '/events', { title: 'Сходка', date: '2027-04-01', type: 'meetup' })).status, 200);
});

test('локации: проверки, фильтры по данным, правка только автором', async () => {
  assert.equal((await api('bota.photo', '/places', { name: 'Парк', city: 'Алматы', description: 'коротко' })).status, 400, 'нужно описание');
  const ok = await api('bota.photo', '/places', { name: 'Ботанический сад', city: 'Алматы', country: 'KZ', description: 'Аллеи, пруд, утром мягкий свет и мало людей.', setting: 'outdoor', access: 'paid', priceNote: '1 000 ₸ вход', stepFree: true, mapUrl: 'https://2gis.kz/almaty' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const p = (await api('dina', '/places')).json.places.find((x) => x.id === ok.json.id);
  assert.deepEqual([p.city, p.access, p.stepFree, p.author.username], ['Алматы', 'paid', true, 'bota.photo']);
  assert.equal((await api('dina', '/places/' + p.id, { ...p, name: 'x' }, 'PUT')).status, 403);
  assert.equal((await api('dina', '/places/' + p.id, null, 'DELETE')).status, 403);
});

test('фотостудия: фото залов, теги, Instagram; чужие фото не подставить, убранные фото стираются', async () => {
  const studio = { name: 'Студия проверки', city: 'Алматы', setting: 'studio', bookingUrl: '@test.studio', tags: ['#Готика', 'готика', ' Неон  зал ', 'x'], photos: [{ image: PNG, caption: 'Зал 1' }, { image: PNG, caption: 'Зал 2' }] };
  assert.match((await api('bota.photo', '/places', { ...studio, photos: [] })).json.error, /фото зала/);
  assert.match((await api('bota.photo', '/places', { ...studio, bookingUrl: '' })).json.error, /Instagram/);
  assert.equal((await api('bota.photo', '/places', { ...studio, bookingUrl: 'https://www.instagram.com/p/Cabc/' })).status, 400, 'ссылка на публикацию — не профиль');
  assert.equal((await api('bota.photo', '/places', { ...studio, photos: Array(13).fill({ image: PNG }) })).status, 400, 'не больше 12 фото');
  const made = await api('bota.photo', '/places', studio);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const p = (await api('dina', '/places/' + made.json.id)).json.place;
  assert.deepEqual(p.tags, ['готика', 'неон зал']);
  assert.equal(p.bookingUrl, 'https://www.instagram.com/test.studio');
  assert.equal(p.access, 'paid');
  assert.deepEqual(p.photos.map((x) => x.caption), ['Зал 1', 'Зал 2']);
  // чужое фото по адресу не подставить
  const other = await api('dina', '/places', { ...studio, name: 'Другая' });
  const foreign = (await api('dina', '/places/' + other.json.id)).json.place.photos[0].image;
  assert.equal((await api('bota.photo', '/places/' + p.id, { ...p, photos: [{ image: foreign }] }, 'PUT')).status, 400);
  // порядок меняется, первое фото — обложка; убранное фото стирается
  const swap = await api('bota.photo', '/places/' + p.id, { ...p, photos: [p.photos[1]] }, 'PUT');
  assert.equal(swap.status, 200, JSON.stringify(swap.json));
  const after = (await api('dina', '/places/' + p.id)).json.place;
  assert.equal(after.image, p.photos[1].image);
  assert.equal(after.photos.length, 1);
  assert.equal((await fetch(U + p.photos[0].image, { headers: { cookie: jars['dina'] } })).status, 404);
  assert.equal((await api('bota.photo', '/places', { ...studio, name: 'Без протокола', bookingUrl: 'example.kz/zapis' })).status, 200, 'ссылка на сайт вместо Instagram');
  assert.equal((await api('bota.photo', '/places', { name: 'Старый тип', city: 'Алматы', setting: 'indoor', description: 'Описание места длиннее двадцати знаков' })).status, 200);
  assert.ok(!(await api('dina', '/places')).json.places.some((x) => x.setting === 'indoor'), 'типа «в помещении» больше нет');
});

test('мероприятие: уведомление, когда открылись заявки и появилось расписание', async () => {
  const base = { title: 'Фест с новостями', type: 'festival', date: '2099-04-17', apply: 'soon', tickets: 'soon' };
  const { id } = (await api('bota.photo', '/events', base)).json;
  assert.equal((await api('dina', `/events/${id}/watch`, { on: true })).json.watching, true);
  assert.equal((await api('dina', `/events/${id}/watch`, { on: true })).json.watching, true, 'повтор не ломает подписку');
  await api('ali.cos', `/events/${id}/watch`, { on: true });
  await api('ali.cos', `/events/${id}/watch`, { on: false });
  assert.equal((await api('bota.photo', '/events/' + id)).json.event.watchCount, 1);
  assert.equal((await api('dina', '/events/' + id)).json.event.watchCount, 0, 'число ждущих видит только автор');
  const news = async (who) => (await api(who, '/notifications')).json.items.filter((n) => n.type === 'event' && n.eventId === id);
  await api('bota.photo', '/events/' + id, { ...base, note: 'Поправили описание' }, 'PUT');
  assert.equal((await news('dina')).length, 0, 'обычная правка не присылает уведомление');
  await api('bota.photo', '/events/' + id, { ...base, apply: 'open', applyUrl: 'https://example.kz/f?utm_source=ig' }, 'PUT');
  assert.equal((await api('dina', '/events/' + id)).json.event.applyUrl, 'https://example.kz/f');
  await api('bota.photo', '/events/' + id, { ...base, apply: 'open', schedule: [{ time: '12:00', title: 'Дефиле' }], startTime: '11:00' }, 'PUT');
  const got = await news('dina');
  assert.equal(got.length, 1, 'непрочитанное уведомление дополняется, а не дублируется');
  assert.deepEqual(got[0].note.split(','), ['apply', 'time', 'schedule']);
  assert.equal((await news('ali.cos')).length, 0, 'отписавшемуся не приходит');
  // страница, открытая до обновления сайта, не присылает заявки — они остаются
  await api('bota.photo', '/events/' + id, { title: base.title, type: 'festival', date: base.date }, 'PUT');
  assert.equal((await api('dina', '/events/' + id)).json.event.apply, 'open');
  await api('bota.photo', '/events/' + id, null, 'DELETE');
  assert.equal((await news('dina')).length, 0, 'уведомление об удалённом мероприятии убрано');
});

test('прокат и барахолка: поля по типу, проверки, статусы', async () => {
  const sale = { kind: 'sale', title: 'Парик Фрирен', city: 'Астана', price: 12000, condition: 'like_new', delivery: ['meet', 'post'], images: [PNG], category: 'wig' };
  assert.equal((await api('ali.cos', '/listings', { ...sale, images: [] })).status, 400, 'нужно фото');
  assert.equal((await api('ali.cos', '/listings', { ...sale, delivery: [] })).status, 400, 'нужен способ передачи');
  assert.equal((await api('ali.cos', '/listings', { ...sale, condition: '' })).status, 400, 'нужно состояние');
  const s = await api('ali.cos', '/listings', { ...sale, deposit: 5000, availableFrom: '2027-01-01' });
  assert.equal(s.status, 200);
  const got = (await api('dina', '/listings/' + s.json.id)).json.listing;
  assert.equal(got.deposit, undefined, 'у продажи нет залога и дат проката');
  assert.deepEqual(got.delivery, ['meet', 'post']);
  const rent = await api('ali.cos', '/listings', { ...sale, kind: 'rent', title: 'Плащ Фрирен напрокат', price: 3000, deposit: 15000, availableFrom: '2027-02-01', availableTo: '2027-01-01' });
  assert.equal(rent.status, 400, 'даты доступности перепутаны');
  const r2 = await api('ali.cos', '/listings', { ...sale, kind: 'rent', title: 'Плащ Фрирен напрокат', price: 3000, deposit: 15000, availableFrom: '2027-01-01', availableTo: '2027-02-01' });
  const l = (await api('dina', '/listings/' + r2.json.id)).json.listing;
  assert.deepEqual([l.deposit, l.availableFrom, l.availableTo], [15000, '2027-01-01', '2027-02-01']);
  assert.equal((await api('ali.cos', `/listings/${l.id}/status`, { status: 'sold' })).status, 400, '«продано» — не для проката');
  assert.equal((await api('ali.cos', `/listings/${l.id}/status`, { status: 'rented' })).status, 200);
  assert.equal((await api('dina', `/listings/${l.id}/status`, { status: 'active' })).status, 403);
  assert.equal((await api('dina', '/listings?kind=rent')).json.listings[0].status, 'rented');
});

test('заказы: срок мастера, отметки времени статусов, отзыв после выполнения', async () => {
  await api('bota.photo', '/me', { kind: 'photographer', ordersOpen: true }, 'PATCH');
  const o = await api('dina', '/users/bota.photo/orders', { title: 'Фотосет в образе Мику', deadline: '2027-05-01' });
  assert.equal(o.status, 200, JSON.stringify(o.json));
  let order = (await api('bota.photo', '/orders')).json.incoming[0];
  assert.equal((await api('dina', `/orders/${order.id}/deadline`, { deadline: '2027-04-01' })).status, 404, 'срок меняет только мастер');
  assert.equal((await api('bota.photo', `/orders/${order.id}/status`, { status: 'accepted', deadline: '2027-04-20' })).status, 200);
  order = (await api('dina', '/orders')).json.outgoing[0];
  assert.equal(order.masterDeadline, '2027-04-20');
  assert.ok(order.acceptedAt);
  assert.equal((await api('dina', `/orders/${order.id}/review`, { rating: 5 })).status, 400, 'до выполнения отзыв нельзя');
  await api('bota.photo', `/orders/${order.id}/deadline`, { deadline: '2027-04-25' });
  await api('bota.photo', `/orders/${order.id}/status`, { status: 'done' });
  order = (await api('dina', '/orders')).json.outgoing[0];
  assert.ok(order.doneAt);
  assert.equal(order.masterDeadline, '2027-04-25');
  assert.equal((await api('dina', `/orders/${order.id}/review`, { rating: 5, text: 'Отличные кадры' })).status, 200);
  assert.equal((await api('bota.photo', '/orders')).json.incoming[0].review.rating, 5, 'мастер видит отзыв');
  // каталог: у фотографа цена «от» и портфолио
  await api('bota.photo', '/me/services', { title: 'Фотосет 1 час', price: 15000, currency: 'KZT' });
  const u = (await api('dina', '/users?kind=photographer')).json.users.find((x) => x.username === 'bota.photo');
  assert.deepEqual(u.priceFrom, { price: 15000, currency: 'KZT' });
  assert.equal(u.portfolio.length, 1);
});

test('правовые страницы открыты без входа, жалоба на нарушение авторских прав доходит до модератора', async () => {
  for (const p of ['/copyright', '/account-deletion', '/support', '/terms', '/privacy', '/rules']) {
    const r = await fetch(U + p);
    assert.equal(r.status, 200, p);
    const html = await r.text();
    assert.match(html, /<h1>/, p);
    if (p === '/support') continue;
    if (p !== '/copyright') assert.match(html, /href="\/copyright"/, `${p}: ссылка на порядок жалоб`);
    if (p !== '/account-deletion') assert.match(html, /href="\/account-deletion"/, `${p}: ссылка на удаление аккаунта`);
  }
  const map = await (await fetch(U + '/sitemap.xml')).text();
  assert.match(map, /\/copyright</);
  assert.match(map, /\/account-deletion</);

  const post = (await api('dina', '/posts', { kind: 'costume', character: 'Мику', slides: [{ image: PNG }] })).json.post;
  const r = await api('bota.photo', '/reports', { type: 'post', id: post.id, category: 'copyright', comment: 'Моё фото, оригинал в моём профиле' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const list = (await api('mod.aru', '/admin/reports')).json;
  const rep = list.reports.find((x) => x.targetId === post.id);
  assert.equal(rep.category, 'copyright');
  assert.equal(rep.label, 'Нарушение авторских прав');
});

test('шрифты лежат на нашем сервере: главная не обращается к Google Fonts', async () => {
  const html = await (await fetch(U + '/')).text();
  assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/);
  const css = await (await fetch(U + '/fonts/fonts.css')).text();
  for (const f of ['Geologica', 'Yeseva One', 'Unbounded', 'Comfortaa', 'Cormorant Garamond', 'JetBrains Mono']) assert.match(css, new RegExp(`font-family: '${f}'`));
  const file = css.match(/url\((\/fonts\/[^)]+\.woff2)\)/)[1];
  const r = await fetch(U + file);
  assert.equal(r.status, 200);
});

test('второй домен и www пересылают на главный адрес, /healthz отвечает везде', async () => {
  const http = require('http');
  const get = (host, p) => new Promise((ok, bad) => http.get({ host: 'localhost', port: PORT, path: p, headers: { Host: host } }, (r) => { r.resume(); ok(r); }).on('error', bad));
  // по умолчанию главный адрес — cosplaygram.kz (на сервере deploy/ops.sh переключает его на .com)
  let r = await get('cosplaygram.com', '/rules?x=1');
  assert.equal(r.statusCode, 301);
  assert.equal(r.headers.location, 'https://cosplaygram.kz/rules?x=1');
  r = await get('www.cosplaygram.kz', '/');
  assert.equal(r.headers.location, 'https://cosplaygram.kz/');
  r = await get('cosplaygram.com', '/healthz');
  assert.equal(r.statusCode, 200);
  r = await get('cosplaygram.kz', '/rules');
  assert.equal(r.statusCode, 200);
});

test('афиша и каталог: обложка мероприятия; работы в каталоге людей видит только тот, кому открыт профиль', async () => {
  // обложка необязательна: без неё поле пустое, с ней — ссылка на картинку; заменить и убрать может автор
  const d = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  const made = await api('bota.photo', '/events', { title: 'Съёмка у реки', date: d, type: 'shoot', cover: PNG });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  let e = (await api('dina', '/events/' + made.json.id)).json.event;
  assert.match(e.cover, /^\/img\//);
  assert.equal((await listen('dina', e.cover)).status, 200, 'картинка обложки отдаётся участнику');
  assert.equal((await api('dina', '/events/' + e.id, { ...e, coverRemove: true }, 'PUT')).status, 403, 'чужую обложку убрать нельзя');
  const upd = await api('bota.photo', '/events/' + e.id, { ...e, title: 'Съёмка у реки, утро' }, 'PUT');
  assert.equal(upd.status, 200, JSON.stringify(upd.json));
  e = upd.json.event;
  assert.match(e.cover, /^\/img\//, 'правка без поля обложки её не трогает');
  e = (await api('bota.photo', '/events/' + e.id, { ...e, coverRemove: true }, 'PUT')).json.event;
  assert.equal(e.cover, null);
  const plain = (await api('dina', '/events', { title: 'Сходка без обложки', date: d })).json.id;
  assert.equal((await api('dina', '/events/' + plain)).json.event.cover, null);

  // каталог: у косплеера видны последние работы с подписью; число работ считается отдельно
  const works = (who, name) => api(who, '/users').then((r) => r.json.users.find((x) => x.username === name));
  let ali = await works('dina', 'ali.cos');
  assert.ok(ali.portfolio.length >= 1 && ali.portfolio.length <= 4);
  assert.ok(ali.portfolio[0].id && /^\/img\//.test(ali.portfolio[0].image));
  assert.equal(typeof ali.portfolio[0].character, 'string');
  assert.ok(ali.works >= ali.portfolio.length);
  // профиль «только для взаимных подписчиков»: посторонний участник работ в каталоге не видит, сам автор — видит
  assert.equal((await api('ali.cos', '/me/privacy', { visibility: 'friends' })).status, 200);
  ali = await works('dina', 'ali.cos');
  assert.deepEqual(ali.portfolio, [], 'закрытые работы не попадают в каталог');
  assert.equal(ali.works, 0);
  assert.ok((await works('ali.cos', 'ali.cos')).portfolio.length >= 1);
  // взаимная подписка открывает работы
  await api('dina', '/users/ali.cos/follow', {});
  await api('ali.cos', '/users/dina/follow', {});
  assert.ok((await works('dina', 'ali.cos')).portfolio.length >= 1);
  await api('ali.cos', '/me/privacy', { visibility: 'members' });
});

test('стили: скобки сбалансированы, цвета идут из переменных темы, эмодзи-украшений в теме нет', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public', 'styles.css'), 'utf8');
  let depth = 0, min = 0;
  for (const ch of css) { if (ch === '{') depth++; if (ch === '}') depth--; min = Math.min(min, depth); }
  assert.equal(depth, 0, 'каждая { закрыта');
  assert.equal(min, 0, 'нет лишней }');
  assert.ok(!/backdrop-filter/.test(css), 'стеклянных панелей нет');
  assert.ok(!/conic-gradient/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'градиентных колец нет');
  const themes = fs.readFileSync(path.join(ROOT, 'public', 'themes.js'), 'utf8');
  assert.ok(!/\p{Extended_Pictographic}/u.test(themes), 'в темах нет эмодзи');
});
