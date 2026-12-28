// Заставка экрана входа: корона, которая медленно вращается и крутится вслед за курсором или пальцем.
// Чтобы поставить другую заставку, замените этот файл, папку /splash и блок «заставка» в styles.css:
// app.js знает только о двух функциях — html() и mount(). Людей, лиц и масок на заставке нет.
window.CGSplash = (() => {
  'use strict';
  // Кадры поворота на четверть круга: дальше рисунок короны повторяется, поэтому круг замкнут
  const SHEET = '/splash/crown.webp?v=64';
  const FRAMES = 60, COLS = 8, W = 440, H = 378;
  const IDLE = 13;          // кадров в секунду в покое, это 20 градусов
  const MAX = 150;          // предел скорости, чтобы корона не мелькала
  const SPIN = 0.9;         // насколько движение курсора разгоняет корону
  const DRAG = 0.42;        // кадров на пиксель, когда корону тянут

  let sheet = null;         // лист кадров загружается один раз
  let position = 0;         // угол помним между шагами входа, чтобы корона не прыгала

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wrap = (n) => ((n % FRAMES) + FRAMES) % FRAMES;
  const loadSheet = () => (sheet ||= (async () => {
    const img = new Image();
    img.src = SHEET;
    await img.decode();
    return img;
  })().catch(() => { sheet = null; return null; }));

  // Соседние кадры смешиваются, поэтому поворот идёт без ступенек
  function draw(ctx, img) {
    const first = Math.floor(position), mix = position - first;
    ctx.clearRect(0, 0, W, H);
    for (const [frame, alpha] of [[first, 1 - mix], [wrap(first + 1), mix]]) {
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (frame % COLS) * W, Math.floor(frame / COLS) * H, W, H, 0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  const html = () => `<div class="wl-splash" aria-hidden="true"><canvas width="${W}" height="${H}"></canvas></div>`;

  // Запускает заставку и возвращает функцию остановки. spin: false — корона стоит (шаг с формой)
  function mount(root, { spin = true } = {}) {
    const canvas = root?.querySelector('canvas');
    // До загрузки кадров и при экономии трафика видна обычная картинка из styles.css
    if (!canvas || navigator.connection?.saveData) return () => {};
    const ctx = canvas.getContext('2d');
    let alive = true, raf = 0, speed = IDLE, lastX = null, dragging = false, before = 0;

    const onMove = (e) => {
      const dx = lastX === null ? 0 : e.clientX - lastX;
      lastX = e.clientX;
      if (dragging) { position = wrap(position + dx * DRAG); speed = Math.sign(dx || 1) * IDLE; }
      else if (e.pointerType === 'mouse') speed = Math.max(-MAX, Math.min(MAX, speed + dx * SPIN));
    };
    const onDown = (e) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture?.(e.pointerId); };
    const onUp = () => { dragging = false; lastX = null; };

    loadSheet().then((img) => {
      if (!alive || !img) return;
      draw(ctx, img);
      root.classList.add('ready');
      if (!spin || reduced()) return;
      const tick = (now) => {
        const dt = Math.min(0.05, (now - (before || now)) / 1000);
        before = now;
        if (!dragging) {
          const rest = speed < 0 ? -IDLE : IDLE;
          speed += (rest - speed) * Math.min(1, dt * 1.8);
          position = wrap(position + speed * dt);
        }
        draw(ctx, img);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      addEventListener('pointermove', onMove, { passive: true });
      canvas.addEventListener('pointerdown', onDown);
      for (const end of ['pointerup', 'pointercancel']) addEventListener(end, onUp);
    });

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      for (const end of ['pointerup', 'pointercancel']) removeEventListener(end, onUp);
    };
  }

  return { html, mount };
})();
