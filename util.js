// Общие мелочи сервера: сессия из cookie, отдача файла по частям, чтение JSON из базы, группировка строк

// sid из cookie; пустая строка, если его нет или он не похож на настоящий
const sidOf = (req) => /(?:^|;\s*)sid=([a-f0-9]{48})/.exec(req.headers.cookie || '')?.[1] || '';

// Ставит заголовки длины и диапазона и возвращает, какой кусок отдать: { start, end } (end включительно).
// null — диапазон неверный, ответ 416 уже отправлен. Без Range Safari не проигрывает аудио и видео
function openRange(req, res, size) {
  res.setHeader('Accept-Ranges', 'bytes');
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (!r || !(r[1] || r[2])) {
    res.setHeader('Content-Length', size);
    return { start: 0, end: Math.max(0, size - 1) };
  }
  const start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
  const end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    res.setHeader('Content-Range', `bytes */${size}`);
    res.status(416).end();
    return null;
  }
  res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', end - start + 1);
  return { start, end };
}

// JSON из базы: пустая или испорченная запись даёт значение empty и не ломает страницу
function parseJson(text, empty) {
  try { return JSON.parse(text) ?? empty; } catch { return empty; }
}
const parseList = (text) => { const a = parseJson(text, []); return Array.isArray(a) ? a : []; };

// Строки по значению поля: Map { значение → [строки] }, порядок строк сохраняется
function groupBy(rows, key) {
  const out = new Map();
  for (const r of rows) {
    const list = out.get(r[key]);
    if (list) list.push(r);
    else out.set(r[key], [r]);
  }
  return out;
}

module.exports = { sidOf, openRange, parseJson, parseList, groupBy };
