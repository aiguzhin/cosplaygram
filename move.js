// Переезд между адресами сайта (cosplaygram.kz → cosplaygram.com). Cookie сеанса браузер хранит отдельно для каждого
// домена, поэтому обычная пересылка выкинула бы всех из профилей. Вместо этого старый адрес выдаёт вошедшему
// одноразовый пропуск на минуту, а новый меняет его на тот же сеанс. Старый ключ после этого не действует.

const crypto = require('crypto');
const { sha256, sidOf } = require('./util');

const PASS_MS = 60e3;
const KEEP = 'public, max-age=3600'; // браузер помнит пересылку час, а не навсегда: адрес можно вернуть

// Только путь внутри сайта: «//чужой.сайт» и «/\чужой.сайт» браузер понял бы как другой сайт
const localPath = (v) => { const p = String(v || ''); return /^\/(?![/\\])[^\s\\]*$/.test(p) && !p.startsWith('/enter') ? p : '/'; };

function installMove({ app, q, one, wrap, canonical, ourHost, sessionMs, cookie, newKey, now }) {
  const mainHost = new URL(canonical).hostname.toLowerCase();
  const passes = new Map(); // отпечаток пропуска → { sid, seal, until }
  // Пропуск работает только в том же браузере и сети: чужая ссылка /enter никого не впустит
  const sealOf = (req) => sha256(`${req.ip}|${req.headers['user-agent'] || ''}`);
  const alive = (sid) => one('SELECT user_id, created_at FROM sessions WHERE sid = $1 AND created_at > $2', [sid, now() - sessionMs]);
  // Страницы сайта узнаём по адресу, а не по заголовкам: через service worker браузер запрашивает их как обычный файл
  const isPage = (req) => req.method === 'GET' && /^\/($|[upe]\/|(rules|terms|privacy|copyright|account-deletion|support)$)/.test(req.path);

  function issue(req, sid) {
    for (const [k, v] of passes) if (v.until < now()) passes.delete(k);
    if (passes.size >= 5000) return ''; // защита памяти: человек просто войдёт заново
    const token = crypto.randomBytes(32).toString('base64url');
    passes.set(sha256(token), { sid, seal: sealOf(req), until: now() + PASS_MS });
    return token;
  }

  // Все адреса, кроме главного: страницы пересылаем, открытому приложению говорим, что сайт переехал.
  // /healthz отвечает на любом адресе — по нему проверяют сервер
  app.use(wrap(async (req, res, next) => {
    const host = (req.hostname || '').toLowerCase();
    if (req.path === '/healthz' || host === mainHost || !ourHost.test(host)) return next();
    if (/^\/api(\/|$)/.test(req.path)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(409).json({ error: `Сайт переехал на ${mainHost}. Скопируйте текст, если вы что-то писали, и обновите страницу.`, code: 'moved', to: canonical });
    }
    const sid = isPage(req) ? sidOf(req) : '';
    const token = sid && (await alive(sid)) ? issue(req, sid) : '';
    if (token) {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, `${canonical}/enter?t=${token}&to=${encodeURIComponent(req.originalUrl)}`);
    }
    res.setHeader('Cache-Control', KEEP);
    res.setHeader('Vary', 'Cookie');
    res.redirect(['GET', 'HEAD'].includes(req.method) ? 301 : 308, canonical + req.originalUrl);
  }));

  // Новый адрес: меняем пропуск на сеанс. Часть адреса после # браузер сохраняет сам
  app.get('/enter', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const key = sha256(String(req.query.t || ''));
    const pass = passes.get(key);
    passes.delete(key);
    const mine = sidOf(req);
    if (pass && pass.until > now() && pass.seal === sealOf(req) && !(mine && (await alive(mine)))) {
      const fresh = newKey();
      const s = (await q('UPDATE sessions SET sid = $2 WHERE sid = $1 AND created_at > $3 RETURNING created_at', [pass.sid, sha256(fresh), now() - sessionMs]))[0];
      if (s) res.setHeader('Set-Cookie', cookie(req, fresh, Math.max(60, Math.floor((s.created_at + sessionMs - now()) / 1000))));
    }
    res.redirect(302, localPath(req.query.to));
  }));
}

module.exports = { installMove, localPath };
