// Внешние ссылки: метки отслеживания удаляются, адрес и полезные параметры сохраняются
const test = require('node:test');
const assert = require('node:assert/strict');
const { stripTracking, safeHttpUrl, displayHost } = require('../public/shared/urls.js');

test('удаляет utm_*, fbclid, gclid и сохраняет остальное', () => {
  assert.equal(stripTracking('https://fest.example.kz/show?utm_source=ig&utm_medium=social&fbclid=IwAR0&id=7&gclid=x#tickets'), 'https://fest.example.kz/show?id=7#tickets');
});
test('без параметров не остаётся знака вопроса', () => {
  assert.equal(stripTracking('https://example.com/a?utm_campaign=winter'), 'https://example.com/a');
});
test('опасные и неполные адреса отклоняются', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com', 'https://user:pass@example.com', 'localhost', '']) {
    assert.equal(safeHttpUrl(bad), '', bad);
  }
});
test('короткое имя сайта для подписи', () => assert.equal(displayHost('https://www.tickets.example.kz/x?y=1'), 'tickets.example.kz'));
