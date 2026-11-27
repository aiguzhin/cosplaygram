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
    await api(u, '/register', { username: u, password: 'password123', email: u.replace('.', '') + '@example.com', name, kind, country: 'KZ', city: 'Алматы', ageOk: true, termsOk: true, ...(kind === 'cosplayer' ? {} : { visibility: 'all', cityVisible: true }) });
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
    const noAge = await api('x', '/register', { username: 'no.age', password: 'password123', email: 'noage@example.com', termsOk: true });
    check(noAge.status === 400 && /14/.test(noAge.json.error), 'регистрация без подтверждения возраста отклоняется');
    const noTerms = await api('x', '/register', { username: 'no.terms', password: 'password123', email: 'noterms@example.com', ageOk: true });
    check(noTerms.status === 400, 'регистрация без принятия правил отклоняется');
    const ev = (await api('x', '/events')).json.events.find((e) => e.title === 'Сходка в парке');
    check(ev.link === 'https://fest.example.kz/meet?id=3', 'метки отслеживания удалены из ссылки мероприятия');

    const ctxFor = async (vp, extra = {}) => {
      const c = await browser.newContext({ viewport: vp, locale: 'ru-RU', ...extra });
      await c.route(/fonts\.googleapis|fonts\.gstatic|translate\.google|accounts\.google|telegram\.org/, (r) => r.abort());
      return c;
    };

    // ---- гость: каталог и поиск
    let c = await ctxFor({ width: 1280, height: 900 });
    let p = await c.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(U + '/');
    await p.waitForSelector('#land .char');
    check(await p.locator('#land .char').count() === 18, 'сначала показаны 18 персонажей');
    await p.click('.char-more');
    check(await p.locator('#land .char').count() > 100, 'кнопка «Показать всех персонажей» открывает весь каталог');
    for (const q of ['Miku', 'Hatsune Miku', 'Хацунэ Мику', '  hatsune MIKU ']) {
      await p.fill('[data-csearch]', q);
      check((await p.locator('#land .char .nm').first().innerText()).includes('Мику'), `поиск «${q.trim()}» находит Хацунэ Мику`);
    }
    await p.fill('[data-csearch]', 'Nonexistentxyz');
    check(await p.locator('.char-empty').isVisible(), 'пустой результат поиска объясняет, что делать');
    await p.click('[data-cclear2]');
    check((await p.inputValue('[data-csearch]')) === '', 'кнопка «Очистить поиск» очищает запрос');
    await p.click('[data-ctab=film]');
    await p.fill('[data-csearch]', 'Miku');
    check((await p.locator('[data-cstatus]').innerText()).includes('Фильмы'), 'поиск внутри раздела сообщает, где искали');
    await p.click('[data-call2]');
    check(await p.locator('#land .char').count() === 1, '«Искать по всему каталогу» находит персонажа из другого раздела');
    await p.locator('#land .char').first().click();
    check(await p.locator('[data-choose]').isVisible(), 'карточка персонажа открывает детали с кнопкой выбора стиля');
    await p.waitForSelector('#cdG .cd-empty, #cdG .cd-tile');
    check((await p.locator('#cdUh').innerText()) === 'Работы участников', 'в карточке есть раздел «Работы участников»');
    check((await p.locator('#cdG .cd-empty').innerText()).includes('Пока нет работ участников'), 'без работ участников это сказано прямо');
    check((await p.locator('#cdCh').innerText()) === 'Фото с Wikimedia Commons' && await p.locator('#cdC .cd-tile[href*="commons.wikimedia.org"]').count() === 1, 'фото с Wikimedia Commons показано отдельным разделом со ссылкой на файл');
    check(await p.locator('#cdG [href*="wikimedia"]').count() === 0, 'фото с Commons не смешаны с работами участников');
    check(await p.locator('[data-photo-report]').count() === 1, 'у фото есть кнопка «Ошибка в подписи или просьба убрать фото»');
    check(await p.locator('.land-links a[href="#/events"]').count() === 1, 'гостю видны ссылки на разделы');

    // ---- регистрация: проверки формы без создания аккаунта
    await p.goto(U + '/');
    await p.locator('[data-act=register]:visible').first().click();
    await p.click('#authForm [type=submit]');
    check(!(await p.locator('#authErr').isHidden()), 'пустая форма регистрации показывает ошибки');
    check(await p.getAttribute('#au-mail', 'aria-invalid') === 'true', 'неверное поле помечено для скринридера');
    check(await p.locator('#au-age').count() === 1 && await p.locator('#au-terms').count() === 1, 'есть подтверждение возраста и принятие правил');
    check(await p.locator('#authForm a[href="/terms"]').count() === 1 && await p.locator('#authForm a[href="/privacy"]').count() === 1, 'в форме есть ссылки на правила и политику');
    await p.click('[data-eye=au-pass]');
    check(await p.getAttribute('#au-pass', 'type') === 'text' && await p.getAttribute('[data-eye=au-pass]', 'aria-pressed') === 'true', 'кнопка показа пароля работает');
    const opener = p.locator('[data-act=register]:visible').first();
    await p.keyboard.press('Escape');
    check(await p.locator('#overlay').isHidden(), 'Escape закрывает окно');
    check(await opener.evaluate((el) => el === document.activeElement), 'после закрытия фокус возвращается на кнопку');
    for (const url of ['/terms', '/privacy']) check((await fetch(U + url)).status === 200, `страница ${url} открывается`);
    const privacy = await (await fetch(U + '/privacy')).text();
    check(/Google Fonts/.test(privacy) && /Google Переводчик/.test(privacy) && /Удалить профиль/.test(privacy), 'политика называет сторонние сервисы и способ удалить профиль');

    // ---- подписки: нет кнопок, похожих на покупку
    await p.goto(U + '/#/plans');
    await p.waitForSelector('.plan');
    check(await p.locator('[data-plan]').count() === 0, 'на странице подписок нет кнопок покупки');
    check(await p.locator('.plan-state.soon').count() === 2, 'Про и Макс помечены как «Скоро»');
    check((await p.locator('.plan h2').allInnerTexts()).join('|') === 'Бесплатный|Про|Макс', 'тарифы называются «Бесплатный», «Про», «Макс» без латинских дублей');
    const nChars = Number((await p.locator('.plan.free').innerText()).match(/(\d+) персонаж/)[1]);
    await p.goto(U + '/');
    await p.waitForSelector('.char-more');
    check((await p.locator('.char-more').innerText()).includes(`${nChars} персонаж`), 'число персонажей на главной и в подписках совпадает');

    // ---- гость: каталог людей и мастеров открывается без входа
    for (const h of ['#/people', '#/people?kind=master']) {
      await p.goto(U + '/' + h);
      await p.waitForSelector('#pl .item, #pl .empty, .empty[role=alert]');
      check(await p.locator('#pl .item').count() > 0 && await p.locator('#overlay').isHidden(), `${h}: гость видит список без окна регистрации`);
    }
    check((await p.locator('#pl').innerText()).includes('Ару'), 'в каталоге мастеров есть мастер');
    await p.fill('#pq', 'Nonexistentxyz');
    check((await p.locator('#pl .empty').innerText()).includes('никого не нашли'), 'пустой поиск по людям объясняет, что делать');
    check(await p.locator('#pl .empty a[href="#/people"]').count() === 1, 'в пустом результате есть «Показать всех участников»');

    // ---- форум: пустой раздел честно говорит, что он новый, и даёт примеры вопросов
    await p.goto(U + '/#/forum');
    await p.waitForSelector('.forum-empty');
    check((await p.locator('.forum-empty h2').innerText()).includes('только открылся'), 'пустой форум объясняет, что раздел новый');
    check(await p.locator('.forum-empty [data-ex]').count() >= 3 && await p.locator('.list a.item').count() === 0, 'примеры вопросов — подсказки, а не созданные темы');
    await p.locator('.forum-empty [data-ex]').first().click();
    check(await p.locator('#authForm').isVisible(), 'гость по примеру попадает в регистрацию, тема не создаётся');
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
    const text = await p.locator('.ev').first().innerText();
    check(!/utm_|fbclid/.test(text), 'в карточке нет длинной ссылки с метками отслеживания');

    // ---- клавиатура: видимый фокус
    await p.goto(U + '/');
    await p.waitForSelector('#land .char');
    await p.locator('[data-csearch]').focus();
    await p.keyboard.press('Tab');
    const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; });
    check(ring, 'у элемента в фокусе видна рамка');
    check(errs.length === 0, 'ошибки JS у гостя: ' + errs.join(' | '));
    await c.close();

    // ---- английский интерфейс: официальные названия, личные сообщения не переводятся
    c = await ctxFor({ width: 1280, height: 900 });
    await c.addCookies([{ name: 'googtrans', value: '/ru/en', url: U }]);
    p = await c.newPage();
    await p.goto(U + '/');
    await p.waitForSelector('#land .char');
    await p.fill('[data-csearch]', 'Miku');
    check((await p.locator('#land .char .nm').first().innerText()) === 'Hatsune Miku', 'на английском показано официальное имя Hatsune Miku');
    check(await p.locator('#land .char .nm').first().getAttribute('translate') === 'no', 'имя персонажа не отдаётся машинному переводчику');
    check(await p.locator('#mtBar').isVisible(), 'видно предупреждение о машинном переводе с кнопкой «Оригинал»');
    await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'dana.cos', password: 'password123' }) }));
    await p.goto(U + '/#/messages/timur.foto');
    await p.reload();
    await p.waitForSelector('.bubble');
    check(await p.locator('.bubble').first().getAttribute('translate') === 'no', 'личные сообщения не отправляются в переводчик');
    await c.close();

    // ---- безопасность в интерфейсе: блокировка из профиля, меню сообщения, жалоба, страница настроек
    await api('dana.cos', '/me', { theme: 'classic' }, 'PATCH'); // без выбранного стиля сначала открылся бы выбор персонажа
    for (const [w, h] of [[390, 844], [1280, 900]]) {
      const tag = `${w}px`;
      c = await ctxFor({ width: w, height: h }, { hasTouch: w < 800 });
      p = await c.newPage();
      const perr = [];
      p.on('pageerror', (e) => perr.push(e.message));
      await p.goto(U + '/');
      await p.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'dana.cos', password: 'password123' }) }));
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

    // ---- адаптивность: нет прокрутки вбок, закреплённая панель не закрывает кнопку «Показать всех»
    for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [1280, 800]]) {
      c = await ctxFor({ width: w, height: h }, { isMobile: w < 800, hasTouch: w < 800 });
      p = await c.newPage();
      await p.goto(U + '/');
      await p.waitForSelector('#land .char');
      const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(over <= 1, `${w}px: нет горизонтальной прокрутки на главной`);
      await p.locator('.char-more').scrollIntoViewIfNeeded();
      const covered = await p.evaluate(() => {
        const b = document.querySelector('.char-more').getBoundingClientRect();
        const bar = document.querySelector('.land-cta').getBoundingClientRect();
        return b.bottom > bar.top && b.top < bar.bottom;
      });
      check(!covered, `${w}px: закреплённая панель не закрывает кнопку «Показать всех»`);
      await c.close();
    }

    // ---- данные: копия и удаление профиля (вымышленный участник во временной базе)
    const exp = await fetch(U + '/api/me/export', { headers: { cookie: jars['aru.wigs'] } });
    const data = await exp.json();
    check(exp.status === 200 && data.profile.username === 'aru.wigs' && data.services.length === 1, 'копия данных содержит профиль и услуги');
    const wrong = await api('aru.wigs', '/me', { password: 'wrong-password' }, 'DELETE');
    check(wrong.status === 400, 'удаление профиля с неверным паролем отклоняется');
    const del = await api('aru.wigs', '/me', { password: 'password123' }, 'DELETE');
    check(del.status === 200 && (await fetch(U + '/api/users/aru.wigs')).status === 404, 'профиль удаляется после подтверждения паролем');
  } finally {
    await browser.close();
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
  }
  console.log(`Проверено: ${passed}`);
  if (failed.length) { console.log('Не прошло:\n- ' + failed.join('\n- ')); process.exit(1); }
  console.log('Все проверки прошли');
})().catch((e) => { console.error(e); process.exit(1); });
