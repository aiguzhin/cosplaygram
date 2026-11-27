// Фото каталога: у каждого файла есть автор, лицензия и страница источника; лишних файлов нет
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'public', 'chars');
const credits = JSON.parse(fs.readFileSync(path.join(dir, 'credits.json'), 'utf8'));
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg'));
const entries = Array.isArray(credits) ? credits : Object.entries(credits).map(([id, v]) => ({ id, ...v }));
const byId = new Map(entries.map((e) => [e.id || e.char, e]));

test('у каждого фото есть запись в credits.json', () => {
  const orphan = files.map((f) => f.replace(/\.jpg$/, '')).filter((id) => !byId.has(id));
  assert.deepEqual(orphan, []);
});
test('в каждой записи есть автор, лицензия и ссылка на страницу Wikimedia Commons', () => {
  const bad = entries.filter((e) => !e.author || !e.license || !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(e.page || e.url || ''))
    .map((e) => e.id || e.char);
  assert.deepEqual(bad, []);
});
// Изображения персонажей (chars/art) возвращены по решению владельца сайта: список в art.json совпадает с файлами
test('у каждого арта из art.json есть файл, и лишних файлов нет', () => {
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'art.json'), 'utf8')).sort();
  const files = fs.readdirSync(path.join(dir, 'art')).map((f) => f.replace(/\.jpg$/, '')).sort();
  assert.deepEqual(files, list);
});
