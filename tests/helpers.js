// Общие помощники для тестов: каталог персонажей из public/themes.js без браузера
const vm = require('vm');
const fs = require('fs');
const path = require('path');

function loadThemes() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'themes.js'), 'utf8');
  const noop = () => {};
  const ctx = {
    window: {},
    document: { documentElement: { style: { setProperty: noop }, dataset: {} }, querySelector: () => null, head: { appendChild: noop } },
    localStorage: { getItem: () => null, setItem: noop },
    console,
  };
  ctx.self = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const CG = ctx.window.CG;
  // массивы из vm-контекста — другого «мира» JS; копируем в обычные, чтобы сравнения работали
  return { THEMES: Array.from(CG.THEMES, (t) => ({ ...t })), get: (id) => ({ ...CG.get(id) }), CATS: { ...CG.CATS } };
}

// WCAG: относительная яркость и контраст двух цветов #rrggbb
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

module.exports = { loadThemes, contrast };
