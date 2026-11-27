// Поиск персонажей: русские, международные и оригинальные имена, названия произведений, регистр
const test = require('node:test');
const assert = require('node:assert/strict');
const CGSearch = require('../public/shared/search.js');
const CGNames = require('../public/shared/names.js');
const { loadThemes } = require('./helpers.js');

const CG = loadThemes();
const catalog = CG.THEMES.filter((t) => t.cat);
const find = (q, list = catalog) => CGSearch.search(list.map((t) => ({ item: t, terms: CGNames.searchTerms(t) })), q).map((t) => t.id);

test('Miku находит Хацунэ Мику', () => assert.equal(find('Miku')[0], 'miku'));
test('Hatsune Miku находит Хацунэ Мику', () => assert.equal(find('Hatsune Miku')[0], 'miku'));
test('Хацунэ Мику находит по-русски', () => assert.equal(find('Хацунэ Мику')[0], 'miku'));
test('регистр и лишние пробелы не мешают', () => assert.equal(find('  hatsune   MIKU ')[0], 'miku'));
test('японское написание', () => assert.ok(find('初音ミク').includes('miku')));
test('по названию произведения на английском', () => {
  const ids = find('Jujutsu Kaisen');
  for (const id of ['gojo', 'itadori', 'sukuna']) assert.ok(ids.includes(id), id);
});
test('по названию произведения на русском', () => assert.ok(find('Магическая битва').includes('gojo')));
test('часть из середины слова не даёт ложных совпадений', () => assert.deepEqual(find('ику'), []));
test('отсутствующий персонаж — пустой результат', () => assert.deepEqual(find('Nonexistentxyz'), []));
test('поиск внутри раздела не находит персонажей из других разделов', () => {
  const films = catalog.filter((t) => t.cat === 'film');
  assert.deepEqual(find('Miku', films), []);
});

test('у каждого персонажа каталога есть международное имя и произведение', () => {
  const missing = catalog.filter((t) => !CGNames.get(t.id)).map((t) => t.id);
  assert.deepEqual(missing, [], 'нет записи в shared/names.js');
});
test('на английском и казахском показываются международные названия, на русском — русские', () => {
  const miku = CG.get('miku');
  assert.equal(CGNames.name(miku, 'en'), 'Hatsune Miku');
  assert.equal(CGNames.name(miku, 'kk'), 'Hatsune Miku');
  assert.equal(CGNames.name(miku, 'ru'), miku.name);
});
