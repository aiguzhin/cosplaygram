// Cosplaygram — админ-панель: сводка, содержимое, карточка участника, тарифы и подписки, настройки сайта.
// Жалобы, ограничения и обжалования — в safety.js. Модератор (admin) следит за содержимым и участниками,
// тарифы, разделы, объявления и рассылку меняет только разработчик (dev).
const { parseJson } = require('./util');

const DAY = 24 * 3600e3;
const PAGE = 30;
const PERIODS = ['month', 'year', 'once'];
const PLAN_DAYS = [0, 30, 90, 180, 365]; // 0 — без срока
// Разделы, которые можно закрыть: адреса их API. Лента, профили, вход и личные сообщения работают всегда
const SECTIONS = { stories: ['/stories'], forum: ['/forum'], market: ['/listings'], places: ['/places'], chat: ['/chat'], orders: ['/orders'] };
const PAY_STEPS = ['business', 'contract', 'documents', 'price', 'test'];
const DEFAULT_PLANS = [
  { id: 'free', name: 'Бесплатный', price: 0, period: 'month', tag: 'Для всех. Работает сейчас', on: true,
    now: ['Лента, публикации, истории и процесс по шагам', '{персонажей} персонажей в каталоге, 2 стиля Cosplaygram и свой стиль по фото косплея', 'Мероприятия, форум, чаты и личные сообщения', 'Заказы и до 20 услуг для мастеров и фотографов'], later: [] },
  { id: 'pro', name: 'Про', price: 1990, period: 'month', tag: 'Для активных косплееров и мастеров', on: true,
    now: ['Значок «Про» рядом с именем (сейчас включает модератор)'], later: ['Статистика просмотров профиля и работ', 'Выше в поиске мастеров'] },
  { id: 'max', name: 'Макс', price: 4990, period: 'month', tag: 'Для мастеров, которые живут заказами', on: true,
    now: ['Значок «Макс» рядом с именем (сейчас включает модератор)'], later: ['Первые места в поиске мастеров', 'Работа на главной раз в неделю', 'Приоритетная поддержка'] },
];

// Виды содержимого: таблица, заголовок, текст, фото и к чему относится
const CONTENT = {
  post: { table: 'posts', title: "concat_ws(', ', NULLIF(x.character, ''), NULLIF(x.fandom, ''))", text: 'x.caption', image: '(SELECT image_id FROM post_images pi WHERE pi.post_id = x.id ORDER BY pi.idx LIMIT 1)', ref: 'x.id' },
  story: { table: 'stories', image: 'x.image_id' },
  comment: { table: 'comments', text: 'x.text', ref: 'x.post_id' },
  thread: { table: 'threads', title: 'x.title', text: 'x.body', ref: 'x.id' },
  reply: { table: 'replies', text: 'x.text', ref: 'x.thread_id' },
  message: { table: 'messages', title: 'x.room', text: 'x.text', ref: 'x.room', where: 'x.deleted_at IS NULL' },
  event: { table: 'events', title: 'x.title', text: 'x.note', image: 'x.cover_id', ref: 'x.id', extra: 'x.major, x.date' },
  listing: { table: 'listings', title: 'x.title', text: 'x.description', images: 'x.images', ref: 'x.id' },
  place: { table: 'places', title: 'x.name', text: 'x.description', image: 'x.image_id', ref: 'x.id' },
};

module.exports = function installAdmin({ app, q, one, auth, admin, dev, confirmed, isAdmin, wrap, HttpError, newId, now, clean, updateRow, userView, userCols, authorCols, imgUrl, safeHttpUrl, settings, setSetting, safety, tooMany, remember }) {
  // ---------- настройки, видимые всем ----------
  let cache = { text: null, list: DEFAULT_PLANS }; // тарифы нужны при каждом показе участника — не разбираем их заново
  const plans = () => {
    if (cache.text !== (settings.plans || '')) cache = { text: settings.plans || '', list: parseJson(settings.plans, null) || DEFAULT_PLANS };
    return cache.list;
  };
  const planIds = () => plans().map((p) => p.id);
  const closed = () => parseJson(settings.sections_off, []);
  const notice = () => { const n = parseJson(settings.notice, null); return n?.on && n.text ? { id: n.id, text: n.text, link: n.link, linkText: n.linkText } : null; };
  const signupOpen = () => settings.signup !== 'off';
  const publicSite = (signed) => ({ notice: notice(), signup: signupOpen(), ...(signed ? { off: closed(), plans: plans().filter((p) => p.on || p.id === 'free'), planNames: Object.fromEntries(plans().map((p) => [p.id, p.name])) } : {}) });

  // Закрытый раздел: сервер не отвечает на его запросы никому, кроме модераторов
  app.use('/api', (req, _res, next) => {
    const off = closed();
    const hit = off.length && !isAdmin(req) && off.some((k) => SECTIONS[k]?.some((p) => req.path === p || req.path.startsWith(p + '/')));
    next(hit ? new HttpError(403, 'Этот раздел временно закрыт') : undefined);
  });

  // ---------- сводка ----------
  app.get('/api/admin/overview', auth, admin, wrap(async (_req, res) => {
    const t = now(), from = t - 14 * DAY;
    const [total, byPlan, joined, posted] = await Promise.all([
      one(`SELECT (SELECT count(*)::int FROM users WHERE demo = FALSE) AS users, (SELECT count(*)::int FROM users WHERE demo = FALSE AND created_at > $1) AS "usersWeek",
        (SELECT count(DISTINCT user_id)::int FROM sessions WHERE COALESCE(seen_at, created_at) > $2) AS "activeDay", (SELECT count(DISTINCT user_id)::int FROM sessions WHERE COALESCE(seen_at, created_at) > $1) AS "activeWeek",
        (SELECT count(*)::int FROM posts) AS posts, (SELECT count(*)::int FROM posts WHERE created_at > $1) AS "postsWeek",
        (SELECT count(*)::int FROM events) AS events, (SELECT count(*)::int FROM listings) AS listings, (SELECT count(*)::int FROM threads) AS threads,
        (SELECT count(*)::int FROM reports WHERE resolved = FALSE) AS reports, (SELECT count(*)::int FROM appeals WHERE status = 'open') AS appeals,
        (SELECT count(*)::int FROM custom_themes WHERE status = 'pending') AS themes`, [t - 7 * DAY, t - DAY]),
      q('SELECT plan, count(*)::int AS n FROM users WHERE demo = FALSE GROUP BY plan'),
      q('SELECT created_at AS at FROM users WHERE demo = FALSE AND created_at > $1', [from]),
      q('SELECT created_at AS at FROM posts WHERE created_at > $1', [from]),
    ]);
    // столбики за 14 суток: последний — последние 24 часа
    const daily = (rows) => { const a = Array(14).fill(0); for (const r of rows) a[13 - Math.min(13, Math.floor((t - r.at) / DAY))]++; return a; };
    res.json({ total, plans: Object.fromEntries(byPlan.map((r) => [r.plan, r.n])), joined: daily(joined), posted: daily(posted) });
  }));

  // ---------- содержимое ----------
  app.get('/api/admin/content', auth, admin, wrap(async (req, res) => {
    const c = CONTENT[req.query.type];
    if (!c) throw new HttpError(400, 'Неизвестный вид записей');
    const term = clean(req.query.q, 60).toLowerCase();
    const where = [c.where, 'x.created_at < $1'].filter(Boolean), params = [Number(req.query.before) || now() + 1];
    if (term) {
      params.push(`%${term.replace(/[%_\\]/g, '\\$&')}%`);
      where.push(`(${[c.title, c.text, 'u.username', 'u.name'].filter(Boolean).map((f) => `lower(${f}) LIKE $2`).join(' OR ')})`);
    }
    const rows = await q(`SELECT x.id, x.created_at, ${c.title || "''"} AS title, ${c.text || "''"} AS body, ${c.image || "''"} AS image, ${c.images || "'[]'"} AS images, ${c.ref || "''"} AS ref ${c.extra ? ', ' + c.extra : ''}, ${authorCols}
      FROM ${c.table} x LEFT JOIN users u ON u.id = x.author_id WHERE ${where.join(' AND ')} ORDER BY x.created_at DESC LIMIT ${PAGE + 1}`, params);
    res.json({ more: rows.length > PAGE, items: rows.slice(0, PAGE).map((r) => ({ id: r.id, title: r.title || '', text: String(r.body || '').slice(0, 300), createdAt: r.created_at, ref: r.ref || '',
      image: imgUrl(r.image || parseJson(r.images, [])[0]), author: userView(r, 'a_'), ...('major' in r ? { major: r.major, date: r.date } : {}) })) });
  }));

  // ---------- участники ----------
  const FILTERS = { all: 'TRUE', new: 'u.created_at > $1', paid: "u.plan <> 'free'", verified: 'u.verified', staff: "u.role IN ('admin', 'dev')",
    limited: 'EXISTS (SELECT 1 FROM restrictions r WHERE r.user_id = u.id AND r.lifted_at IS NULL AND r.until > $1)' };
  app.get('/api/admin/users', auth, admin, wrap(async (req, res) => {
    const term = clean(req.query.q, 60).toLowerCase();
    const f = FILTERS[req.query.filter] ? req.query.filter : 'all';
    const params = [f === 'new' ? now() - 7 * DAY : now(), Number(req.query.before) || now() + 1];
    if (term) params.push(`%${term.replace(/[%_\\]/g, '\\$&')}%`);
    const rows = await q(`SELECT ${userCols}, u.plan_until, (SELECT count(*)::int FROM posts p WHERE p.author_id = u.id) AS posts FROM users u
      WHERE $1::float8 IS NOT NULL AND ${FILTERS[f]} AND u.created_at < $2 ${term ? 'AND (lower(u.username) LIKE $3 OR lower(u.name) LIKE $3)' : ''} ORDER BY u.created_at DESC LIMIT ${PAGE + 1}`, params);
    res.json({ more: rows.length > PAGE, users: rows.slice(0, PAGE).map((r) => ({ ...userView(r, '', true), posts: r.posts, planUntil: r.plan_until || 0 })) });
  }));
  const target = async (req) => {
    const u = await one(`SELECT ${userCols}, u.plan_until FROM users u WHERE u.id = $1`, [req.params.id]);
    if (!u) throw new HttpError(404, 'Участник не найден');
    return u;
  };
  // Карточка: без почты, переписок и места — они не нужны для модерации
  app.get('/api/admin/users/:id', auth, admin, wrap(async (req, res) => {
    const u = await target(req);
    const [n, limit, log, history] = await Promise.all([
      one(`SELECT (SELECT count(*)::int FROM posts WHERE author_id = $1) AS posts, (SELECT count(*)::int FROM comments WHERE author_id = $1) AS comments, (SELECT count(*)::int FROM follows WHERE followee_id = $1) AS followers,
        (SELECT count(*)::int FROM reports WHERE target_user_id = $1) AS reports, (SELECT count(*)::int FROM reports WHERE target_user_id = $1 AND resolved = FALSE) AS "openReports"`, [u.id]),
      one('SELECT id, until, category FROM restrictions WHERE user_id = $1 AND lifted_at IS NULL AND until > $2 ORDER BY until DESC LIMIT 1', [u.id, now()]),
      q('SELECT l.action, l.target_type, l.created_at, m.username AS mod FROM mod_log l LEFT JOIN users m ON m.id = l.mod_id WHERE l.target_user_id = $1 ORDER BY l.created_at DESC LIMIT 20', [u.id]),
      q('SELECT p.plan, p.until, p.note, p.created_at, m.username AS mod FROM plan_log p LEFT JOIN users m ON m.id = p.by_id WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT 20', [u.id]),
    ]);
    res.json({ user: { ...userView(u, '', true), planUntil: u.plan_until || 0 }, counts: n, limit,
      log: log.map((r) => ({ action: r.action, type: r.target_type, createdAt: r.created_at, mod: r.mod })),
      plans: history.map((r) => ({ plan: r.plan, until: r.until || 0, note: r.note, createdAt: r.created_at, mod: r.mod })) });
  }));
  // Галочка, подписка и роль. Каждое изменение попадает в журнал
  app.post('/api/admin/users/:id', auth, admin, (req, res, next) => ('role' in req.body ? confirmed(req, res, next) : next()), wrap(async (req, res) => {
    const b = req.body, t = await target(req);
    if (t.role === 'dev' && req.user.role !== 'dev') throw new HttpError(403, 'Разработчика может менять только разработчик');
    if ('plan' in b && !planIds().includes(b.plan)) throw new HttpError(400, 'Неизвестная подписка');
    const days = Number(b.days) || 0;
    if (!PLAN_DAYS.includes(days)) throw new HttpError(400, 'Выберите срок подписки из списка');
    if ('role' in b) {
      if (req.user.role !== 'dev') throw new HttpError(403, 'Роли назначает только разработчик');
      if (t.id === req.user.id) throw new HttpError(400, 'Свою роль менять нельзя');
      if (!['user', 'admin', 'dev'].includes(b.role)) throw new HttpError(400, 'Неизвестная роль');
    }
    const set = async (row, action) => { await updateRow('users', t.id, row); await safety.logAction(req.user.id, action, { userId: t.id }); };
    if ('verified' in b) await set({ verified: !!b.verified }, b.verified ? 'verify' : 'unverify');
    if ('plan' in b) {
      const until = b.plan === 'free' || !days ? 0 : now() + days * DAY;
      await set({ plan: b.plan, plan_until: until }, 'plan');
      await logPlan(t.id, b.plan, until, clean(b.note, 200), req.user.id);
    }
    if ('role' in b) await set({ role: b.role }, 'role_' + b.role);
    res.json({ user: { ...userView(await target(req), '', true), planUntil: (await target(req)).plan_until || 0 } });
  }));
  // Убрать из профиля то, что нарушает правила: фото, обложку, имя или описание
  app.post('/api/admin/users/:id/clean', auth, admin, wrap(async (req, res) => {
    const t = await target(req);
    if (['admin', 'dev'].includes(t.role) && req.user.role !== 'dev') throw new HttpError(403, 'Профиль администрации меняет только разработчик');
    const row = { avatar: { avatar_id: null }, cover: { cover_id: null }, bio: { bio: '' }, name: { name: t.username } }[req.body.what];
    if (!row) throw new HttpError(400, 'Это убрать нельзя');
    const img = req.body.what === 'avatar' ? t.avatar_id : req.body.what === 'cover' ? t.cover_id : null;
    await updateRow('users', t.id, row);
    if (img && !img.startsWith('/')) await q('DELETE FROM images WHERE id = $1 AND owner_id = $2', [img, t.id]);
    await safety.logAction(req.user.id, 'clean_' + req.body.what, { userId: t.id, type: 'user', id: t.id });
    if (t.id !== req.user.id) await safety.systemNote(t.id, 'mod_profile');
    res.json({ ok: true });
  }));

  // ---------- подписки ----------
  const logPlan = (userId, plan, until, note, byId) => q('INSERT INTO plan_log (id, user_id, plan, until, note, by_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [newId(), userId, plan, until, note, byId, now()]);
  // Срок вышел — человек возвращается на бесплатный тариф и получает уведомление
  const expire = async () => {
    const gone = await q("UPDATE users SET plan = 'free', plan_until = 0 WHERE plan <> 'free' AND plan_until > 0 AND plan_until < $1 RETURNING id", [now()]);
    for (const u of gone) { await logPlan(u.id, 'free', 0, 'Срок подписки закончился', null); await safety.systemNote(u.id, 'plan_ended'); }
  };
  const tick = () => expire().catch((e) => console.error('Сроки подписок:', e.message));
  tick();
  setInterval(tick, 10 * 60e3).unref();

  app.get('/api/admin/plans', auth, admin, wrap(async (_req, res) => {
    const used = Object.fromEntries((await q('SELECT plan, count(*)::int AS n FROM users GROUP BY plan')).map((r) => [r.plan, r.n]));
    res.json({ plans: plans().map((p) => ({ ...p, used: used[p.id] || 0 })), steps: parseJson(settings.pay_steps, []) });
  }));
  const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => clean(x, 160)).filter(Boolean).slice(0, 12);
  app.post('/api/admin/plans', auth, admin, dev, wrap(async (req, res) => {
    const old = plans(), list = Array.isArray(req.body.plans) ? req.body.plans.slice(0, 8) : [];
    const out = list.map((p) => {
      const name = clean(p.name, 24), price = Math.round(Number(p.price));
      if (!name) throw new HttpError(400, 'У каждого тарифа должно быть название');
      if (!(price >= 0 && price <= 10_000_000)) throw new HttpError(400, `Проверьте цену тарифа «${name}»`);
      if (p.id === 'free' && price) throw new HttpError(400, 'Бесплатный тариф не может стоить денег');
      if (p.id !== 'free' && !price) throw new HttpError(400, `Укажите цену тарифа «${name}»`);
      const id = old.some((x) => x.id === p.id) ? p.id : 'p' + newId().replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 9);
      return { id, name, price, period: PERIODS.includes(p.period) ? p.period : 'month', tag: clean(p.tag, 90), on: p.id === 'free' || !!p.on, now: lines(p.now), later: lines(p.later) };
    });
    if (out[0]?.id !== 'free') throw new HttpError(400, 'Бесплатный тариф должен остаться первым');
    if (new Set(out.map((p) => p.id)).size !== out.length) throw new HttpError(400, 'Тариф повторяется');
    const gone = old.filter((p) => !out.some((x) => x.id === p.id));
    for (const p of gone) if (await one('SELECT 1 FROM users WHERE plan = $1 LIMIT 1', [p.id])) throw new HttpError(409, `Тариф «${p.name}» нельзя удалить: им пользуются. Сначала смените подписку этим участникам или скройте тариф`);
    await setSetting('plans', JSON.stringify(out));
    await safety.logAction(req.user.id, 'plans');
    res.json({ plans: out });
  }));

  // ---------- настройки сайта ----------
  app.get('/api/admin/site', auth, admin, dev, wrap(async (_req, res) => res.json({ notice: parseJson(settings.notice, null) || { on: false, text: '', link: '', linkText: '' }, off: closed(), signup: signupOpen() })));
  app.post('/api/admin/site', auth, admin, dev, wrap(async (req, res) => {
    const b = req.body;
    if (b.notice) {
      const text = clean(b.notice.text, 240), link = b.notice.link ? (/^#\/[\w\-./?=&%]*$/.test(b.notice.link) ? b.notice.link : safeHttpUrl(b.notice.link)) : '';
      if (b.notice.on && !text) throw new HttpError(400, 'Напишите текст объявления');
      if (b.notice.link && !link) throw new HttpError(400, 'Ссылка должна начинаться с https:// или с #/');
      // новый текст — новый номер: его снова увидят те, кто закрыл прежнее объявление
      const was = parseJson(settings.notice, null);
      await setSetting('notice', JSON.stringify({ id: was?.text === text ? was.id : newId(), on: !!b.notice.on, text, link, linkText: clean(b.notice.linkText, 30) }));
    }
    if (Array.isArray(b.off)) await setSetting('sections_off', JSON.stringify(Object.keys(SECTIONS).filter((k) => b.off.includes(k))));
    if ('signup' in b) await setSetting('signup', b.signup ? '' : 'off');
    if (Array.isArray(b.steps)) await setSetting('pay_steps', JSON.stringify(PAY_STEPS.filter((k) => b.steps.includes(k))));
    await safety.logAction(req.user.id, 'site');
    res.json({ site: publicSite(true) });
  }));
  // Уведомление всем участникам: не чаще раза в 10 минут
  app.post('/api/admin/broadcast', auth, admin, dev, confirmed, wrap(async (req, res) => {
    const text = clean(req.body.text, 240);
    if (text.length < 5) throw new HttpError(400, 'Напишите текст уведомления');
    if (tooMany('broadcast', 1, 10 * 60e3)) throw new HttpError(429, 'Рассылку можно делать раз в 10 минут');
    remember('broadcast');
    const sent = await q(`INSERT INTO notifications (id, user_id, actor_id, type, note, created_at) SELECT $1 || ':' || u.id, u.id, u.id, 'news', $2, $3 FROM users u WHERE u.demo = FALSE RETURNING 1`, [newId(), text, now()]);
    await safety.logAction(req.user.id, 'broadcast');
    res.json({ sent: sent.length });
  }));

  return { publicSite, planIds, signupOpen };
};
