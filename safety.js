// Безопасность сообщества Cosplaygram (сайт для людей от 14 лет):
// блокировки, кто может писать и комментировать, кто видит профиль, «без звука»,
// жалобы с категориями и приоритетом, временные ограничения, журнал модераторов, обжалование, сеансы.
// Все проверки — на сервере: интерфейс только показывает их результат.
const { sidOf, parseJson } = require('./util');

const REPORT_CATS = {
  abuse: 'Оскорбления и травля',
  spam: 'Спам и нежелательные сообщения',
  threat: 'Угрозы или преследование',
  personal: 'Раскрытие или выпрашивание личных данных',
  inappropriate: 'Неподходящий контент',
  copyright: 'Нарушение авторских прав',
  other: 'Другое',
};
// Угрозы, преследование и личные данные модераторы видят первыми
const PRIORITY = { threat: 2, personal: 2, abuse: 1 };
const DURATIONS = { hour: 3600e3, day: 24 * 3600e3, week: 7 * 24 * 3600e3 };
const DM_POLICIES = ['mutual', 'followers', 'none'];
const COMMENT_POLICIES = ['all', 'friends', 'none'];
const VISIBILITY = ['all', 'members', 'friends'];
const OUTCOMES = ['removed', 'restricted', 'no_violation'];
const TARGETS = ['post', 'comment', 'thread', 'reply', 'message', 'dm', 'user', 'event'];
const KEEP_DAYS = 180; // закрытые жалобы и журнал модераторов храним полгода

// «Chrome, Android» — только браузер и система, без версий и других данных устройства
function agentLabel(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /YaBrowser/.test(ua) ? 'Яндекс Браузер' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Браузер';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b}, ${os}` : b;
}
// «через 3 ч 20 мин» — без часовых поясов
function waitText(ms) {
  const m = Math.max(1, Math.ceil(ms / 60e3));
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d >= 1) return `${d} дн${h % 24 ? ` ${h % 24} ч` : ''}`;
  return `${h} ч${m % 60 ? ` ${m % 60} мин` : ''}`;
}

module.exports = function installSafety(ctx) {
  const { app, q, one, auth, admin, wrap, HttpError, newId, now, clean, userView, userCols, authorCols, tooMany, remember, removePost } = ctx;

  // ---------- проверки ----------
  const blockedEither = async (a, b) => !!(a && b && await one(
    'SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b]));
  // взаимная подписка
  const friends = async (a, b) => (await one('SELECT count(*)::int AS n FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [a, b])).n === 2;
  const muted = async (userId, targetId) => !!(await one('SELECT 1 FROM mutes WHERE user_id = $1 AND target_id = $2', [userId, targetId]));
  // id тех, кого человек заблокировал: их сообщения и работы ему не показываются
  const blockedIds = async (me) => (me ? (await q('SELECT blocked_id FROM blocks WHERE blocker_id = $1', [me])).map((r) => r.blocked_id) : []);

  const activeRestriction = (userId) => one(
    'SELECT id, until, category FROM restrictions WHERE user_id = $1 AND until > $2 AND lifted_at IS NULL ORDER BY until DESC LIMIT 1', [userId, now()]);
  // Перед любой публикацией: ограниченный модератором участник временно не может писать
  async function assertCanWrite(req) {
    const r = await activeRestriction(req.user.id);
    if (r) throw new HttpError(403, `Модератор временно ограничил вам возможность писать (${REPORT_CATS[r.category] || REPORT_CATS.other}). Писать снова можно будет через ${waitText(r.until - now())}. Обжаловать решение можно в настройках, раздел «Безопасность».`);
  }

  // Кто может писать в личку — как в Instagram. Возвращает:
  //   'ok'      — сообщение придёт в «Чаты» (получатель принимает сообщения от отправителя);
  //   'request' — придёт в «Запросы»: до принятия можно отправить одно текстовое сообщение;
  //   'hide'    — получатель заблокировал отправителя: сообщение остаётся у отправителя и не доходит (о блокировке не сообщаем).
  // Иначе — понятная ошибка. recipient: { id, username, dm_policy, dm_requests, orders_open }
  const accept = (user, other) => q('INSERT INTO dm_accepted (user_id, other_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [user, other, now()]);
  async function dmAccess(sender, recipient) {
    // всё, от чего зависит ответ, — одним запросом: эту проверку делает каждое открытие и опрос переписки
    const is = await one(
      `SELECT EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2) AS blocked,
              EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked_me,
              EXISTS (SELECT 1 FROM dm_accepted WHERE user_id = $2 AND other_id = $1) AS accepted,
              EXISTS (SELECT 1 FROM orders WHERE (master_id = $1 AND client_id = $2) OR (master_id = $2 AND client_id = $1)) AS ordered,
              EXISTS (SELECT 1 FROM follows WHERE follower_id = $1 AND followee_id = $2) AS follows,
              EXISTS (SELECT 1 FROM follows WHERE follower_id = $2 AND followee_id = $1) AS followed,
              EXISTS (SELECT 1 FROM dms WHERE from_id = $1 AND to_id = $2 AND hidden = FALSE AND deleted_at IS NULL) AS asked`, [sender.id, recipient.id]);
    if (is.blocked) throw new HttpError(403, 'Вы заблокировали этого человека. Разблокируйте его в настройках, чтобы написать.');
    if (is.blocked_me) return 'hide';
    if (is.accepted || is.ordered) return 'ok';
    const policy = DM_POLICIES.includes(recipient.dm_policy) ? recipient.dm_policy : 'mutual';
    if (is.follows && (policy === 'followers' || (policy === 'mutual' && is.followed))) return 'ok';
    if (policy === 'none' || recipient.dm_requests === false) {
      // мастеру, который принимает заказы, можно написать после заявки — подсказываем этот путь
      const viaOrder = recipient.orders_open ? ' Мастеру можно оставить заявку кнопкой «Заказать» в профиле — после неё переписка откроется.' : '';
      throw new HttpError(403, 'Этот участник сейчас не принимает новые личные сообщения.' + viaOrder);
    }
    if (is.asked) throw new HttpError(403, `Запрос отправлен. Писать дальше можно будет, когда @${recipient.username || 'участник'} его примет.`);
    return 'request';
  }
  // Переписки, начатые до запросов, остаются в «Чатах» у обоих (один раз, пока таблица пустая)
  (async () => {
    if (await one('SELECT 1 FROM dm_accepted LIMIT 1')) return;
    await q(`INSERT INTO dm_accepted (user_id, other_id, created_at)
      SELECT DISTINCT to_id, from_id, $1::double precision FROM dms WHERE hidden = FALSE
      UNION SELECT DISTINCT from_id, to_id, $1::double precision FROM dms ON CONFLICT DO NOTHING`, [now()]);
  })().catch((e) => console.error('Запросы на переписку:', e.message));
  // Комментарии к работам: блокировка и настройка автора. Текст один и тот же — по нему не понять, что вас заблокировали
  async function assertCanComment(userId, author) {
    if (userId === author.id) return;
    const policy = COMMENT_POLICIES.includes(author.comment_policy) ? author.comment_policy : 'all';
    const no = new HttpError(403, 'Автор ограничил комментарии к своим работам.');
    if (await blockedEither(userId, author.id)) throw no;
    if (policy === 'none' || (policy === 'friends' && !(await friends(userId, author.id)))) throw no;
  }
  // Кто видит профиль и работы
  async function canView(viewer, owner) {
    if (!owner) return false;
    if (viewer && (viewer.id === owner.id || ['admin', 'dev'].includes(viewer.role))) return true;
    const v = VISIBILITY.includes(owner.visibility) ? owner.visibility : 'all';
    if (v === 'all') return true;
    if (!viewer) return false;
    if (v === 'members') return true;
    return friends(viewer.id, owner.id);
  }
  // Условие для SQL с публикациями (u — автор): видимость профиля автора и блокировки зрителя.
  // meParam — номер параметра с id зрителя ('' для гостя)
  const visibleSql = (meParam, admin = false) => (admin ? 'TRUE' : `(
    (u.visibility = 'all' OR u.id = $${meParam} OR ($${meParam} <> '' AND u.visibility = 'members')
      OR (u.visibility = 'friends' AND EXISTS (SELECT 1 FROM follows fa JOIN follows fb ON fb.follower_id = fa.followee_id AND fb.followee_id = fa.follower_id
        WHERE fa.follower_id = $${meParam} AND fa.followee_id = u.id)))
    AND NOT EXISTS (SELECT 1 FROM blocks bk WHERE bk.blocker_id = $${meParam} AND bk.blocked_id = u.id))`);

  // Уведомления о безопасности аккаунта и итогах жалоб — от имени Cosplaygram (actor = сам человек), их нельзя выключить
  async function systemNote(userId, type, extra = '') {
    await q('INSERT INTO notifications (id, user_id, actor_id, type, post_id, thread_id, created_at) VALUES ($1,$2,$2,$3,$4,NULL,$5)',
      [newId(), userId, type, extra || null, now()]);
  }

  // Приватные поля своего профиля (видит только сам человек)
  const PRIVATE_COLS = 'u.city, u.dm_policy, u.dm_requests, u.comment_policy, u.visibility, u.city_visible';
  async function privateView(id, row) {
    const r = row || await one(`SELECT ${PRIVATE_COLS} FROM users u WHERE u.id = $1`, [id]);
    const rs = await activeRestriction(id);
    return {
      city: r.city, cityVisible: r.city_visible !== false, dmPolicy: r.dm_policy, dmRequests: r.dm_requests === false ? 'off' : 'on', commentPolicy: r.comment_policy, visibility: r.visibility,
      restriction: rs ? { until: rs.until, category: rs.category, label: REPORT_CATS[rs.category] || REPORT_CATS.other } : null,
    };
  }

  // Новый профиль: безопасные настройки по умолчанию — профиль видят только участники (не гости
  // и не поисковики), город скрыт, писать могут взаимные подписчики. Всё можно открыть в настройках.
  async function initPrivacy(id, body = {}) {
    const vis = VISIBILITY.includes(body.visibility) ? body.visibility : 'members';
    const yes = (v) => v === true || v === 'on' || v === '1' || v === 1;
    await q("UPDATE users SET visibility = $2, city_visible = $3, dm_policy = 'mutual', comment_policy = 'all' WHERE id = $1", [id, vis, yes(body.cityVisible)]);
  }

  // ---------- блокировки ----------
  const findUser = async (username) => {
    const u = await one('SELECT id, username, role FROM users WHERE username = $1', [String(username || '').toLowerCase()]);
    if (!u) throw new HttpError(404, 'Участник не найден');
    return u;
  };
  app.get('/api/blocks', auth, wrap(async (req, res) => {
    const rows = await q(`SELECT ${userCols}, b.created_at AS blocked_at FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`, [req.user.id]);
    res.json({ users: rows.map((r) => ({ ...userView(r), blockedAt: r.blocked_at })) });
  }));
  // Блокировка: взаимные подписки снимаются, новые сообщения, комментарии и подписки от человека не проходят,
  // его сообщения в общих чатах, на форуме и в комментариях вам не показываются. Он об этом не узнаёт.
  app.post('/api/users/:username/block', auth, wrap(async (req, res) => {
    const u = await findUser(req.params.username);
    if (u.id === req.user.id) throw new HttpError(400, 'Нельзя заблокировать себя');
    await q('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, u.id, now()]);
    await q('DELETE FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [req.user.id, u.id]);
    await q("DELETE FROM notifications WHERE user_id = $1 AND actor_id = $2", [req.user.id, u.id]);
    res.json({ blocked: true });
  }));
  app.delete('/api/users/:username/block', auth, wrap(async (req, res) => {
    const u = await findUser(req.params.username);
    await q('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.user.id, u.id]);
    res.json({ blocked: false });
  }));

  // ---------- без звука ----------
  app.get('/api/mutes', auth, wrap(async (req, res) => {
    const rows = await q(`SELECT ${userCols} FROM mutes m JOIN users u ON u.id = m.target_id WHERE m.user_id = $1 ORDER BY m.created_at DESC`, [req.user.id]);
    res.json({ users: rows.map((r) => userView(r)) });
  }));
  app.post('/api/users/:username/mute', auth, wrap(async (req, res) => {
    const u = await findUser(req.params.username);
    if (u.id === req.user.id) throw new HttpError(400, 'Нельзя отключить уведомления от себя');
    await q('INSERT INTO mutes (user_id, target_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, u.id, now()]);
    res.json({ muted: true });
  }));
  app.delete('/api/users/:username/mute', auth, wrap(async (req, res) => {
    const u = await findUser(req.params.username);
    await q('DELETE FROM mutes WHERE user_id = $1 AND target_id = $2', [req.user.id, u.id]);
    res.json({ muted: false });
  }));

  // ---------- приватность ----------
  app.post('/api/me/privacy', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const cur = await one('SELECT dm_policy, dm_requests, comment_policy, visibility, city_visible FROM users WHERE id = $1', [req.user.id]);
    const pick = (v, list, def) => (v === undefined ? def : list.includes(v) ? v : (() => { throw new HttpError(400, 'Неизвестное значение настройки'); })());
    await q('UPDATE users SET dm_policy = $2, comment_policy = $3, visibility = $4, city_visible = $5, dm_requests = $6 WHERE id = $1', [
      req.user.id, pick(b.dmPolicy, DM_POLICIES, cur.dm_policy), pick(b.commentPolicy, COMMENT_POLICIES, cur.comment_policy),
      pick(b.visibility, VISIBILITY, cur.visibility), 'cityVisible' in b ? !!b.cityVisible : cur.city_visible,
      pick(b.dmRequests, ['on', 'off'], cur.dm_requests === false ? 'off' : 'on') === 'on',
    ]);
    res.json({ privacy: await privateView(req.user.id) });
  }));

  // ---------- жалобы ----------
  // Снимок того, на что жалуются: текст, автор, место и время. Хранится в жалобе, чтобы модератор
  // увидел содержимое, даже если его потом удалят. Пожаловаться на личное сообщение может только участник диалога.
  async function snapshotOf(type, id, me) {
    const pick = async (sql) => one(sql, [id]);
    let r;
    switch (type) {
      case 'message': r = await pick("SELECT author_id AS uid, text, voice_id, room AS place, created_at AS at FROM messages WHERE id = $1"); if (r) r.place = 'Чат: ' + r.place; break;
      case 'dm': {
        r = await pick('SELECT from_id AS uid, to_id, text, voice_id, story_id, created_at AS at FROM dms WHERE id = $1');
        if (r && r.to_id !== me && r.uid !== me) throw new HttpError(403, 'Это не ваш диалог');
        if (r) r.place = 'Личные сообщения';
        break;
      }
      case 'comment': r = await pick("SELECT author_id AS uid, text, post_id AS ref, created_at AS at FROM comments WHERE id = $1"); if (r) r.place = 'Комментарий к работе'; break;
      case 'post': r = await pick("SELECT author_id AS uid, concat_ws(' — ', character, caption) AS text, id AS ref, created_at AS at FROM posts WHERE id = $1"); if (r) r.place = 'Публикация'; break;
      case 'thread': r = await pick("SELECT author_id AS uid, concat_ws(E'\\n', title, body) AS text, id AS ref, created_at AS at FROM threads WHERE id = $1"); if (r) r.place = 'Тема форума'; break;
      case 'reply': r = await pick("SELECT author_id AS uid, text, thread_id AS ref, created_at AS at FROM replies WHERE id = $1"); if (r) r.place = 'Ответ на форуме'; break;
      case 'user': r = await pick("SELECT id AS uid, concat_ws(E'\\n', name, specialty, bio) AS text, created_at AS at FROM users WHERE id = $1"); if (r) r.place = 'Профиль'; break;
      case 'event': r = await pick("SELECT author_id AS uid, concat_ws(E'\\n', title, note) AS text, id AS ref, created_at AS at FROM events WHERE id = $1"); if (r) r.place = 'Мероприятие'; break;
      case 'story': r = await pick('SELECT author_id AS uid, image_id AS ref, created_at AS at FROM stories WHERE id = $1'); if (r) r.place = 'История'; break;
      case 'listing': r = await pick("SELECT author_id AS uid, concat_ws(E'\\n', title, description) AS text, id AS ref, images, created_at AS at FROM listings WHERE id = $1"); if (r) r.place = 'Объявление'; break;
      case 'place': r = await pick("SELECT author_id AS uid, concat_ws(E'\\n', name, description) AS text, id AS ref, photos, image_id, created_at AS at FROM places WHERE id = $1"); if (r) r.place = 'Локация'; break;
      default: r = null;
    }
    if (!r) throw new HttpError(404, 'Не нашли, на что жалоба. Возможно, это уже удалили.');
    // голосовое: в жалобе — ссылка на запись, модератор может её прослушать
    return { uid: r.uid, text: String(r.text || (r.voice_id ? 'Голосовое сообщение' : r.story_id ? 'История без текста' : '')).slice(0, 2000), voice: r.voice_id || '', place: r.place, ref: r.ref || '', at: r.at };
  }
  app.post('/api/reports', auth, wrap(async (req, res) => {
    const type = TARGETS.includes(req.body.type) ? req.body.type : null;
    const targetId = clean(req.body.id, 40);
    if (!type || !targetId) throw new HttpError(400, 'Не указано, на что жалоба');
    const category = REPORT_CATS[req.body.category] ? req.body.category : 'other';
    const comment = clean(req.body.comment ?? req.body.reason, 500);
    const snap = await snapshotOf(type, targetId, req.user.id);
    if (snap.uid === req.user.id) throw new HttpError(400, 'Это ваше собственное сообщение');
    // Повторная жалоба на то же самое не создаёт дубликат
    const dup = await one('SELECT id, priority FROM reports WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND resolved = FALSE', [req.user.id, type, targetId]);
    if (dup) return res.json({ ok: true, id: dup.id, already: true, priority: dup.priority > 1 });
    const key = 'rep:' + req.user.id;
    if (tooMany(key, 20, 3600e3)) throw new HttpError(429, 'Слишком много жалоб за час. Если вам угрожают, заблокируйте человека — он больше не сможет вам писать.');
    remember(key);
    const id = newId();
    await q(`INSERT INTO reports (id, reporter_id, target_type, target_id, reason, created_at, category, priority, snapshot, target_user_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, req.user.id, type, targetId, comment, now(), category, PRIORITY[category] || 0, JSON.stringify(snap), snap.uid]);
    res.json({ ok: true, id, priority: !!PRIORITY[category] && PRIORITY[category] > 1 });
  }));
  // Свои жалобы: статус и итог (без подробностей о другом человеке)
  app.get('/api/me/reports', auth, wrap(async (req, res) => {
    const rows = await q("SELECT id, target_type, category, resolved, outcome, created_at, resolved_at FROM reports WHERE reporter_id = $1 AND target_type <> 'photo' ORDER BY created_at DESC LIMIT 50", [req.user.id]);
    res.json({ reports: rows.map((r) => ({ id: r.id, type: r.target_type, category: r.category, label: REPORT_CATS[r.category] || REPORT_CATS.other,
      status: r.resolved ? 'done' : 'open', outcome: r.outcome, createdAt: r.created_at, resolvedAt: r.resolved_at })) });
  }));

  // ---------- модерация ----------
  const logAction = async (modId, action, { userId = null, type = '', id = '', category = 'other', snapshot = '' } = {}) => {
    const logId = newId();
    await q('INSERT INTO mod_log (id, mod_id, action, target_user_id, target_type, target_id, category, snapshot, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [logId, modId, action, userId, type, id, REPORT_CATS[category] ? category : 'other', snapshot ? JSON.stringify(snapshot) : '', now()]);
    return logId;
  };
  // Очередь: сначала приоритетные (угрозы, преследование, личные данные), затем по времени.
  // Кто пожаловался, модератор не видит — только содержимое, автора, место и время.
  app.get('/api/admin/reports', auth, admin, wrap(async (_req, res) => {
    const rows = await q(`SELECT r.*, ${authorCols} FROM reports r LEFT JOIN users u ON u.id = r.target_user_id
       WHERE r.resolved = FALSE ORDER BY r.priority DESC, r.created_at ASC LIMIT 200`);
    const stats = await one(`SELECT (SELECT count(*)::int FROM users WHERE demo = FALSE) AS users, (SELECT count(*)::int FROM posts) AS posts,
      (SELECT count(*)::int FROM threads) AS threads, (SELECT count(*)::int FROM messages) AS messages,
      (SELECT count(*)::int FROM appeals WHERE status = 'open') AS appeals`);
    res.json({
      stats, categories: REPORT_CATS,
      reports: rows.map((r) => ({ id: r.id, type: r.target_type, targetId: r.target_id, category: r.category, label: REPORT_CATS[r.category] || '', priority: r.priority,
        comment: r.reason, contact: r.contact, createdAt: r.created_at, snapshot: parseJson(r.snapshot, null), author: r.target_user_id ? userView(r, 'a_') : null })),
    });
  }));
  // Итог жалобы: removed — удалено, restricted — автор ограничен, no_violation — нарушений нет.
  // Все одинаковые открытые жалобы на то же самое закрываются вместе; пожаловавшиеся получают уведомление.
  app.post('/api/admin/reports/:id/resolve', auth, admin, wrap(async (req, res) => {
    const r = await one('SELECT * FROM reports WHERE id = $1', [req.params.id]);
    if (!r) throw new HttpError(404, 'Жалоба не найдена');
    const outcome = OUTCOMES.includes(req.body.outcome) ? req.body.outcome : 'no_violation';
    const same = await q('UPDATE reports SET resolved = TRUE, outcome = $3, resolved_at = $4 WHERE target_type = $1 AND target_id = $2 AND resolved = FALSE RETURNING reporter_id',
      [r.target_type, r.target_id, outcome, now()]);
    if (!same.length) await q('UPDATE reports SET resolved = TRUE, outcome = $2, resolved_at = $3 WHERE id = $1', [r.id, outcome, now()]);
    for (const x of new Set(same.map((s) => s.reporter_id).filter(Boolean))) await systemNote(x, 'report_done');
    await logAction(req.user.id, 'resolve_report', { userId: r.target_user_id, type: r.target_type, id: r.target_id, category: r.category });
    res.json({ ok: true, outcome });
  }));
  // фото удалённой записи тоже удаляются: по старой ссылке их не открыть
  const dropImages = (ids) => q('DELETE FROM images WHERE id = ANY($1)', [[...new Set(ids.filter((x) => x && !String(x).startsWith('/')))]]);
  // Удаление чужого содержимого модератором (снимок сохраняется в журнале для обжалования)
  app.post('/api/admin/remove', auth, admin, wrap(async (req, res) => {
    const type = req.body.type, id = clean(req.body.id, 40);
    const category = REPORT_CATS[req.body.category] ? req.body.category : 'other';
    const snap = await snapshotOf(type, id, req.user.id).catch((e) => { if (type === 'dm') return null; throw e; });
    if (!snap) throw new HttpError(400, 'Личные сообщения модераторы не удаляют — только по жалобе участника диалога');
    const t = now();
    if (type === 'message') await q("UPDATE messages SET text = '', deleted_at = $2, deleted_by = 'mod' WHERE id = $1", [id, t]);
    else if (type === 'comment') await q('DELETE FROM comments WHERE id = $1', [id]);
    else if (type === 'post') await removePost(id);
    else if (type === 'thread') await q('DELETE FROM threads WHERE id = $1', [id]);
    else if (type === 'reply') await q('DELETE FROM replies WHERE id = $1', [id]);
    else if (type === 'event') await q('DELETE FROM events WHERE id = $1', [id]);
    else if (type === 'story') { await q('DELETE FROM stories WHERE id = $1', [id]); await dropImages([snap.ref]); }
    else if (type === 'listing') { const r = await one('DELETE FROM listings WHERE id = $1 RETURNING images', [id]); await dropImages(parseJson(r?.images, [])); }
    else if (type === 'place') { const r = await one('DELETE FROM places WHERE id = $1 RETURNING photos, image_id', [id]); await dropImages([r?.image_id, ...parseJson(r?.photos, []).map((x) => x.id)]); }
    else throw new HttpError(400, 'Это нельзя удалить отсюда');
    if (type === 'message') await q('DELETE FROM msg_reactions WHERE msg_id = $1', [id]);
    await logAction(req.user.id, 'remove', { userId: snap.uid, type, id, category, snapshot: snap });
    if (snap.uid && snap.uid !== req.user.id) await systemNote(snap.uid, 'mod_removed');
    res.json({ ok: true });
  }));
  // Временный запрет писать: час, день или неделя
  app.post('/api/admin/restrict', auth, admin, wrap(async (req, res) => {
    const u = await one('SELECT id, role FROM users WHERE id = $1', [clean(req.body.userId, 40)]);
    if (!u) throw new HttpError(404, 'Участник не найден');
    if (u.id === req.user.id) throw new HttpError(400, 'Себя ограничить нельзя');
    if (['admin', 'dev'].includes(u.role)) throw new HttpError(403, 'Модераторов и разработчиков ограничить нельзя');
    const ms = DURATIONS[req.body.duration];
    if (!ms) throw new HttpError(400, 'Выберите срок: час, день или неделя');
    const category = REPORT_CATS[req.body.category] ? req.body.category : 'other';
    const id = newId();
    await q('INSERT INTO restrictions (id, user_id, until, category, by_id, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, u.id, now() + ms, category, req.user.id, now()]);
    await logAction(req.user.id, 'restrict', { userId: u.id, type: 'restriction', id, category });
    await systemNote(u.id, 'mod_restricted');
    res.json({ ok: true, until: now() + ms });
  }));
  app.post('/api/admin/restrictions/:id/lift', auth, admin, wrap(async (req, res) => {
    const r = await one('UPDATE restrictions SET lifted_at = $2 WHERE id = $1 AND lifted_at IS NULL RETURNING user_id, category', [req.params.id, now()]);
    if (!r) throw new HttpError(404, 'Ограничение не найдено или уже снято');
    await logAction(req.user.id, 'lift', { userId: r.user_id, type: 'restriction', id: req.params.id, category: r.category });
    res.json({ ok: true });
  }));
  // Журнал: последние действия модераторов (без снимков содержимого)
  app.get('/api/admin/log', auth, admin, wrap(async (_req, res) => {
    const rows = await q(`SELECT l.id, l.action, l.target_type, l.category, l.created_at, m.username AS mod, t.username AS target
      FROM mod_log l LEFT JOIN users m ON m.id = l.mod_id LEFT JOIN users t ON t.id = l.target_user_id ORDER BY l.created_at DESC LIMIT 200`);
    res.json({ log: rows.map((r) => ({ id: r.id, action: r.action, type: r.target_type, category: REPORT_CATS[r.category] || '', createdAt: r.created_at, mod: r.mod, target: r.target })) });
  }));

  // ---------- обжалование ----------
  // Свои меры: удалённое модератором и ограничения — с кнопкой «Обжаловать»
  app.get('/api/me/moderation', auth, wrap(async (req, res) => {
    const rows = await q(`SELECT l.id, l.action, l.target_type, l.category, l.created_at, r.until, r.lifted_at, a.status AS appeal
      FROM mod_log l LEFT JOIN restrictions r ON l.action = 'restrict' AND r.id = l.target_id LEFT JOIN appeals a ON a.log_id = l.id
      WHERE l.target_user_id = $1 AND l.action IN ('remove', 'restrict') ORDER BY l.created_at DESC LIMIT 50`, [req.user.id]);
    res.json({ items: rows.map((r) => ({ id: r.id, action: r.action, type: r.target_type, label: REPORT_CATS[r.category] || REPORT_CATS.other, createdAt: r.created_at,
      until: r.until || null, active: r.action === 'restrict' && !r.lifted_at && r.until > now(), appeal: r.appeal || '' })) });
  }));
  app.post('/api/appeals', auth, wrap(async (req, res) => {
    const l = await one("SELECT id FROM mod_log WHERE id = $1 AND target_user_id = $2 AND action IN ('remove', 'restrict')", [clean(req.body.logId, 40), req.user.id]);
    if (!l) throw new HttpError(404, 'Решение не найдено');
    const text = clean(req.body.text, 1000);
    if (text.length < 10) throw new HttpError(400, 'Опишите в паре предложений, почему решение стоит пересмотреть');
    if (await one('SELECT 1 FROM appeals WHERE log_id = $1', [l.id])) throw new HttpError(409, 'Вы уже обжаловали это решение. Модератор его рассмотрит.');
    await q('INSERT INTO appeals (id, user_id, log_id, text, created_at) VALUES ($1,$2,$3,$4,$5)', [newId(), req.user.id, l.id, text, now()]);
    res.json({ ok: true });
  }));
  app.get('/api/admin/appeals', auth, admin, wrap(async (_req, res) => {
    const rows = await q(`SELECT a.id, a.text, a.created_at, l.action, l.target_type, l.category, l.snapshot, l.target_id, ${authorCols}
      FROM appeals a JOIN mod_log l ON l.id = a.log_id JOIN users u ON u.id = a.user_id WHERE a.status = 'open' ORDER BY a.created_at LIMIT 100`);
    res.json({ appeals: rows.map((r) => ({ id: r.id, text: r.text, createdAt: r.created_at, action: r.action, type: r.target_type, label: REPORT_CATS[r.category] || '', snapshot: parseJson(r.snapshot, null),
      user: userView(r, 'a_') })) });
  }));
  // Решение по обжалованию: accept — ограничение снимается, удалённое сообщение чата возвращается
  app.post('/api/admin/appeals/:id', auth, admin, wrap(async (req, res) => {
    const a = await one("SELECT a.*, l.action, l.target_type, l.target_id, l.snapshot FROM appeals a JOIN mod_log l ON l.id = a.log_id WHERE a.id = $1 AND a.status = 'open'", [req.params.id]);
    if (!a) throw new HttpError(404, 'Обжалование не найдено или уже рассмотрено');
    const accept = req.body.decision === 'accept';
    if (accept && a.action === 'restrict') await q('UPDATE restrictions SET lifted_at = $2 WHERE id = $1 AND lifted_at IS NULL', [a.target_id, now()]);
    if (accept && a.action === 'remove' && a.target_type === 'message') {
      const snap = parseJson(a.snapshot, {});
      await q("UPDATE messages SET text = $2, deleted_at = NULL, deleted_by = NULL WHERE id = $1 AND deleted_by = 'mod'", [a.target_id, snap.voice ? '' : snap.text || '']);
    }
    await q('UPDATE appeals SET status = $2, decided_at = $3, decided_by = $4 WHERE id = $1', [a.id, accept ? 'accepted' : 'rejected', now(), req.user.id]);
    await logAction(req.user.id, accept ? 'appeal_accepted' : 'appeal_rejected', { userId: a.user_id, type: a.target_type, id: a.target_id });
    await systemNote(a.user_id, accept ? 'appeal_accepted' : 'appeal_rejected');
    res.json({ ok: true });
  }));

  // ---------- сеансы ----------
  app.get('/api/me/sessions', auth, wrap(async (req, res) => {
    const cur = sidOf(req);
    const rows = await q('SELECT sid, agent, created_at, seen_at FROM sessions WHERE user_id = $1 ORDER BY COALESCE(seen_at, created_at) DESC', [req.user.id]);
    // наружу отдаём не сам ключ сеанса, а короткий отпечаток — им нельзя войти
    res.json({ sessions: rows.map((r) => ({ id: r.sid.slice(0, 12), agent: r.agent || 'Неизвестный браузер', createdAt: r.created_at, seenAt: r.seen_at || r.created_at, current: r.sid === cur })) });
  }));
  app.delete('/api/me/sessions/:id', auth, wrap(async (req, res) => {
    const id = String(req.params.id).replace(/[^a-f0-9]/g, '').slice(0, 12);
    if (id.length !== 12) throw new HttpError(400, 'Неизвестный сеанс');
    if (sidOf(req).startsWith(id)) throw new HttpError(400, 'Это текущий сеанс — чтобы его завершить, просто выйдите');
    await q("DELETE FROM sessions WHERE user_id = $1 AND sid LIKE $2", [req.user.id, id + '%']);
    res.json({ ok: true });
  }));
  app.post('/api/me/sessions/end-others', auth, wrap(async (req, res) => {
    const gone = await q('DELETE FROM sessions WHERE user_id = $1 AND sid <> $2 RETURNING 1', [req.user.id, sidOf(req)]);
    res.json({ ended: gone.length });
  }));

  // Хранение: закрытые жалобы и записи журнала старше полугода удаляются
  const cleanup = async () => {
    const old = now() - KEEP_DAYS * 24 * 3600e3;
    await q("DELETE FROM reports WHERE resolved = TRUE AND COALESCE(resolved_at, created_at) < $1", [old]).catch(() => {});
    await q('DELETE FROM appeals WHERE status <> $2 AND created_at < $1', [old, 'open']).catch(() => {});
    await q("DELETE FROM mod_log WHERE created_at < $1 AND NOT EXISTS (SELECT 1 FROM appeals a WHERE a.log_id = mod_log.id AND a.status = 'open')", [old]).catch(() => {});
    await q('DELETE FROM restrictions WHERE until < $1', [old]).catch(() => {});
    // голосовые, которые уже ни к чему не привязаны (сообщение удалено, жалобы и журнал закрыты)
    await q(`DELETE FROM voices v WHERE created_at < $1
      AND NOT EXISTS (SELECT 1 FROM dms d WHERE d.voice_id = v.id) AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.voice_id = v.id)
      AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.snapshot LIKE '%' || v.id || '%')
      AND NOT EXISTS (SELECT 1 FROM mod_log l WHERE l.snapshot LIKE '%' || v.id || '%')`, [now() - 24 * 3600e3]).catch(() => {});
  };
  cleanup();
  setInterval(cleanup, 12 * 3600e3).unref();

  return { REPORT_CATS, initPrivacy, blockedEither, blockedIds, muted, assertCanWrite, dmAccess, accept, assertCanComment, canView, visibleSql, systemNote, PRIVATE_COLS, privateView, logAction, agentLabel, VISIBILITY, DM_POLICIES };
};
module.exports.REPORT_CATS = REPORT_CATS;
module.exports.agentLabel = agentLabel;
module.exports.waitText = waitText;
