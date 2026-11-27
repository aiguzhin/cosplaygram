// Контраст текста во всех темах персонажей (WCAG AA)
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadThemes, contrast } = require('./helpers.js');

const CG = loadThemes();
for (const [label, fg, bg, min] of [
  ['второстепенный текст на фоне', 'muted', 'bg', 4.5],
  ['второстепенный текст на поверхности', 'muted', 'surface', 4.5],
  ['основной текст на фоне', 'ink', 'bg', 7],
  ['текст на кнопке цвета темы', 'onAccent', 'accent', 4.5],
  ['цвет темы на фоне (элементы интерфейса)', 'accent', 'bg', 3],
]) {
  test(`${label}: не меньше ${min}:1 во всех темах`, () => {
    const bad = CG.THEMES.filter((t) => /^#[0-9a-f]{6}$/i.test(t[fg]) && /^#[0-9a-f]{6}$/i.test(t[bg]) && contrast(t[fg], t[bg]) < min)
      .map((t) => `${t.id} ${contrast(t[fg], t[bg]).toFixed(2)}`);
    assert.deepEqual(bad, []);
  });
}
