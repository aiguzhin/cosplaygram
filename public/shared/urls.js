// Внешние ссылки: проверка адреса и удаление меток отслеживания.
// Один файл для браузера (window.CGUrls) и сервера/тестов (require).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGUrls = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Параметры, которые только следят за переходом и не влияют на страницу
  const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|ysclid|igshid|igsh|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|ref_src|twclid|ttclid|li_fat_id|s_kwcid|_ga|_gl|spm)$/i;

  // Разрешаем только http(s); возвращаем нормализованный адрес или пустую строку
  function safeHttpUrl(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text || text.length > 2000) return '';
    let u;
    try {
      u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text);
    } catch {
      return '';
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname.includes('.') || u.username || u.password) return '';
    return u.toString();
  }

  // Тот же адрес без меток отслеживания (utm_*, fbclid и т. п.); остальные параметры и якорь сохраняются
  function stripTracking(raw) {
    const safe = safeHttpUrl(raw);
    if (!safe) return '';
    const u = new URL(safe);
    for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
    let out = u.toString();
    if (!u.search && out.includes('?')) out = out.replace('?', '');
    return out;
  }

  // Короткое имя сайта для подписи ссылки: «example.com»
  function displayHost(raw) {
    const safe = safeHttpUrl(raw);
    if (!safe) return '';
    return new URL(safe).hostname.replace(/^www\./, '');
  }

  return { safeHttpUrl, stripTracking, displayHost, TRACKING };
});
