// Cosplaygram — каталоги: локации для съёмок, прокат и барахолка.
// Подключается из server.js так же, как safety.js и media.js. Пишут только вошедшие участники;
// изменить и удалить запись может автор или модератор.
const PLACE_SETTINGS = ['outdoor', 'indoor', 'studio'];
const PLACE_ACCESS = ['free', 'paid', 'permission'];
const LISTING_KINDS = ['sale', 'rent'];
const CATEGORIES = ['costume', 'wig', 'props', 'armor', 'shoes', 'accessories', 'lenses', 'materials', 'other'];
const CONDITIONS = ['new', 'like_new', 'good', 'fair'];
const DELIVERY = ['pickup', 'courier', 'post', 'meet'];
// статус зависит от типа: продажа — продано, прокат — сейчас сдан
const STATUSES = { sale: ['active', 'reserved', 'sold'], rent: ['active', 'rented', 'paused'] };
const CURRENCIES = ['KZT', 'RUB', 'UZS', 'KGS', 'USD', 'EUR'];

module.exports = function installCatalog({ app, q, one, auth, isAdmin, wrap, HttpError, newId, now, clean, userView, authorCols, saveImage, imgUrl, safeHttpUrl, safety, COUNTRIES }) {
  const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
  const json = (t) => { try { const a = JSON.parse(t || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  const owner = async (table, id, req, what) => {
    const r = await one(`SELECT author_id FROM ${table} WHERE id = $1`, [id]);
    if (!r) throw new HttpError(404, `${what} не найдено`);
    if (r.author_id !== req.user.id && !isAdmin(req)) throw new HttpError(403, `Изменить можно только своё ${what.toLowerCase()}`);
  };

  // ---------- локации для съёмок ----------
  const placeView = (r) => ({
    id: r.id, name: r.name, country: r.country, city: r.city, address: r.address, description: r.description, setting: r.setting,
    access: r.access, priceNote: r.price_note, hours: r.hours, stepFree: r.step_free, mapUrl: r.map_url, image: imgUrl(r.image_id),
    authorId: r.author_id, author: r.a_id ? userView(r, 'a_') : null, createdAt: r.created_at,
  });
  async function placeInput(b, req) {
    const name = clean(b.name, 100);
    if (!name) throw new HttpError(400, 'Укажите название локации');
    const city = clean(b.city, 40);
    if (!city) throw new HttpError(400, 'Укажите город');
    const description = clean(b.description, 1500);
    if (description.length < 20) throw new HttpError(400, 'Опишите локацию хотя бы парой предложений: что там снимать, где лучше свет');
    const mapUrl = b.mapUrl ? safeHttpUrl(clean(b.mapUrl, 600)) : '';
    if (b.mapUrl && !mapUrl) throw new HttpError(400, 'Ссылка на карту должна начинаться с https://');
    return {
      name, city, description, country: COUNTRIES.valid(b.country) || req.user.country || '', address: clean(b.address, 160),
      setting: PLACE_SETTINGS.includes(b.setting) ? b.setting : 'outdoor', access: PLACE_ACCESS.includes(b.access) ? b.access : 'free',
      price_note: clean(b.priceNote, 120), hours: clean(b.hours, 120), step_free: !!b.stepFree, map_url: mapUrl,
    };
  }
  app.get('/api/places', auth, wrap(async (req, res) => {
    const rows = await q(`SELECT p.*, ${authorCols()} FROM places p LEFT JOIN users u ON u.id = p.author_id ORDER BY p.created_at DESC LIMIT 500`);
    res.json({ places: rows.map(placeView) });
  }));
  app.post('/api/places', auth, wrap(async (req, res) => {
    await safety.assertCanWrite(req);
    const v = await placeInput(req.body, req);
    const { n } = await one('SELECT count(*)::int AS n FROM places WHERE author_id = $1 AND created_at > $2', [req.user.id, now() - 864e5]);
    if (n >= 10) throw new HttpError(429, 'За сутки можно добавить до 10 локаций');
    const image = req.body.image ? await saveImage(req.body.image, req.user.id) : null;
    const id = newId();
    const cols = { ...v, id, author_id: req.user.id, image_id: image, created_at: now(), updated_at: now() };
    const keys = Object.keys(cols);
    await q(`INSERT INTO places (${keys.join(', ')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(', ')})`, keys.map((k) => cols[k]));
    res.json({ id });
  }));
  app.put('/api/places/:id', auth, wrap(async (req, res) => {
    await owner('places', req.params.id, req, 'Место');
    const v = await placeInput(req.body, req);
    if (req.body.image) v.image_id = await saveImage(req.body.image, req.user.id);
    if (req.body.removeImage) v.image_id = null;
    v.updated_at = now();
    const keys = Object.keys(v);
    await q(`UPDATE places SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [req.params.id, ...keys.map((k) => v[k])]);
    res.json({ ok: true });
  }));
  app.delete('/api/places/:id', auth, wrap(async (req, res) => {
    await owner('places', req.params.id, req, 'Место');
    await q('DELETE FROM places WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }));

  // ---------- прокат и барахолка ----------
  const listingView = (r) => ({
    id: r.id, kind: r.kind, category: r.category, title: r.title, description: r.description, country: r.country, city: r.city,
    price: r.price, currency: r.currency, condition: r.condition, size: r.size, delivery: json(r.delivery), status: r.status,
    images: json(r.images).map(imgUrl), createdAt: r.created_at, updatedAt: r.updated_at, authorId: r.author_id, author: userView(r, 'a_'),
    // поля проката
    ...(r.kind === 'rent' ? { deposit: r.deposit, availableFrom: r.available_from, availableTo: r.available_to } : {}),
  });
  function listingInput(b, kind) {
    const title = clean(b.title, 100);
    if (!title) throw new HttpError(400, 'Напишите, что предлагаете: например, «Парик Фрирен, серебристый»');
    const city = clean(b.city, 40);
    if (!city) throw new HttpError(400, 'Укажите город — так покупателю понятно, можно ли забрать лично');
    const price = Math.round(Number(b.price));
    if (!Number.isFinite(price) || price < 0 || price > 100_000_000) throw new HttpError(400, 'Цена — целое число от 0 (0 — бесплатно или договорная)');
    const delivery = [...new Set((Array.isArray(b.delivery) ? b.delivery : []).filter((d) => DELIVERY.includes(d)))];
    if (!delivery.length) throw new HttpError(400, 'Выберите хотя бы один способ передачи');
    const v = {
      title, city, price, delivery: JSON.stringify(delivery), description: clean(b.description, 2000), country: COUNTRIES.valid(b.country) || '',
      category: CATEGORIES.includes(b.category) ? b.category : 'other', currency: CURRENCIES.includes(b.currency) ? b.currency : 'KZT',
      condition: CONDITIONS.includes(b.condition) ? b.condition : '', size: clean(b.size, 40),
      status: STATUSES[kind].includes(b.status) ? b.status : 'active',
    };
    if (!v.condition) throw new HttpError(400, 'Укажите состояние вещи');
    if (kind === 'rent') {
      const deposit = Math.round(Number(b.deposit) || 0);
      if (deposit < 0 || deposit > 100_000_000) throw new HttpError(400, 'Залог — целое число от 0');
      const from = clean(b.availableFrom, 10), to = clean(b.availableTo, 10);
      if ((from && !isDate(from)) || (to && !isDate(to))) throw new HttpError(400, 'Даты доступности — в формате ГГГГ-ММ-ДД');
      if (from && to && to < from) throw new HttpError(400, '«Доступно до» не может быть раньше «доступно с»');
      Object.assign(v, { deposit, available_from: from, available_to: to });
    } else Object.assign(v, { deposit: 0, available_from: '', available_to: '' });
    return v;
  }
  app.get('/api/listings', auth, wrap(async (req, res) => {
    const kind = LISTING_KINDS.includes(req.query.kind) ? req.query.kind : 'sale';
    const rows = await q(
      `SELECT l.*, ${authorCols()} FROM listings l JOIN users u ON u.id = l.author_id
       WHERE l.kind = $1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = l.author_id) OR (b.blocker_id = l.author_id AND b.blocked_id = $2))
       ORDER BY (l.status = 'active') DESC, l.created_at DESC LIMIT 500`, [kind, req.user.id]);
    res.json({ listings: rows.map(listingView) });
  }));
  app.get('/api/listings/:id', auth, wrap(async (req, res) => {
    const r = await one(`SELECT l.*, ${authorCols()} FROM listings l JOIN users u ON u.id = l.author_id WHERE l.id = $1`, [req.params.id]);
    if (!r || await safety.blockedEither(req.user.id, r.author_id)) throw new HttpError(404, 'Объявление не найдено. Возможно, автор его снял');
    res.json({ listing: listingView(r) });
  }));
  async function saveImages(list, userId) {
    const out = [];
    for (const img of (Array.isArray(list) ? list : []).slice(0, 5)) out.push(typeof img === 'string' && img.startsWith('/img/') ? img.slice(5) : await saveImage(img, userId));
    return out;
  }
  app.post('/api/listings', auth, wrap(async (req, res) => {
    await safety.assertCanWrite(req);
    const kind = LISTING_KINDS.includes(req.body.kind) ? req.body.kind : 'sale';
    const v = listingInput(req.body, kind);
    const { n } = await one('SELECT count(*)::int AS n FROM listings WHERE author_id = $1 AND created_at > $2', [req.user.id, now() - 864e5]);
    if (n >= 20) throw new HttpError(429, 'За сутки можно разместить до 20 объявлений');
    if (!Array.isArray(req.body.images) || !req.body.images.length) throw new HttpError(400, 'Добавьте хотя бы одно фото вещи');
    const id = newId();
    const cols = { ...v, id, kind, author_id: req.user.id, images: JSON.stringify(await saveImages(req.body.images, req.user.id)), created_at: now(), updated_at: now() };
    const keys = Object.keys(cols);
    await q(`INSERT INTO listings (${keys.join(', ')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(', ')})`, keys.map((k) => cols[k]));
    res.json({ id });
  }));
  app.put('/api/listings/:id', auth, wrap(async (req, res) => {
    await owner('listings', req.params.id, req, 'Объявление');
    const { kind } = await one('SELECT kind FROM listings WHERE id = $1', [req.params.id]);
    const v = listingInput(req.body, kind);
    if (Array.isArray(req.body.images)) {
      if (!req.body.images.length) throw new HttpError(400, 'Оставьте хотя бы одно фото');
      v.images = JSON.stringify(await saveImages(req.body.images, req.user.id));
    }
    v.updated_at = now();
    const keys = Object.keys(v);
    await q(`UPDATE listings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [req.params.id, ...keys.map((k) => v[k])]);
    res.json({ ok: true });
  }));
  // Быстрая смена статуса: «забронировано», «продано», «сдан» — без открытия формы
  app.post('/api/listings/:id/status', auth, wrap(async (req, res) => {
    await owner('listings', req.params.id, req, 'Объявление');
    const { kind } = await one('SELECT kind FROM listings WHERE id = $1', [req.params.id]);
    if (!STATUSES[kind].includes(req.body.status)) throw new HttpError(400, 'Неизвестный статус');
    await q('UPDATE listings SET status = $2, updated_at = $3 WHERE id = $1', [req.params.id, req.body.status, now()]);
    res.json({ ok: true });
  }));
  app.delete('/api/listings/:id', auth, wrap(async (req, res) => {
    await owner('listings', req.params.id, req, 'Объявление');
    await q('DELETE FROM listings WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }));
};
