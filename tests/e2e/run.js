// Браузерная проверка интерфейса на локальном сервере с временной базой и вымышленными данными.
// Ничего не отправляет на рабочий сайт, не открывает внешние ссылки, не создаёт реальных аккаунтов.
// Нужен Playwright: npm i -D playwright && npx playwright install chromium
// Запуск: npm run test:e2e
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.log('Playwright не установлен — браузерная проверка пропущена (см. комментарий вверху файла).');
  process.exit(0);
}

const ROOT = path.join(__dirname, '..', '..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const U = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-e2e-'));
let passed = 0;
const failed = [];
const check = (ok, msg) => { if (ok) passed++; else failed.push(msg); };

async function startServer() {
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT, DATA_DIR: DATA, NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('сервер не запустился за 30 с')), 30000);
    srv.stdout.on('data', (d) => { if (/запущен/.test(String(d))) { clearTimeout(t); ok(); } });
    srv.on('exit', (c) => fail(new Error('сервер завершился с кодом ' + c)));
  });
  return srv;
}

// Вымышленные участники и данные
async function seed(api) {
  const people = [
    ['site.admin', 'Команда Cosplaygram', 'cosplayer'], ['aru.wigs', 'Ару Сейткали', 'master'],
    ['dana.cos', 'Дана Ержанова', 'cosplayer'], ['timur.foto', 'Тимур Ахметов', 'photographer'], ['ast.fest', 'AnimeFest Astana', 'organizer'],
  ];
  for (const [u, name, kind] of people) {
    // новые профили по умолчанию видны только участникам; мастера и организатор открывают профиль для всех
    await api(u, '/register', { username: u, password: 'kitsune-mask-7', email: u.replace('.', '') + '@example.com', name, kind, country: 'KZ', city: 'Алматы', ageOk: true, termsOk: true, ...(kind === 'cosplayer' ? {} : { visibility: 'all', cityVisible: true }) });
  }
  // личные сообщения — между взаимными подписчиками
  await api('timur.foto', '/users/dana.cos/follow', {});
  await api('dana.cos', '/users/timur.foto/follow', {});
  await api('aru.wigs', '/me/services', { title: 'Парик с укладкой', price: 18000, currency: 'KZT', days: 7 });
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await api('ast.fest', '/events', { title: 'Сходка в парке', date: d(3), city: 'Алматы', country: 'KZ', type: 'meetup', link: 'https://fest.example.kz/meet?utm_source=ig&fbclid=abc&id=3' });
  await api('ast.fest', '/events', { title: 'Косплей-шоу «Зима»', date: d(-20), city: 'Алматы', country: 'KZ', type: 'contest' });
  await api('dana.cos', '/chat/general', { text: 'Кто едет на фест?' });
  await api('timur.foto', '/dm/dana.cos', { text: 'Привет! Свободна в субботу?' });
}

(async () => {
  const srv = await startServer();
  const jars = {};
  const api = async (who, p, body, method) => {
    const r = await fetch(U + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', cookie: jars[who] || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jars[who] = sc.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const browser = await chromium.launch();
  try {
    await seed(api);

    // ---- сервер: регистрация без подтверждения возраста и правил не проходит
    const noAge = await api('x', '/register', { username: 'no.age', password: 'kitsune-mask-7', email: 'noage@example.com', termsOk: true });
    check(noAge.status === 400 && /14/.test(noAge.json.error), 'регистрация без подтверждения возраста отклоняется');
    const noTerms = await api('x', '/register', { username: 'no.terms', password: 'kitsune-mask-7', email: 'noterms@example.com', ageOk: true });
    check(noTerms.status === 400, 'регистрация без принятия правил отклоняется');
    check((await api('x', '/events')).status === 401, 'гость не получает мероприятия через API');
    const ev = (await api('dana.cos', '/events')).json.events.find((e) => e.title === 'Сходка в парке');
    check(ev.link === 'https://fest.example.kz/meet?id=3', 'метки отслеживания удалены из ссылки мероприятия');

    const ctxFor = async (vp, extra = {}) => {
      const c = await browser.newContext({ viewport: vp, locale: 'ru-RU', ...extra });
      await c.route(/fonts\.googleapis|fonts\.gstatic|translate\.google|accounts\.google|telegram\.org/, (r) => r.abort());
      return c;
    };

    // ---- гость: приветственный экран с карточкой входа; любая внутренняя ссылка ведёт туда же и возвращает обратно
    let c = await ctxFor({ width: 1280, height: 900 });
    let p = await c.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(U + '/');
    await p.waitForSelector('.wl #authForm');
    check(await p.locator('.wl-panel h1').innerText() === 'Cosplaygram' && (await p.locator('#wlSwap').innerText()) === 'Зарегистрироваться' && await p.locator('.wl [role=tab]').count() === 0, 'вход: логотип и название, регистрация — ссылкой внизу, вкладок нет');
    check(await p.locator('.header').isHidden() && await p.locator('#topNav a').count() === 0, 'гостю не видны шапка и разделы сайта');
    check(await p.locator('.wl-links a[href="/rules"]').count() === 1 && await p.locator('.wl-links a[href="/privacy"]').count() === 1, 'ссылки на правила и политику');
    check(await p.locator('.wl img').count() === 0 && await p.locator('.wl .logo-mark').count() === 0, 'на экране входа нет фотографий людей и маски');
    await p.waitForSelector('.wl-splash.ready');
    check(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(23, 25, 27)', 'экран входа тёмный');
    check(await p.locator('#socBox').count() === 0, 'кнопки Google и Telegram не показываются, если вход через них не настроен');
    for (const h of ['#/forum', '#/people?kind=master', '#/events', '#/plans', '#/u/dana.cos', '#/messages', '#/chat']) {
      await p.goto(U + '/' + h);
      await p.waitForSelector('#authForm');
      check(p.url().includes('#/login?next=' + encodeURIComponent(h)) && (await p.locator('.wl-panel .notice').innerText()).includes('после входа'), `гость ${h} → приветствие с объяснением`);
    }
    for (const ap of ['/users', '/forum', '/events', '/characters', '/themes', '/feed?char=miku', '/users/dana.cos']) check((await api('guest', ap)).status === 401, `API ${ap} закрыт для гостя`);
    check(!/Дана/.test(await (await fetch(U + '/u/dana.cos')).text()) && !/\/u\//.test(await (await fetch(U + '/sitemap.xml')).text()), 'в превью ссылок и в sitemap нет данных участников');
    for (const url of ['/terms', '/privacy', '/rules']) check((await fetch(U + url)).status === 200, `документ ${url} открыт без входа`);
    const docs = await Promise.all(['/terms', '/privacy', '/rules'].map(async (u) => (await (await fetch(U + u)).text()).match(/Редакция от [^.<]+/)?.[0]));
    // у каждого документа своя дата редакции, но формат один: «Редакция от 6 декабря 2026 года»
    check(docs.every((d) => /^Редакция от \d{1,2} [а-я]+ \d{4} года$/.test(d || '')), 'даты редакций документов в одном формате: ' + docs.join(' / '));
    const privacy = await (await fetch(U + '/privacy')).text();
    check(/Google Fonts/.test(privacy) && /Google Переводчик/.test(privacy) && /Удалить профиль/.test(privacy), 'политика называет сторонние сервисы и способ удалить профиль');

    // ---- вход и регистрация: переход между ними, ошибки, возврат на исходную страницу
    await p.goto(U + '/');
    await p.waitForSelector('#authForm');
    await p.click('#wlSwap');
    await p.waitForSelector('#au-mail');
    check(p.url().endsWith('#/register'), 'ссылка «Зарегистрироваться» открывает регистрацию');
    check((await p.locator('.wl-age').innerText()).includes('14 лет'), 'правило 14+ на экране регистрации');
    check(await p.evaluate(() => document.querySelector('.wl-age').compareDocumentPosition(document.querySelector('#au-mail')) & Node.DOCUMENT_POSITION_FOLLOWING), 'правило 14+ стоит до полей формы');
    check((await p.locator('#auStyle').innerText()).includes('классическое'), 'без выбранного персонажа — нейтральное оформление, без чужого стиля');
    await p.click('#authForm [type=submit]');
    check(!(await p.locator('#authErr').isHidden()), 'пустая форма регистрации показывает ошибки');
    check(await p.getAttribute('#au-mail', 'aria-invalid') === 'true', 'неверное поле помечено для скринридера');
    check(await p.locator('#au-age').count() === 1 && await p.locator('#au-terms').count() === 1, 'есть подтверждение возраста и принятие правил');
    await p.click('[data-eye=au-pass]');
    check(await p.getAttribute('#au-pass', 'type') === 'text' && await p.getAttribute('[data-eye=au-pass]', 'aria-pressed') === 'true', 'кнопка показа пароля работает');
    await p.goBack();
    await p.waitForSelector('#au-mail', { state: 'detached' });
    check(!/register/.test(p.url()), 'кнопка «Назад» возвращает ко входу');
    await p.evaluate(() => { localStorage.setItem('cg-char', 'deadpool'); });
    await p.click('#wlSwap');
    await p.waitForSelector('#auStyleReset');
    check((await p.locator('#auStyle').innerText()).includes('вы выбрали этот стиль раньше'), 'ранее выбранный стиль назван прямо');
    await p.click('#auStyleReset');
    check((await p.locator('#auStyle').innerText()).includes('классическое') && await p.evaluate(() => localStorage.getItem('cg-char')) === 'classic', '«Сбросить» возвращает классику');
    await p.goto(U + '/#/forum');
    await p.waitForSelector('#authForm');
    await p.click('.wl-forgot a');
    await p.waitForSelector('.wl-title');
    check((await p.locator('#acBox').innerText()).includes('одноразовая ссылка'), '«Забыли пароль» объясняет, как вернуть доступ');
    await p.click('.wl-back');
    await p.waitForSelector('#authForm');
    check(p.url().includes('next='), 'после «Ко входу» помним, куда шёл человек');
    await p.fill('#au-user', 'dana.cos');
    await p.fill('#au-pass', 'wrong-pass');
    await p.click('#authForm [type=submit]');
    await p.waitForSelector('#authErr:not([hidden])');
    check((await p.locator('#authErr').innerText()).includes('Неверный'), 'неверный пароль — понятная ошибка');
    await p.fill('#au-pass', 'kitsune-mask-7');
    await p.click('#authForm [type=submit]');
    await p.waitForFunction(() => location.hash === '#/forum');
    check(true, 'после входа человек возвращается на страницу, которую открывал');
    check((await p.locator('#toast, .toast').allInnerTexts()).join(' ').includes('Вы вошли'), 'сообщение об успешном входе');

    // ---- (вошли) каталог персонажей: поиск, разделы, карточка, Wikimedia
    await p.waitForSelector('.forum-empty, .list');
    await p.evaluate(() => openPicker());
    await p.waitForSelector('.picker .char');
    const pk = '.picker';
    for (const q of ['Miku', 'Hatsune Miku', 'Хацунэ Мику', '  hatsune MIKU ']) {
      await p.fill(`${pk} [data-csearch]`, q);
      check((await p.locator(`${pk} .char .nm`).first().innerText()).includes('Мику'), `поиск «${q.trim()}» находит Хацунэ Мику`);
    }
    await p.fill(`${pk} [data-csearch]`, 'Nonexistentxyz');
    check(await p.locator(`${pk} .char-empty`).isVisible(), 'пустой результат поиска объясняет, что делать');
    await p.click(`${pk} [data-cclear2]`);
    check((await p.inputValue(`${pk} [data-csearch]`)) === '', 'кнопка «Очистить поиск» очищает запрос');
    await p.click(`${pk} [data-ctab=film]`);
    await p.fill(`${pk} [data-csearch]`, 'Miku');
    check((await p.locator(`${pk} [data-cstatus]`).innerText()).includes('Фильмы'), 'поиск внутри раздела сообщает, где искали');
    await p.click(`${pk} [data-call2]`);
    check(await p.locator(`${pk} .char[data-char]`).count() === 1, '«Искать по всему каталогу» находит персонажа из другого раздела');
    const metas = await p.$$eval(`${pk} [data-ctab]`, (b) => b.length);
    check(metas >= 7, 'разделы каталога на месте');
    await p.locator(`${pk} .char`).first().click();
    check(await p.locator('[data-choose]').isVisible(), 'карточка персонажа открывает детали с кнопкой выбора стиля');
    await p.waitForSelector('#cdG .cd-empty, #cdG .cd-tile');
    check((await p.locator('#cdUh').innerText()) === 'Работы участников' && (await p.locator('#cdG .cd-empty').innerText()).includes('Пока нет работ участников'), 'раздел «Работы участников» честно пуст');
    check(await p.locator('#cdC .cd-tile[href^="https://commons.wikimedia.org/wiki/File:"]').count() === 1, 'фото с Wikimedia Commons отдельно, ссылка ведёт на страницу файла');
    check(await p.locator('#cdG [href*="wikimedia"]').count() === 0, 'фото с Commons не смешаны с работами участников');
    await p.keyboard.press('Escape');

    // ---- подписки: нет покупки; число персонажей совпадает с каталогом
    await p.goto(U + '/#/plans');
    await p.waitForSelector('.plan');
    check(await p.locator('[data-plan]').count() === 0, 'на странице подписок нет кнопок покупки');
    check(await p.locator('.plan-state.soon').count() === 2, 'Про и Макс помечены как «Скоро»');
    check((await p.locator('.plan h2').allInnerTexts()).join('|') === 'Бесплатный|Про|Макс', 'тарифы называются «Бесплатный», «Про», «Макс»');
    const nChars = Number((await p.locator('.plan.free').innerText()).match(/(\d+) персонаж/)[1]);
    check(nChars === await p.evaluate(() => CG.THEMES.filter((t) => t.cat && !t.custom).length), 'число персонажей в подписках совпадает с каталогом');

    // ---- люди и мастера: список, фильтр, пустой результат
    for (const h of ['#/people', '#/people?kind=master']) {
      await p.goto(U + '/' + h);
      await p.waitForSelector('#pl .item, #pl .empty');
      check(await p.locator('#pl .item').count() > 0, `${h}: список загружается`);
    }
    check((await p.locator('#pl').innerText()).includes('Ару'), 'в каталоге мастеров есть мастер');
    await p.fill('#pq', 'Nonexistentxyz');
    check((await p.locator('#pl .empty').innerText()).includes('никого не нашли'), 'пустой поиск по людям объясняет, что делать');

    // ---- форум: пустой раздел и примеры
    await p.goto(U + '/#/forum');
    await p.waitForSelector('.forum-empty');
    check((await p.locator('.forum-empty h2').innerText()).includes('только открылся'), 'пустой форум объясняет, что раздел новый');
    await p.locator('.forum-empty [data-ex]').first().click();
    check(await p.locator('#nt-t').inputValue() !== '' && await p.locator('.list a.item').count() === 0, 'пример открывает форму с заголовком, тема не создаётся сама');
    await p.keyboard.press('Escape');

    // ---- мероприятия: фильтры и пустой список
    await p.goto(U + '/#/events?major=1');
    await p.waitForSelector('.ev-empty');
    check((await p.locator('.ev-empty').innerText()).includes('крупные'), 'пустой список объясняет выбранные фильтры');
    await p.goto(U + '/#/events?past=1');
    await p.waitForSelector('.ev');
    check((await p.locator('.ev .ev-status').first().innerText()) === 'Прошло', 'прошедшее мероприятие помечено «Прошло»');
    check(/\d{4}/.test(await p.locator('.ev .ev-when').first().innerText()), 'в дате мероприятия есть год');
    await p.goto(U + '/#/events');
    await p.waitForSelector('.ev');
    check(!/utm_|fbclid/.test(await p.locator('.ev').first().innerText()), 'в карточке нет длинной ссылки с метками отслеживания');

    // ---- выход
    await p.evaluate(() => logout());
    await p.waitForSelector('.wl #authForm');
    check((await p.locator('#toast, .toast').allInnerTexts()).join(' ').includes('Вы вышли'), 'сообщение о выходе, снова приветственный экран');

    // ---- клавиатура: видимый фокус
    await p.locator('.wl-links a').first().focus();
    await p.keyboard.press('Tab');
    const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
    check(ring, 'у элемента в фокусе видна рамка');
    check(errs.length === 0, 'ошибки JS: ' + errs.join(' | '));
    await c.close();

    // ---- английский интерфейс: официальные названия, личные сообщения не переводятся
    c = await ctxFor({ width: 1280, height: 900 });
    await c.addCookies([{ name: 'googtrans', value: '/ru/en', url: U }]);
    p = await c.newPage();
    await p.goto(U + '/');
    await p.waitForSelector('.wl');
    check(await p.locator('#mtBar').isVisible(), 'видно предупреждение о машинном переводе с кнопкой «Оригинал»');
    check(await p.locator('.wl-panel h1').getAttribute('translate') === 'no', 'название Cosplaygram не отдаётся машинному переводчику');
    await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'dana.cos', password: 'kitsune-mask-7' }) }));
    await p.reload();
    await p.waitForSelector('#topNav a');
    await p.evaluate(() => openPicker());
    await p.fill('.picker [data-csearch]', 'Miku');
    check((await p.locator('.picker .char .nm').first().innerText()) === 'Hatsune Miku' && await p.locator('.picker .char .nm').first().getAttribute('translate') === 'no', 'на английском — официальное имя персонажа, без машинного перевода');
    await p.keyboard.press('Escape');
    await p.goto(U + '/#/messages/timur.foto');
    await p.waitForSelector('.bubble');
    check(await p.locator('.bubble').first().getAttribute('translate') === 'no', 'личные сообщения не отправляются в переводчик');
    await c.close();

    // ---- админ-панель: разделы открываются на телефоне и компьютере, карточка участника, тариф со сроком
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      c = await ctxFor({ width: w, height: h });
      p = await c.newPage();
      const aerr = [];
      p.on('pageerror', (e) => aerr.push(e.message));
      await p.goto(U + '/');
      await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'site.admin', password: 'kitsune-mask-7' }) }));
      await p.goto(U + '/#/admin');
      await p.reload();
      await p.waitForSelector('.adm-tiles');
      const links = await p.locator('.adm-nav a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
      for (const l of links) {
        await p.goto(U + '/' + l);
        await p.waitForFunction(() => !document.querySelector('#admB > .skel'));
        if (await p.locator('#admB [role=alert]').count() || await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) aerr.push(l);
      }
      check(links.length >= 5 && !aerr.length, `${w}px: все разделы админ-панели открываются без ошибок и прокрутки вбок ${aerr.join('; ')}`);
      await p.goto(U + '/#/admin?s=users');
      await p.fill('#auQ', 'timur.foto');
      await p.waitForFunction(() => document.querySelectorAll('[data-uid]').length === 1);
      await p.click('[data-uid]');
      await p.waitForSelector('#ucP');
      await p.selectOption('#ucT', 'pro');
      await p.selectOption('#ucD', '30');
      await p.click('#ucP button.primary');
      check(await p.waitForFunction(() => /«Про» до/.test(document.querySelector('#ucP .hint')?.textContent || '')).then(() => true, () => false), `${w}px: подписка со сроком включается из карточки участника`);
      await p.waitForTimeout(200);
      await p.selectOption('#ucT', 'free');
      await p.click('#ucP button.primary');
      check(await p.waitForFunction(() => /бесплатный/.test(document.querySelector('#ucP .hint')?.textContent || '')).then(() => true, () => false), `${w}px: и выключается`);
      await c.close();
    }

    // ---- безопасность в интерфейсе: блокировка из профиля, меню сообщения, жалоба, страница настроек
    await api('dana.cos', '/me', { theme: 'classic' }, 'PATCH'); // без выбранного стиля сначала открылся бы выбор персонажа
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      const tag = `${w}px`;
      c = await ctxFor({ width: w, height: h }, { hasTouch: w < 800 });
      p = await c.newPage();
      const perr = [];
      p.on('pageerror', (e) => perr.push(e.message));
      await p.goto(U + '/');
      await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'dana.cos', password: 'kitsune-mask-7' }) }));
      await p.goto(U + '/#/u/ast.fest');
      await p.reload();
      await p.click('#uMore');
      await p.click('[data-ua=block]');
      await p.click('#cbOk');
      await p.waitForSelector('#unbHere');
      check((await api('dana.cos', '/blocks')).json.users.some((u) => u.username === 'ast.fest'), `${tag}: «Заблокировать» в профиле блокирует на сервере`);
      await p.goto(U + '/#/messages/ast.fest');
      await p.waitForSelector('#thr .notice');
      check(await p.locator('#mf').isHidden(), `${tag}: в переписке с заблокированным вместо поля ввода объяснение`);
      await p.click('#unbHere');
      await p.waitForTimeout(300);
      check(!(await api('dana.cos', '/blocks')).json.users.length, `${tag}: «Разблокировать» снимает блокировку`);
      // список переписок: поиск, запросы, пустая правая часть с кнопкой
      await p.goto(U + '/#/messages');
      await p.waitForSelector('#cvList a.conv');
      check(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth), `${tag}: «Сообщения» занимают экран без лишней прокрутки`);
      if (w > 860) check(await p.locator('.th-empty [data-new-dm]').isVisible() && await p.evaluate(() => { const r = document.querySelector('.th-ic').getBoundingClientRect(); return r.width === r.height && getComputedStyle(document.querySelector('.th-ic')).borderRadius === '50%'; }), `${tag}: пока переписка не выбрана — круглый значок и «Отправить сообщение»`);
      await p.fill('#cvQ', 'timur');
      check(await p.locator('#cvList a.conv[href="#/messages/timur.foto"]').waitFor().then(() => true, () => false), `${tag}: поиск находит переписку по нику`);
      await p.fill('#cvQ', '');
      await p.click('[data-folder=requests]');
      check(await p.locator('.cv-h.back h2').innerText() === 'Запросы', `${tag}: «Запросы» открываются из списка`);
      await p.click('[data-folder=chats]');
      await p.goto(U + '/#/messages/timur.foto');
      await p.waitForSelector('.msg:not(.mine)');
      await p.locator('.msg:not(.mine)').first().evaluate((el) => openReactPick(el));
      check(await p.locator('[data-mact=report]').isVisible() && !(await p.locator('[data-mact=delete]').count()), `${tag}: у чужого сообщения есть «Пожаловаться» и нет «Удалить»`);
      await p.click('[data-mact=report]');
      await p.locator('#repF input[value=personal]').check();
      await p.click('#repF button.primary');
      await p.waitForSelector('.sh-body .empty');
      check((await p.locator('.sh-body').innerText()).includes('Жалоба'), `${tag}: после жалобы видно подтверждение`);
      await p.keyboard.press('Escape');
      await p.goto(U + '/#/safety');
      await p.waitForSelector('#rpL .item');
      check((await p.locator('#rpL').innerText()).includes('На проверке'), `${tag}: своя жалоба видна со статусом`);
      check(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${tag}: страница безопасности без прокрутки вбок`);
      await p.locator('#prF input[name=dmPolicy][value=none]').check();
      await p.waitForTimeout(400);
      check((await api('dana.cos', '/me')).json.user.dmPolicy === 'none', `${tag}: настройка «Кто может писать» сохраняется`);
      await api('dana.cos', '/me/privacy', { dmPolicy: 'mutual' });
      check(perr.length === 0, `${tag}: ошибки JS: ` + perr.join(' | '));
      await c.close();
    }

    // ---- вход через сервисы настроен: сначала их кнопки, почта — вторым шагом
    c = await ctxFor({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    // кнопка Google: видно наше оформление с целой «G», а нажатие по всей площади принимает настоящая кнопка
    {
      const gc = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', serviceWorkers: 'block' });
      await gc.route(/telegram\.org/, (r) => r.abort());
      await gc.route(/accounts\.google/, (r) => r.fulfill({ contentType: 'text/javascript', body: `window.gHits = 0; window.google = { accounts: { id: { initialize() {}, renderButton(el, o) {
        el.innerHTML = '<div role="button" style="width:' + o.width + 'px;height:40px"></div>'; el.firstChild.onclick = () => { window.gHits++; }; } } } };` }));
      const gp = await gc.newPage();
      await gp.route('**/api/auth/providers', (r) => r.fulfill({ json: { google: 'test.apps.googleusercontent.com' } }));
      await gp.goto(U + '/#/login'); await gp.waitForSelector('.g-real [role=button]', { state: 'attached' });
      const box = await gp.locator('.soc-btn').boundingBox();
      for (const [x, y] of [[.03, .5], [.5, .5], [.97, .5], [.5, .08], [.5, .92]]) await gp.mouse.click(box.x + box.width * x, box.y + box.height * y);
      check(await gp.evaluate(() => window.gHits) === 5, 'кнопка Google нажимается по всей площади');
      await gp.mouse.move(5, 5); await gp.waitForTimeout(300);
      check(await gp.evaluate(() => getComputedStyle(document.querySelector('.g-face')).backgroundColor) === 'rgb(255, 255, 255)', 'кнопка Google белая в тёмной теме');
      await gc.close();
    }
    p = await c.newPage();
    await p.route('**/api/auth/providers', (r) => r.fulfill({ json: { telegram: 'test_bot', telegramId: '1' } }));
    await p.goto(U + '/');
    await p.waitForSelector('#wlMail');
    check(await p.locator('[data-tg]').isVisible() && await p.locator('#authForm').count() === 0, 'первый шаг входа: кнопка сервиса, полей почты нет');
    check(await p.evaluate(() => document.querySelector('#wlMail').getBoundingClientRect().top > innerHeight / 2), 'кнопки входа в нижней половине экрана');
    await p.waitForSelector('.wl-splash.ready');
    const frame = () => p.evaluate(() => document.querySelector('.wl-splash canvas').toDataURL().length + document.querySelector('.wl-splash canvas').toDataURL().slice(-4000, -3900));
    const f1 = await frame(); await p.waitForTimeout(400);
    check(await frame() !== f1, 'корона на входе вращается');
    await p.click('#wlMail');
    await p.waitForSelector('#authForm');
    check(await p.locator('#au-pass').isVisible(), 'второй шаг: почта и пароль');
    await p.click('.wl-back');
    await p.waitForSelector('#wlMail');
    check(true, '«Другие способы» возвращает на первый шаг');
    await c.close();

    // ---- адаптивность: приветствие помещается, без прокрутки вбок
    for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [1280, 800]]) {
      c = await ctxFor({ width: w, height: h }, { isMobile: w < 800, hasTouch: w < 800 });
      p = await c.newPage();
      await p.goto(U + '/');
      await p.waitForSelector('.wl #authForm');
      check(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${w}px: нет горизонтальной прокрутки на приветствии`);
      check(await p.evaluate(() => document.querySelector('#authForm [type=submit]').getBoundingClientRect().bottom <= innerHeight), `${w}px: кнопка «Войти» видна без прокрутки`);
      await c.close();
    }

    // ---- разделы: у каждого своя композиция; подписи читаются, ничего не вылезает за экран
    const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const longTitle = 'Как красить EVA аэрографом: грунт, базовый слой и потёртости';
    const d2 = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    await api('dana.cos', '/posts', { kind: 'costume', character: 'Фрирен', fandom: 'Провожающая в последний путь Фрирен', source: 'anime', hours: 40, slides: [{ image: PX }] });
    await api('dana.cos', '/posts', { kind: 'process', character: longTitle, slides: [{ image: PX, caption: 'Грунт' }, { image: PX, caption: 'Базовый слой' }] });
    await api('dana.cos', '/stories', { image: PX });
    await api('ast.fest', '/stories', { image: PX });
    await api('ast.fest', '/events', { title: 'Фестиваль с обложкой', date: d2(12), city: 'Алматы', country: 'KZ', type: 'festival', cover: PX });
    for (const [w, h] of [[320, 640], [390, 844], [1280, 900]]) {
      const tag = `${w}px`;
      c = await ctxFor({ width: w, height: h }, { isMobile: w < 800, hasTouch: w < 800 });
      p = await c.newPage();
      const perr = [];
      p.on('pageerror', (e) => perr.push(e.message));
      await p.goto(U + '/');
      await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'dana.cos', password: 'kitsune-mask-7' }) }));
      const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);
      const open = async (hash, sel) => { await p.goto(U + '/#/' + hash); await p.reload(); await p.waitForSelector(sel); };
      // лента: полоса «костюм месяца» ниже фото ленты не опускает, подпись работы — целиком
      await open('', '.post[data-post]');
      check(await noSideScroll(), `${tag}: лента без прокрутки вбок`);
      check(await p.evaluate(() => document.querySelector('.post .pc-media').getBoundingClientRect().top < innerHeight), `${tag}: первое фото ленты видно на первом экране`);
      check(await p.evaluate(() => { const first = document.querySelector('.posts').firstElementChild, m = document.querySelector('.month'); return first.matches('.post') && (!m || !!m.closest(innerWidth >= 1100 ? '.side-col' : '.posts')); }), `${tag}: лента начинается с публикации, «костюм месяца» — сбоку или между публикациями`);
      // своя история живёт на своём круге: второго круга с тем же ником рядом нет
      check(await p.evaluate(() => { const own = document.querySelectorAll('.st.own.has'), n = own[0]?.querySelector('.st-n'); return own.length === 1 && n.textContent === 'Ваша история' && n.scrollWidth <= n.clientWidth && ![...document.querySelectorAll('button.st .st-n')].some((x) => x.textContent === 'dana.cos'); }), `${tag}: своя история — кольцо на своём круге с подписью «Ваша история»`);
      // история: просмотр открывается, автору доступно удаление; новое фото сначала видно целиком в кадре 9:16
      await p.locator('.st.own .st-open').click();
      check(await p.locator('.story [data-delstory]').waitFor().then(() => p.evaluate(() => getComputedStyle(document.querySelector('.story > img')).objectFit === 'contain')), `${tag}: своя история открывается, фото видно целиком`);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      // чужая история: ответ, «нравится» и отправка внизу, пока человек пишет — отсчёт стоит
      await p.locator('button.st', { hasText: 'ast.fest' }).click();
      await p.waitForSelector('.st-reply input');
      check(await p.evaluate(() => { const s = document.querySelector('.story').getBoundingClientRect(); return [...document.querySelectorAll('.st-reply, .st-foot .pa')].every((x) => { const r = x.getBoundingClientRect(); return r.height >= 44 && r.right <= s.right && r.bottom <= s.bottom && r.top > s.top + s.height * 0.7; }) && document.querySelectorAll('.st-foot .pa').length === 2; }), `${tag}: под чужой историей поле ответа, «нравится» и отправка`);
      const heart = p.locator('[data-stlike]'), before = await heart.getAttribute('aria-pressed');
      await heart.click();
      check(await p.waitForFunction((was) => { const x = document.querySelector('[data-stlike]'); return x && !x.disabled && x.getAttribute('aria-pressed') !== was; }, before).then(() => true, () => false), `${tag}: историю можно отметить`);
      await p.locator('.st-reply input').fill('Какая ткань?');
      check(await p.locator('[data-stgo]').isVisible() && await p.evaluate(() => document.querySelector('.story .bar i').getAnimations().every((x) => x.playState === 'paused')), `${tag}: пока пишешь ответ, история стоит на месте`);
      await p.locator('.st-reply input').fill('');
      await p.keyboard.press('Escape'); // сначала уходит из поля, потом закрывает историю
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      await p.locator('.st.own button.st-plus').click();
      await p.setInputFiles('#crFiles', { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(await p.evaluate(() => { const k = document.createElement('canvas'); k.width = 160; k.height = 90; return k.toDataURL('image/png').split(',')[1]; }), 'base64') });
      await p.waitForFunction(() => document.querySelector('.se-frame img')?.style.width);
      const crop = () => p.evaluate(() => { const f = document.querySelector('.se-frame').getBoundingClientRect(), i = document.querySelector('.se-frame img').getBoundingClientRect(); return { w: i.width / f.width, h: i.height / f.height }; });
      const whole = await crop();
      await p.locator('[data-fill]').click();
      const filled = await crop();
      check(Math.abs(whole.w - 1) < 0.02 && whole.h < 0.5 && Math.abs(filled.h - 1) < 0.02 && filled.w > 2, `${tag}: фото истории сначала целиком, потом заполняет кадр`);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      // ряд кнопок под фото: «нравится», комментарии, «поделиться», сохранение
      const post = p.locator('.post[data-post]').first();
      check(await post.evaluate((x) => { const r = [...x.querySelectorAll('.pc-acts .pa')].map((b) => b.getBoundingClientRect()); return r.length === 4 && r.every((b) => b.height >= 44 && b.width >= 40 && Math.abs(b.top - r[0].top) < 1) && r[0].top >= x.querySelector('.pc-media').getBoundingClientRect().bottom; }), `${tag}: четыре кнопки в одном ряду под фото`);
      const like = post.locator('[data-like]'), liked = await like.getAttribute('aria-pressed');
      await like.click();
      await p.waitForFunction((was) => document.querySelector('.post [data-like]').getAttribute('aria-pressed') !== was, liked);
      await like.click();
      await p.waitForFunction((was) => document.querySelector('.post [data-like]').getAttribute('aria-pressed') === was, liked);
      check(true, `${tag}: «нравится» ставится и снимается из ленты`);
      await post.locator('[data-send]').click();
      check(await p.locator('#overlay #shCopy').isVisible(), `${tag}: «Поделиться» предлагает скопировать ссылку`);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      await post.locator('[data-pmenu]').click();
      check(await p.locator('#overlay .act-list .act').count() >= 3, `${tag}: меню публикации открывается`);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      await post.locator('.pc-acts [data-talk]').click();
      check(await p.locator('#overlay .detail #cForm').waitFor().then(() => true), `${tag}: значок комментариев открывает публикацию`);
      await p.keyboard.press('Escape');
      await p.waitForSelector('#overlay', { state: 'hidden' });
      if (w < 800) check(await p.evaluate(() => [...document.querySelectorAll('#bottomNav a > span:not(.badge), #bottomNav button > span:last-child')].every((x) => x.textContent.trim() && x.scrollWidth <= x.clientWidth + 1)), `${tag}: подписи нижней панели не обрезаны`);
      // мастерская: полное название, этапы по шагам
      await open('process', '.procs .proc');
      check(await noSideScroll(), `${tag}: мастерская без прокрутки вбок`);
      check(await p.evaluate((t) => { const x = [...document.querySelectorAll('.proc-t')].find((e) => e.textContent.trim() === t); if (!x) return false; const b = x.querySelector('button'); return ['none', ''].includes(getComputedStyle(x).webkitLineClamp) && getComputedStyle(b).whiteSpace !== 'nowrap' && b.scrollWidth <= b.clientWidth + 1; }, longTitle), `${tag}: название работы в мастерской показано целиком`);
      check(await p.locator('.proc-steps li').count() === 2 && (await p.locator('.proc-steps').innerText()).includes('Базовый слой'), `${tag}: в мастерской видны этапы процесса`);
      // люди: работы прямо в каталоге
      await open('people', '#pl .item');
      check(await noSideScroll(), `${tag}: каталог людей без прокрутки вбок`);
      check(await p.locator('#pl .item[href$="dana.cos"] .pf-strip img').count() === 2, `${tag}: у косплеера в каталоге видны его работы`);
      // афиша: корешок с датой и обложка
      await open('events', '.afisha .ev');
      check(await noSideScroll(), `${tag}: афиша без прокрутки вбок`);
      check(await p.locator('.ev .ev-stub .d').count() >= 2 && await p.locator('.ev.has-cover .ev-cover img').count() === 1, `${tag}: в афише есть корешок с датой и обложка`);
      // профиль: без своей шапки декоративной обложки нет; портфолио с подписями
      await open('u/dana.cos', '#pG .work');
      check(await noSideScroll(), `${tag}: профиль без прокрутки вбок`);
      check(await p.locator('.cover').count() === 0 && await p.locator('#pG .work-t').count() === 2, `${tag}: профиль без одинаковой обложки, работы с подписями`);
      // форум
      await open('forum', '.forum');
      check(await noSideScroll(), `${tag}: форум без прокрутки вбок`);
      check(perr.length === 0, `${tag}: разделы открываются без ошибок в консоли (${perr[0] || ''})`);
      await c.close();
    }

    // ---- устойчивость: сбои связи, быстрые переходы, F5, черновики, двойное нажатие
    {
      const c = await ctxFor({ width: 390, height: 844 }, { serviceWorkers: 'block' });
      const [n, ...v] = jars['dana.cos'].split('=');
      await c.addCookies([{ name: n, value: v.join('='), url: U }]);
      const p = await c.newPage();
      const perr = [];
      p.on('pageerror', (e) => perr.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('cg-onboard', '1'); } catch {} });
      const h1 = async () => (await p.locator('#view h1').first().textContent()).trim();
      await p.route('**/api/me', (r) => r.abort());
      await p.goto(U + '/#/people');
      await p.waitForSelector('#retry');
      check(await p.locator('.wl').count() === 0 && (await p.evaluate(() => location.hash)) === '#/people', 'сервер не ответил: вошедшего не выгоняет на экран входа, адрес сохраняется');
      await p.unroute('**/api/me');
      await p.locator('#retry').click();
      await p.waitForSelector('.person');
      check(await h1() === 'Люди', '«Повторить» открывает страницу');
      // ответ прошлой страницы не рисуется поверх новой
      await p.route('**/api/events', async (r) => { await new Promise((x) => setTimeout(x, 1200)); r.continue().catch(() => {}); });
      await p.evaluate(() => { location.hash = '#/events'; });
      await p.waitForTimeout(500);
      check(await p.locator('#view .sk').count() === 1, 'медленная страница показывает заготовку');
      await p.evaluate(() => { location.hash = '#/forum'; });
      await p.waitForTimeout(1800);
      check(await h1() === 'Форум', 'быстрые переходы: остаётся последний выбранный раздел');
      await p.unroute('**/api/events');
      // ошибка сервера — не «пользователя нет»
      await p.route('**/api/users/*', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
      await p.evaluate(() => { location.hash = '#/u/timur.foto'; });
      await p.waitForSelector('#retry');
      check(!/нет/.test(await p.locator('#view h2').first().textContent()), 'ошибка сервера не выдаётся за удалённый профиль');
      await p.unroute('**/api/users/*');
      // прямой адрес без решётки
      await p.goto(U + '/people');
      await p.waitForSelector('.person');
      check((await p.evaluate(() => location.hash)) === '#/people', 'адрес /people открывает каталог');
      // прокрутка и черновик после F5
      await p.setViewportSize({ width: 390, height: 420 });
      await p.evaluate(() => scrollTo(0, 260));
      await p.waitForTimeout(350);
      const y0 = await p.evaluate(() => scrollY);
      await p.reload();
      await p.waitForSelector('.person');
      await p.waitForTimeout(300);
      check(y0 > 50 && Math.abs(await p.evaluate(() => scrollY) - y0) < 5, 'F5 возвращает на то же место страницы');
      await p.setViewportSize({ width: 390, height: 844 });
      await p.goto(U + '/#/messages/timur.foto');
      await p.waitForSelector('.composer textarea');
      await p.locator('.composer textarea').fill('Черновик');
      await p.reload();
      await p.waitForSelector('.composer textarea');
      await p.waitForFunction(() => document.querySelector('.composer textarea').value === 'Черновик', null, { timeout: 5000 }).catch(() => {});
      check(await p.locator('.composer textarea').inputValue() === 'Черновик', 'черновик сообщения переживает F5');
      await p.locator('.composer .send-btn').click();
      await p.waitForSelector('.msg.mine');
      await p.reload();
      await p.waitForSelector('.composer textarea');
      await p.waitForTimeout(500);
      check(await p.locator('.composer textarea').inputValue() === '', 'после отправки черновик стёрт');
      // двойная отправка формы создаёт одну тему
      await p.goto(U + '/#/forum');
      await p.waitForSelector('#nt');
      await p.locator('#nt').click();
      await p.locator('#nt-t').fill('Двойное нажатие?');
      await p.locator('#nt-b').fill('Проверка повторной отправки');
      await p.evaluate(() => { const f = document.querySelector('#ntF'); f.requestSubmit(); f.requestSubmit(); });
      await p.waitForFunction(() => /forum\/.+/.test(location.hash));
      const same = (await api('dana.cos', '/forum')).json.threads.filter((t) => t.title === 'Двойное нажатие?');
      check(same.length === 1, `двойная отправка создаёт одну тему (создано ${same.length})`);
      for (let i = 0; i < 5; i++) { await p.reload(); await p.waitForSelector('#view article'); }
      check(perr.length === 0, `сбои и перезагрузки без ошибок в консоли (${perr[0] || ''})`);
      await c.close();
    }

    // ---- фотостудии: форма с фото залов, поиск по тегу, запись; подписка на мероприятие
    {
      const c = await ctxFor({ width: 390, height: 844 }, { serviceWorkers: 'block' });
      const [n, ...v] = jars['dana.cos'].split('=');
      await c.addCookies([{ name: n, value: v.join('='), url: U }]);
      const p = await c.newPage();
      const perr = [];
      p.on('pageerror', (e) => perr.push(e.message));
      await p.addInitScript(() => { try { localStorage.setItem('cg-onboard', '1'); } catch {} });
      await p.goto(U + '/#/places');
      await p.waitForSelector('#plAdd');
      check((await p.locator('.filters a').allTextContents()).join('|') === 'Все|Фотостудии|На улице', 'разделы локаций: без «В помещении»');
      await p.locator('#plAdd').click();
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-ppadd]').click()]);
      const dir = path.join(__dirname, '../../public/chars');
      await fc.setFiles(fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).slice(0, 3).map((f) => path.join(dir, f)));
      await p.waitForFunction(() => document.querySelectorAll('.pp-item img').length === 3);
      check(true, 'за один раз выбираются несколько фото');
      await p.locator('[data-ppcap="0"]').fill('Готический зал');
      await p.locator('#pl-n').fill('Проверочная студия');
      await p.locator('#pl-c').fill('Алматы');
      await p.locator('#pl-b').fill('@proverka.studio');
      await p.locator('[data-tag="готика"]').click();
      await p.locator('#plB').click();
      await p.waitForSelector('.pl-gal');
      check(await p.locator('.pl-gal img').count() === 3 && await p.locator('.pl-acts a.primary').getAttribute('href') === 'https://www.instagram.com/proverka.studio', 'страница студии: залы и запись в Instagram');
      await p.locator('.pl-gal button').first().click();
      check(/Готический зал/.test(await p.locator('.pv-cap').textContent()), 'фото открывается во весь экран с названием зала');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(200);
      await p.goto(U + '/#/places?t=' + encodeURIComponent('готика'));
      await p.waitForSelector('.place');
      check(await p.locator('.place').count() === 1, 'студия находится по тегу');
      await p.locator('#plQ').fill('пляж');
      check(await p.locator('.place').count() === 0, 'поиск отсеивает неподходящее');
      check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'локации: нет боковой прокрутки');
      const ev = (await api('timur.foto', '/events', { title: 'Фест без заявок', type: 'festival', date: '2099-05-01', apply: 'soon' })).json;
      await p.goto(U + '/#/events/' + ev.id);
      await p.locator('[data-watch]').click();
      await p.waitForSelector('[data-watch][aria-pressed="true"]');
      await api('timur.foto', '/events/' + ev.id, { title: 'Фест без заявок', type: 'festival', date: '2099-05-01', apply: 'open' }, 'PUT');
      await p.goto(U + '/#/notifications');
      await p.waitForSelector('.item');
      check(/Фест без заявок.*открылся приём заявок/s.test(await p.locator('.item').first().textContent()), 'приходит уведомление об открытии заявок');
      check(perr.length === 0, `студии и подписка без ошибок в консоли (${perr[0] || ''})`);
      await c.close();
    }

    // ---- данные: копия и удаление профиля (вымышленный участник во временной базе)
    const exp = await fetch(U + '/api/me/export', { headers: { cookie: jars['aru.wigs'] } });
    const data = await exp.json();
    check(exp.status === 200 && data.profile.username === 'aru.wigs' && data.services.length === 1, 'копия данных содержит профиль и услуги');
    const wrong = await api('aru.wigs', '/me', { password: 'wrong-password' }, 'DELETE');
    check(wrong.status === 400, 'удаление профиля с неверным паролем отклоняется');
    const del = await api('aru.wigs', '/me', { password: 'kitsune-mask-7' }, 'DELETE');
    check(del.status === 200 && (await api('dana.cos', '/users/aru.wigs')).status === 404, 'профиль удаляется после подтверждения паролем');
  } finally {
    await browser.close();
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
  }
  console.log(`Проверено: ${passed}`);
  if (failed.length) { console.log('Не прошло:\n- ' + failed.join('\n- ')); process.exit(1); }
  console.log('Все проверки прошли');
})().catch((e) => { console.error(e); process.exit(1); });
