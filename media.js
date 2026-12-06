// Cosplaygram — видео о создании косплея, каталог музыки, просмотры и хэштеги.
// Видео-публикация — обычный пост с kind = 'video' (лайки, комментарии, сохранения и жалобы — общие),
// здесь: загрузка и выдача файлов, проверка привязки к образу, треки с подтверждёнными правами.
//
// Где лежат файлы: если настроено внешнее хранилище (CLOUDINARY_URL или Supabase, см. storage.js) — там,
// иначе на диске сервера в папке MEDIA_DIR (в docker compose это отдельный том media, он переживает обновления).
const fs = require('fs');
const path = require('path');

const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const AUDIO_TYPES = ['audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/wav'];
const VIDEO_MAX_MB = 100;
const AUDIO_MAX_MB = 15;
const VIDEO_MAX_SEC = 180;
const VIDEOS_PER_DAY = 10;
// Лицензии, которые разрешают использовать трек на платформе с платными тарифами.
// «NC» (только некоммерческое использование) не принимаем: у сайта есть платные подписки
const LICENSES = {
  cc0: { name: 'CC0 1.0 — общественное достояние', attribution: false },
  'cc-by': { name: 'CC BY 4.0 — с указанием автора', attribution: true },
  'cc-by-sa': { name: 'CC BY-SA 4.0 — с указанием автора', attribution: true },
  permission: { name: 'Письменное разрешение правообладателя', attribution: true },
};
// Подсказки, пока своих тегов на сайте мало: общие слова косплея, а не названия брендов
const BASE_TAGS = ['косплей', 'cosplay', 'процесс', 'wip', 'крафт', 'пошив', 'парик', 'грим', 'броня', 'eva', 'реквизит', 'фотосет', 'мастерская', 'своимируками'];

// #теги из подписи и из отдельного поля: буквы, цифры и «_», без «#», в нижнем регистре, не больше 10
function parseTags(...texts) {
  const out = [];
  for (const t of texts) {
    for (const m of String(t || '').matchAll(/#?([\p{L}\p{N}_]{2,30})/gu)) {
      const tag = m[1].toLowerCase();
      if (!out.includes(tag)) out.push(tag);
    }
  }
  return out.slice(0, 10);
}
// Из подписи берём только слова с «#»; из поля «Хэштеги» — все слова
const captionTags = (caption) => [...String(caption || '').matchAll(/#([\p{L}\p{N}_]{2,30})/gu)].map((m) => m[1]).join(' ');

module.exports = function installMedia({ app, express, q, one, auth, admin, wrap, HttpError, newId, now, clean, storage, safeHttpUrl }) {
  const DIR = process.env.MEDIA_DIR || path.join(__dirname, 'data', 'media');
  fs.mkdirSync(DIR, { recursive: true });
  const fileOf = (p) => path.join(DIR, path.basename(p));

  async function saveMedia(buf, mime, ownerId, kind) {
    const id = newId();
    let url = '', file = '';
    if (storage.enabled) {
      try { url = await storage.uploadMedia(id, mime, buf); }
      catch (e) { console.error('Внешнее хранилище недоступно, сохраняю файл на сервере:', e.message); }
    }
    if (!url) {
      file = `${id}.${storage.MEDIA_EXT[mime] || 'bin'}`;
      await fs.promises.writeFile(fileOf(file), buf);
    }
    await q('INSERT INTO media (id, owner_id, kind, mime, size, url, path, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, ownerId, kind, mime, buf.length, url, file, now()]);
    return id;
  }
  async function dropMedia(id) {
    if (!id) return;
    const m = await one('SELECT path FROM media WHERE id = $1', [id]);
    if (!m) return;
    await q('DELETE FROM media WHERE id = $1', [id]);
    if (m.path) await fs.promises.unlink(fileOf(m.path)).catch(() => {});
  }

  // Файл видео или трека — только вошедшим участникам (сайт закрыт для гостей), с перемоткой (Range)
  async function serve(req, res, kind) {
    const sid = /(?:^|;\s*)sid=([a-f0-9]{48})/.exec(req.headers.cookie || '');
    if (!sid || !(await one('SELECT 1 FROM sessions WHERE sid = $1', [sid[1]]))) return res.status(401).end();
    const m = await one('SELECT mime, size, url, path FROM media WHERE id = $1 AND kind = $2', [req.params.id, kind]);
    if (!m) return res.status(404).end();
    if (m.url) { res.setHeader('Cache-Control', 'private, max-age=86400'); return res.redirect(302, m.url); }
    const file = fileOf(m.path);
    let size;
    try { size = (await fs.promises.stat(file)).size; } catch { return res.status(404).end(); }
    res.setHeader('Content-Type', m.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      const start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      const end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      if (start >= size || start > end) { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.setHeader('Content-Length', size);
    fs.createReadStream(file).pipe(res);
  }
  app.get('/video/:id', wrap((req, res) => serve(req, res, 'video')));
  app.get('/track/:id', wrap((req, res) => serve(req, res, 'track')));

  // ---------- загрузка видео ----------
  // Сначала файл (POST /api/videos, тело — сам ролик), потом публикация (POST /api/posts с kind = 'video')
  app.post('/api/videos', auth, express.raw({ type: VIDEO_TYPES, limit: `${VIDEO_MAX_MB}mb` }), wrap(async (req, res) => {
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!VIDEO_TYPES.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length)
      throw new HttpError(400, 'Видео должно быть в формате MP4, WEBM или MOV');
    const { n } = await one("SELECT count(*)::int AS n FROM media WHERE owner_id = $1 AND kind = 'video' AND created_at > $2", [req.user.id, now() - 864e5]);
    if (n >= VIDEOS_PER_DAY) throw new HttpError(429, `За сутки можно загрузить до ${VIDEOS_PER_DAY} видео. Попробуйте завтра`);
    res.json({ id: await saveMedia(req.body, mime, req.user.id, 'video') });
  }));
  // слишком большой файл — понятное сообщение вместо технической ошибки
  app.use('/api/videos', (err, _req, _res, next) => next(err?.type === 'entity.too.large'
    ? new HttpError(413, `Видео больше ${VIDEO_MAX_MB} МБ. Сократите ролик или сохраните его в меньшем качестве`) : err));

  // Проверка полей видео-публикации. Возвращает, что записать в пост; образ — только свой пост-костюм
  async function videoInput(req) {
    const b = req.body;
    const v = await one("SELECT id FROM media WHERE id = $1 AND kind = 'video' AND owner_id = $2", [String(b.videoId || ''), req.user.id]);
    if (!v) throw new HttpError(400, 'Сначала загрузите видео');
    if (await one('SELECT 1 FROM posts WHERE video_id = $1', [v.id])) throw new HttpError(400, 'Это видео уже опубликовано');
    const duration = Math.round(Number(b.duration) * 10) / 10;
    if (!(duration > 0)) throw new HttpError(400, 'Не удалось определить длину видео');
    if (duration > VIDEO_MAX_SEC + 1) throw new HttpError(400, `Видео длиннее ${VIDEO_MAX_SEC / 60} минут. Сократите его`);
    let look = null;
    if (b.lookId) {
      look = await one("SELECT id, character, fandom, source, char_id FROM posts WHERE id = $1 AND author_id = $2 AND kind = 'costume'", [String(b.lookId), req.user.id]);
      if (!look) throw new HttpError(400, 'Образ не найден среди ваших публикаций');
    }
    let trackId = '';
    if (b.trackId) {
      const t = await one('SELECT id FROM tracks WHERE id = $1 AND active = TRUE', [String(b.trackId)]);
      if (!t) throw new HttpError(400, 'Этот трек больше недоступен. Выберите другой');
      trackId = t.id;
    }
    return { videoId: v.id, duration, sound: b.sound !== false && b.sound !== 'false', look, trackId };
  }

  // Подробности для карточек: трек и ссылка на файл; просмотры считаются в loadPosts
  async function tracksFor(ids) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return {};
    const rows = await q('SELECT * FROM tracks WHERE id = ANY($1)', [list]);
    return Object.fromEntries(rows.map((t) => [t.id, trackView(t)]));
  }
  const trackView = (t) => ({ id: t.id, title: t.title, artist: t.artist, license: t.license, licenseName: LICENSES[t.license]?.name || t.license,
    attribution: !!LICENSES[t.license]?.attribution, licenseUrl: t.license_url, sourceUrl: t.source_url, duration: t.duration, url: `/track/${t.media_id}`, active: t.active });

  // Просмотр видео: один на человека, автор себе не засчитывает
  app.post('/api/posts/:id/view', auth, wrap(async (req, res) => {
    const p = await one('SELECT author_id FROM posts WHERE id = $1', [req.params.id]);
    if (!p) throw new HttpError(404, 'Публикация не найдена');
    if (p.author_id !== req.user.id) await q('INSERT INTO post_views (post_id, user_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [req.params.id, req.user.id, now()]);
    const { n } = await one('SELECT count(*)::int AS n FROM post_views WHERE post_id = $1', [req.params.id]);
    res.json({ views: n });
  }));

  // Популярные теги для подсказок: самые частые на сайте, дополненные общими словами косплея
  app.get('/api/tags', auth, wrap(async (_req, res) => {
    const rows = await q("SELECT tags FROM posts WHERE tags <> '[]' ORDER BY created_at DESC LIMIT 2000");
    const count = {};
    for (const r of rows) { try { for (const t of JSON.parse(r.tags)) count[t] = (count[t] || 0) + 1; } catch {} }
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([tag, n]) => ({ tag, n }));
    for (const tag of BASE_TAGS) if (top.length < 20 && !top.some((x) => x.tag === tag)) top.push({ tag, n: count[tag] || 0 });
    res.json({ tags: top });
  }));

  // Свои образы (посты-костюмы) — к ним можно привязать видео
  app.get('/api/me/looks', auth, wrap(async (req, res) => {
    const rows = await q(
      `SELECT p.id, p.character, p.fandom, p.created_at, pi.image_id FROM posts p LEFT JOIN post_images pi ON pi.post_id = p.id AND pi.idx = 0
       WHERE p.author_id = $1 AND p.kind = 'costume' ORDER BY p.created_at DESC LIMIT 100`, [req.user.id]);
    res.json({ looks: rows.map((r) => ({ id: r.id, character: r.character, fandom: r.fandom, createdAt: r.created_at, image: r.image_id ? (r.image_id.startsWith('/') ? r.image_id : `/img/${r.image_id}`) : null })) });
  }));

  // ---------- каталог музыки ----------
  app.get('/api/tracks', auth, wrap(async (_req, res) => {
    res.json({ tracks: (await q('SELECT * FROM tracks WHERE active = TRUE ORDER BY created_at DESC')).map(trackView), licenses: LICENSES });
  }));
  app.get('/api/admin/tracks', auth, admin, wrap(async (_req, res) => {
    const rows = await q(`SELECT t.*, (SELECT count(*)::int FROM posts p WHERE p.track_id = t.id) AS uses FROM tracks t ORDER BY t.created_at DESC`);
    res.json({ tracks: rows.map((t) => ({ ...trackView(t), permission: t.permission, uses: t.uses })), licenses: LICENSES });
  }));
  // Модератор добавляет трек только с доказательством прав: лицензия, ссылка на источник,
  // для разрешения правообладателя — текст или номер письма-разрешения
  app.post('/api/admin/tracks', auth, admin, wrap(async (req, res) => {
    const b = req.body;
    const title = clean(b.title, 120), artist = clean(b.artist, 120);
    if (!title || !artist) throw new HttpError(400, 'Укажите название трека и исполнителя');
    if (!LICENSES[b.license]) throw new HttpError(400, 'Выберите лицензию из списка. Треки «только для некоммерческого использования» не подходят');
    const sourceUrl = safeHttpUrl(b.sourceUrl);
    if (!sourceUrl) throw new HttpError(400, 'Укажите ссылку на страницу трека у автора или на площадке с лицензией');
    const licenseUrl = b.licenseUrl ? safeHttpUrl(b.licenseUrl) : '';
    const permission = clean(b.permission, 1000);
    if (b.license === 'permission' && permission.length < 10) throw new HttpError(400, 'Опишите разрешение правообладателя: кто дал, когда, где хранится письмо');
    const m = /^data:(audio\/(?:mpeg|ogg|mp4|wav))(?:;[^;,]*)*;base64,([A-Za-z0-9+/=]+)$/.exec(b.audio || '');
    if (!m) throw new HttpError(400, 'Загрузите файл MP3, OGG, M4A или WAV');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > AUDIO_MAX_MB * 1024 * 1024) throw new HttpError(400, `Файл больше ${AUDIO_MAX_MB} МБ`);
    const mediaId = await saveMedia(buf, m[1], req.user.id, 'track');
    const id = newId();
    await q(`INSERT INTO tracks (id, title, artist, license, license_url, source_url, permission, media_id, duration, added_by, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, title, artist, b.license, licenseUrl, sourceUrl, permission, mediaId, Math.max(0, Math.min(3600, Number(b.duration) || 0)), req.user.id, now()]);
    res.json({ track: trackView(await one('SELECT * FROM tracks WHERE id = $1', [id])) });
  }));
  // Скрыть трек из каталога (например, если права отозваны). Уже опубликованные видео трек больше не играют
  app.post('/api/admin/tracks/:id/active', auth, admin, wrap(async (req, res) => {
    const r = await q('UPDATE tracks SET active = $2 WHERE id = $1 RETURNING *', [req.params.id, !!req.body.active]);
    if (!r.length) throw new HttpError(404, 'Трек не найден');
    res.json({ track: trackView(r[0]) });
  }));

  // Загруженные, но так и не опубликованные видео удаляются через сутки
  async function cleanup() {
    const rows = await q(`SELECT id FROM media m WHERE kind = 'video' AND created_at < $1
      AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.video_id = m.id) LIMIT 50`, [now() - 864e5]).catch(() => []);
    for (const r of rows) await dropMedia(r.id).catch(() => {});
  }
  setTimeout(cleanup, 60e3).unref?.();
  setInterval(cleanup, 6 * 3600e3).unref?.();

  return { videoInput, dropMedia, tracksFor, parseTags, captionTags, VIDEO_MAX_MB, VIDEO_MAX_SEC };
};
module.exports.parseTags = parseTags;
