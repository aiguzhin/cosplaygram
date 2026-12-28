// Защита сайта: хеши паролей, лимиты запросов, заголовки браузера, проверка загружаемых файлов,
// журнал подозрительных входов и одноразовые ссылки для сброса пароля.
// Правила сообщества (блокировки, приватность, жалобы) — в safety.js.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const { sha256 } = require('./util');

const scrypt = promisify(crypto.scrypt); // не останавливает сервер на время расчёта, в отличие от scryptSync

// ---------- пароли ----------
// Запись в базе: scrypt$N$r$p$соль$хеш. Старые записи «соль:хеш» (N = 16384, r = 8, p = 1) тоже подходят
// и при следующем входе человека заменяются на более стойкие.
const COST = { N: 16384, r: 8, p: 5 };
const PASSWORD_MAX = 200;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 32, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt, hash.toString('hex')].join('$');
}
// Возвращает { ok, stale }: stale — пароль верный, но хеш пора обновить
async function checkPassword(password, stored) {
  // нет такого человека или пароля: считаем столько же времени, чтобы по скорости ответа нельзя было угадать, есть ли профиль
  if (!stored) { await scrypt(password.slice(0, PASSWORD_MAX), 'нет такого профиля', 32, COST); return { ok: false, stale: false }; }
  if (password.length > PASSWORD_MAX) return { ok: false, stale: false };
  const fresh = stored.startsWith('scrypt$');
  const [N, r, p, salt, hash] = fresh ? stored.split('$').slice(1) : [16384, 8, 1, ...stored.split(':')];
  const cost = { N: Number(N), r: Number(r), p: Number(p) };
  const ok = crypto.timingSafeEqual(await scrypt(password, salt, 32, cost), Buffer.from(hash, 'hex'));
  return { ok, stale: ok && (!fresh || cost.N !== COST.N || cost.r !== COST.r || cost.p !== COST.p) };
}
// Самые частые пароли из утечек: их подбирают первыми
const COMMON = new Set(`password password1 password12 password123 passw0rd 12345678 123456789 1234567890 0123456789 87654321 11111111 00000000 88888888 12341234
  qwertyui qwertyuiop qwerty123 qwerty12 1q2w3e4r 1qaz2wsx q1w2e3r4 asdfghjkl zxcvbnm1 iloveyou admin123 adminadmin letmein1 welcome1 abc12345 abcd1234
  йцукенгш йцукен123 пароль123 cosplay1 cosplay123 cosplaygram`.split(/\s+/));
// Причина отказа или '' — если пароль годится
function passwordProblem(password, { username = '', email = '' } = {}) {
  const p = String(password || '');
  if (p.length < 8) return 'Пароль должен быть не короче 8 символов';
  if (p.length > PASSWORD_MAX) return `Пароль — не длиннее ${PASSWORD_MAX} символов`;
  const low = p.toLowerCase();
  if (low === username || low === email || low === email.split('@')[0]) return 'Пароль не должен совпадать с ником или почтой';
  if (COMMON.has(low) || /^(.)\1+$/.test(p)) return 'Этот пароль слишком простой: его подбирают первым. Придумайте другой';
  return '';
}

// ---------- лимиты ----------
// Счётчики живут в памяти процесса. tooMany/remember — «не больше N событий за окно»;
// flood — дешёвый счётчик всех запросов (только число, без списка моментов).
function createLimiter() {
  const events = new Map(); // ключ → моменты событий
  const floods = new Map(); // ключ → { n, until }
  const now = () => Date.now();
  const recent = (key, ms) => {
    const list = (events.get(key) || []).filter((t) => now() - t < ms);
    if (list.length) events.set(key, list); else events.delete(key);
    return list.length;
  };
  setInterval(() => {
    for (const [k, v] of events) if (now() - v.at(-1) > 24 * 3600e3) events.delete(k);
    for (const [k, v] of floods) if (v.until < now()) floods.delete(k);
  }, 600e3).unref();
  return {
    tooMany: (key, max, ms) => recent(key, ms) >= max,
    count: recent,
    remember(key) { const list = events.get(key); if (list) list.push(now()); else events.set(key, [now()]); },
    // отменить последнее событие (вход оказался удачным) и забыть все
    undo(key) { const list = events.get(key); if (list) { list.pop(); if (!list.length) events.delete(key); } },
    clear: (key) => events.delete(key),
    flood(key, max, ms) {
      let f = floods.get(key);
      if (!f || f.until < now()) floods.set(key, (f = { n: 0, until: now() + ms }));
      return ++f.n > max;
    },
  };
}

// ---------- заголовки ----------
// CSP: браузер выполняет только наши скрипты и кнопки входа Google/Telegram с переводчиком.
// Даже если в чью-то публикацию попадёт чужой код, браузер его не запустит.
function securityHeaders(indexHtml, storageOrigin = '') {
  // короткие скрипты внутри index.html разрешаем по их отпечатку, а не все подряд
  const inline = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  const csp = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...inline, 'https://accounts.google.com/gsi/', 'https://telegram.org', 'https://translate.google.com', 'https://translate.googleapis.com', 'https://translate-pa.googleapis.com'],
    'style-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/', 'https://www.gstatic.com', 'https://translate.googleapis.com'],
    // фото профиля Google/Telegram видны на шаге регистрации, картинки gstatic и translate — у переводчика
    'img-src': ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com', 'https://t.me', 'https://*.t.me', 'https://*.telegram.org', 'https://*.telesco.pe',
      'https://www.gstatic.com', 'https://fonts.gstatic.com', 'https://www.google.com', 'https://translate.google.com', 'https://translate.googleapis.com', storageOrigin],
    'media-src': ["'self'", 'data:', 'blob:', storageOrigin],
    'font-src': ["'self'"],
    'connect-src': ["'self'", 'https://accounts.google.com/gsi/', 'https://translate.googleapis.com', 'https://translate-pa.googleapis.com'],
    'frame-src': ["'self'", 'https://accounts.google.com/gsi/', 'https://oauth.telegram.org'],
    'worker-src': ["'self'"], 'manifest-src': ["'self'"], 'object-src': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"], 'frame-ancestors': ["'self'"],
  };
  const policy = Object.entries(csp).map(([k, v]) => `${k} ${v.filter(Boolean).join(' ')}`).join('; ');
  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
    // год открывать сайт только по https, даже если человек набрал http://
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  };
}
// Запрос, который что-то меняет, принимаем только со страниц самого сайта
function sameOriginOnly(HttpError) {
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    let ok = req.headers['sec-fetch-site'] !== 'cross-site';
    if (origin) { try { ok = ok && new URL(origin).host === req.get('host'); } catch { ok = false; } }
    next(ok ? undefined : new HttpError(403, 'Запрос пришёл с другого сайта. Откройте Cosplaygram и повторите'));
  };
}

// ---------- файлы ----------
// Настоящий тип файла по первым байтам: подписи «это фото» от браузера не верим
function sniff(buf) {
  if (buf.length < 8) return '';
  const hex = buf.toString('hex', 0, 4), text = (a, b) => buf.toString('latin1', a, b);
  if (hex === '89504e47') return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (text(0, 4) === 'GIF8') return 'image/gif';
  if (text(0, 4) === 'RIFF') return { WEBP: 'image/webp', WAVE: 'audio/wav' }[text(8, 12)] || '';
  if (hex === '1a45dfa3') return 'webm';
  if (text(0, 4) === 'OggS') return 'ogg';
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(text(4, 8))) return 'mp4';
  if (text(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mpeg'; // mp3 и aac
  return '';
}
// Содержимое соответствует заявленному типу аудио или видео
const MEDIA_SIGN = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/x-m4a': 'mp4', 'video/mp4': 'mp4', 'video/quicktime': 'mp4',
  'audio/mpeg': 'mpeg', 'audio/aac': 'mpeg', 'audio/wav': 'audio/wav' };
const isMedia = (mime, buf) => !!MEDIA_SIGN[mime] && sniff(buf) === MEDIA_SIGN[mime];

// ---------- права процесса ----------
// Контейнер запускается от root только затем, чтобы отдать папку с видео пользователю node; дальше сервер работает без прав root
function dropRoot(dir) {
  if (process.env.NODE_ENV !== 'production' || process.getuid?.() !== 0) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const { uid, gid } = fs.statSync('/home/node');
    for (const f of ['', ...fs.readdirSync(dir)]) fs.chownSync(path.join(dir, f), uid, gid);
    process.setgroups([gid]);
    process.setgid(gid);
    process.setuid(uid);
  } catch (e) { console.error('Не удалось отказаться от прав root:', e.message); }
}

// ---------- журнал безопасности ----------
// Сеть вместо полного адреса: «95.56.12.x». Этого хватает, чтобы заметить перебор, но мало, чтобы найти человека
function netOf(ip) {
  const v4 = /(\d+\.\d+\.\d+)\.\d+$/.exec(ip || '');
  if (v4) return v4[1] + '.x';
  return String(ip || '').split(':').slice(0, 3).join(':') + '::';
}
const LOG_DAYS = 30;
const LOG_KINDS = {
  fails: 'Несколько неудачных входов подряд', blocked: 'Подбор пароля остановлен лимитом', after_fails: 'Удачный вход после неудачных попыток',
  staff_login: 'Вход в профиль администрации с нового устройства', admin_denied: 'Попытка открыть админ-панель без прав',
  reset_asked: 'Запрошен сброс пароля', reset_done: 'Пароль изменён по одноразовой ссылке', reset_bad: 'Неверная или старая ссылка сброса',
};
function createSecurityLog({ q, newId, agentLabel }) {
  const cleanup = () => q('DELETE FROM security_log WHERE at < $1', [Date.now() - LOG_DAYS * 24 * 3600e3]).catch(() => {});
  cleanup();
  setInterval(cleanup, 12 * 3600e3).unref();
  return {
    // kind — ключ из LOG_KINDS; userId — чей профиль (если такой есть). Введённые наугад ники и пароли не записываем
    write: (req, kind, userId = null) => q('INSERT INTO security_log (id, at, kind, user_id, net, agent) VALUES ($1,$2,$3,$4,$5,$6)',
      [newId(), Date.now(), kind, userId, netOf(req.ip), agentLabel(String(req.headers['user-agent'] || ''))]).catch((e) => console.error('Журнал безопасности:', e.message)),
    async list() {
      const rows = await q('SELECT l.id, l.at, l.kind, l.net, l.agent, u.username FROM security_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.at DESC LIMIT 200');
      return rows.map((r) => ({ id: r.id, at: r.at, kind: r.kind, title: LOG_KINDS[r.kind] || r.kind, net: r.net, agent: r.agent, username: r.username }));
    },
  };
}

// ---------- сброс пароля ----------
// В ссылке — случайный ключ, в базе — только его отпечаток. Ссылка живёт час и срабатывает один раз
const RESET_MS = 3600e3;
function createResets({ q, one }) {
  const cleanup = () => q('DELETE FROM password_resets WHERE expires_at < $1', [Date.now() - 24 * 3600e3]).catch(() => {});
  cleanup();
  setInterval(cleanup, 3600e3).unref();
  return {
    async create(userId, byId = null) {
      const token = crypto.randomBytes(32).toString('base64url');
      await q('DELETE FROM password_resets WHERE user_id = $1', [userId]); // прежние ссылки больше не работают
      await q('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, by_id) VALUES ($1,$2,$3,$4,$5)', [sha256(token), userId, Date.now(), Date.now() + RESET_MS, byId]);
      return token;
    },
    // Кому принадлежит действующая ссылка (ничего не меняет) — или null
    owner: (token) => one('SELECT u.id, u.username, u.email FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = $1 AND r.expires_at > $2', [sha256(String(token || '')), Date.now()]),
    // Использовать ссылку: строка удаляется одним запросом, поэтому второй такой же запрос ничего не получит
    take: async (token) => (await q('DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > $2 RETURNING user_id', [sha256(String(token || '')), Date.now()]))[0]?.user_id || null,
    drop: (userId) => q('DELETE FROM password_resets WHERE user_id = $1', [userId]),
  };
}

module.exports = { hashPassword, checkPassword, passwordProblem, createLimiter, securityHeaders, sameOriginOnly, sniff, isMedia, dropRoot, netOf, createSecurityLog, createResets, RESET_MS };
