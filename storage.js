// Cosplaygram — хранилище фото вне базы.
// Cloudinary (CLOUDINARY_URL=cloudinary://ключ:секрет@облако) или Supabase Storage (SUPABASE_URL + SUPABASE_SERVICE_KEY).
// Без настроек фото хранятся в базе, как раньше.
const crypto = require('crypto');

const CL = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec((process.env.CLOUDINARY_URL || '').trim());
const SB = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SBKEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const kind = CL ? 'cloudinary' : SB && SBKEY ? 'supabase' : '';
const enabled = !!kind;
const EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
const sbHeaders = (extra = {}) => ({ apikey: SBKEY, ...(SBKEY.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + SBKEY }), ...extra });

async function ensureBucket() {
  if (kind !== 'supabase') return;
  const r = await fetch(`${SB}/storage/v1/bucket`, {
    method: 'POST', headers: sbHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ id: 'images', name: 'images', public: true }),
  });
  if (!r.ok && !/exist|duplicate/i.test(await r.text())) throw new Error('Supabase Storage: не удалось создать бакет (' + r.status + ')');
}

// Загрузка в Cloudinary: подпись — sha1 от отсортированных параметров и секрета
async function toCloudinary(resource, folder, id, file) {
  const [, key, secret, cloud] = CL;
  const params = { folder, overwrite: 'true', public_id: id, timestamp: String(Math.floor(Date.now() / 1000)) };
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  const body = file(new Map(Object.entries({ ...params, api_key: key, signature: crypto.createHash('sha1').update(toSign + secret).digest('hex') })));
  const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resource}/upload`, { method: 'POST', body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.secure_url) throw new Error(`Cloudinary ${r.status}: ${j.error?.message || ''}`);
  return j.secure_url;
}
async function toSupabase(file, mime, buf) {
  const r = await fetch(`${SB}/storage/v1/object/images/${file}`, {
    method: 'POST', headers: sbHeaders({ 'Content-Type': mime, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }), body: buf,
  });
  if (!r.ok) throw new Error(`Supabase Storage ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return `${SB}/storage/v1/object/public/images/${file}`;
}

async function upload(id, mime, buf) {
  if (kind !== 'cloudinary') return toSupabase(`${id}.${EXT[mime] || 'bin'}`, mime, buf);
  const url = await toCloudinary('image', 'cosplaygram', id, (fields) => new URLSearchParams([...fields, ['file', `data:${mime};base64,${buf.toString('base64')}`]]));
  // f_auto,q_auto — Cloudinary сам выберет лёгкий формат (WebP/AVIF) для телефона
  return url.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
}

// Видео и аудио (видео о создании косплея, треки каталога музыки). В Cloudinary они живут в разделе video
const MEDIA_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' };
async function uploadMedia(id, mime, buf) {
  const file = `${id}.${MEDIA_EXT[mime] || 'bin'}`;
  if (kind !== 'cloudinary') return toSupabase('media/' + file, mime, buf);
  return toCloudinary('video', 'cosplaygram-media', id, (fields) => {
    const form = new FormData();
    for (const [k, v] of fields) form.append(k, v);
    form.append('file', new Blob([buf], { type: mime }), file);
    return form;
  });
}

// откуда браузер загружает файлы из внешнего хранилища — для разрешения в CSP
const origin = kind === 'cloudinary' ? 'https://res.cloudinary.com' : kind === 'supabase' ? new URL(SB).origin : '';

module.exports = { enabled, kind, origin, ensureBucket, upload, uploadMedia, MEDIA_EXT };
