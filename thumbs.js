// Уменьшенные копии фотографий. Хранятся только в памяти процесса: на диске ничего не остаётся,
// поэтому удалённое участником фото не нужно искать и стирать ещё в одном месте.
// sharp — необязательная зависимость: если она не установилась, сайт отдаёт исходные файлы.
let sharp = null;
try { sharp = require('sharp'); sharp.concurrency(1); sharp.cache(false); } catch { console.log('sharp не установлен: фото отдаются без уменьшения'); }

const WIDTHS = [160, 480, 960];
const LIMIT = 64 * 1024 * 1024; // байт в памяти; давно не нужные копии вытесняются
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const store = new Map(); // ключ → Buffer, свежие в конце
const pending = new Map();
let size = 0;

function get(id, w) {
  const k = `${id}:${w}`;
  const buf = store.get(k);
  if (buf) { store.delete(k); store.set(k, buf); }
  return buf || null;
}
function put(k, buf) {
  if (buf.length > LIMIT / 8 || store.has(k)) return;
  store.set(k, buf);
  size += buf.length;
  for (const [old, b] of store) { if (size <= LIMIT) break; store.delete(old); size -= b.length; }
}
// Возвращает null, если уменьшить нельзя или копия вышла не легче исходника
function make(id, w, mime, base64) {
  if (!sharp || !TYPES.includes(mime) || !base64) return Promise.resolve(null);
  const k = `${id}:${w}`;
  if (pending.has(k)) return pending.get(k);
  const src = Buffer.from(base64, 'base64');
  const job = sharp(src, { limitInputPixels: 50e6 }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
    .then((out) => { if (out.length >= src.length) return null; put(k, out); return out; })
    .catch(() => null)
    .finally(() => pending.delete(k));
  pending.set(k, job);
  return job;
}
// Ширина ÷ высота с учётом поворота из EXIF. -1 — прочитать не удалось
async function ratio(mime, buf) {
  if (!sharp || !TYPES.includes(mime)) return -1;
  try {
    const { width, height, orientation } = await sharp(buf, { limitInputPixels: 50e6 }).metadata();
    const k = orientation >= 5 ? height / width : width / height;
    return Number.isFinite(k) && k > 0 ? Math.round(k * 1000) / 1000 : -1;
  } catch { return -1; }
}
module.exports = { WIDTHS, get, make, ratio, enabled: () => !!sharp };
