// Поиск персонажей по всем названиям: русским, международным, оригинальным и вариантам написания.
// Правила: регистр, ё/е, диакритика (ū → u), лишние пробелы и знаки препинания не мешают.
// Совпадение — каждое слово запроса является началом какого-то слова в названии
// («miku» → «Hatsune Miku», «хацу» → «Хацунэ Мику»), либо запрос без пробелов — начало названия
// без пробелов («hatsunemiku»). Подстроки из середины слова не считаются: «ику» не найдёт «Мику».
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function normalize(text) {
    return String(text == null ? '' : text)
      .normalize('NFKD').replace(/[̀-ͯ]/g, '') // диакритика
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[×✕]/g, 'x')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  const words = (text) => normalize(text).split(' ').filter(Boolean);
  const compact = (text) => normalize(text).replace(/ /g, '');

  // Насколько строка подходит под запрос: 0 — не подходит; больше — лучше
  function scoreTerm(term, qWords, qCompact) {
    const tw = words(term);
    if (!tw.length) return 0;
    const tc = tw.join('');
    if (tc === qCompact) return 100; // полное совпадение
    const allPrefixed = qWords.every((q) => tw.some((w) => w.startsWith(q)));
    if (allPrefixed) return tw[0].startsWith(qWords[0]) ? 60 : 40;
    // запрос без пробелов, записанный слитно: «hatsunemiku», «чужойлагерь»
    for (let i = 0; i < tw.length; i++) if (tw.slice(i).join('').startsWith(qCompact) && qCompact.length >= 3) return 30;
    return 0;
  }

  // terms — массив строк (первая — главное имя), возвращает лучший балл
  function score(terms, query) {
    const qWords = words(query);
    if (!qWords.length) return 0;
    const qCompact = qWords.join('');
    let best = 0;
    terms.forEach((term, i) => {
      const s = scoreTerm(term, qWords, qCompact);
      if (s) best = Math.max(best, s + (i === 0 ? 5 : 0)); // совпадение по главному имени — выше
    });
    return best;
  }

  // items: [{ item, terms }] → подходящие item, лучшие сначала, порядок одинаковых сохраняется
  function search(items, query) {
    if (!words(query).length) return items.map((x) => x.item);
    return items
      .map((x, i) => ({ x, i, s: score(x.terms, query) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((r) => r.x.item);
  }

  return { normalize, words, score, search };
});
