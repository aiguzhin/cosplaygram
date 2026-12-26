/* Cosplaygram — видео о создании косплея.
   Публикация ролика (обложка — кадр из видео, привязка к своему образу, подпись, хэштеги, музыка из каталога),
   плеер с музыкой, лента по тегу и каталог музыки для модераторов.
   Пользуется общими помощниками из app.js: api, $, $$, esc, ic, sheet, openOverlay, closeOverlay, toast, route… */

const VIDEO_MAX_MB = 100;
const VIDEO_MAX_SEC = 180;
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

// Длина ролика по метаданным: проверяем формат, размер и длительность до загрузки
function readVideo(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Выберите видео'));
    if (!VIDEO_TYPES.includes(file.type)) return reject(new Error('Нужен ролик MP4, WEBM или MOV'));
    if (file.size > VIDEO_MAX_MB * 1024 * 1024) return reject(new Error(`Видео больше ${VIDEO_MAX_MB} МБ. Сократите его или сохраните в меньшем качестве`));
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      const duration = v.duration;
      if (!isFinite(duration) || duration <= 0) { URL.revokeObjectURL(url); return reject(new Error('Не удалось прочитать видео. Попробуйте другой файл')); }
      if (duration > VIDEO_MAX_SEC + 1) { URL.revokeObjectURL(url); return reject(new Error(`Видео длиннее ${VIDEO_MAX_SEC / 60} минут (${mmss(duration)}). Сократите его`)); }
      resolve({ url, duration });
    };
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Этот браузер не может открыть видео. Сохраните его в MP4')); };
    v.src = url;
  });
}
// Кадр из видео — обложка публикации (JPEG до 1080 px по длинной стороне)
function captureFrame(video, max = 1080) {
  const k = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * k);
  c.height = Math.round(video.videoHeight * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
// Загрузка с процентами (у fetch их нет)
function uploadVideo(file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/videos');
    x.setRequestHeader('Content-Type', file.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let data = {};
      try { data = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300 && data.id) resolve(data.id);
      else reject(new Error(data.error || (x.status === 413 ? `Видео больше ${VIDEO_MAX_MB} МБ` : 'Не удалось загрузить видео. Попробуйте ещё раз')));
    };
    x.onerror = () => reject(new Error('Нет соединения с интернетом. Проверьте сеть и попробуйте ещё раз.'));
    x.send(file);
  });
}

// ---------- публикация видео ----------
async function openVideoCreate() {
  let file = null, info = null, tracks = [], looks = [], popular = [];
  const o = openOverlay(sheet('Видео о создании костюма', `<form class="form" id="vcF" novalidate>
      <p class="hint">Покажите, как шили, клеили или красили. MP4, WEBM или MOV, до ${VIDEO_MAX_SEC / 60} минут и ${VIDEO_MAX_MB} МБ.</p>
      <label class="drop" id="vcDrop" for="vcFile">${ic.video}<b>Выбрать видео</b><span class="small">С телефона или компьютера</span></label>
      <input type="file" id="vcFile" accept="video/mp4,video/webm,video/quicktime" hidden>
      <div id="vcPrevBox" class="vc-prev" hidden>
        <video id="vcPrev" playsinline muted controls preload="metadata"></video>
        <div class="field"><label for="vcAt">Обложка — кадр на <b id="vcAtT">0:00</b></label>
          <input type="range" id="vcAt" min="0" max="1" step="0.1" value="0"></div>
        <button type="button" class="btn sm ghost" id="vcOther">Выбрать другое видео</button>
      </div>
      <div class="field"><label for="vcLook">Образ из вашего профиля</label>
        <select class="input" id="vcLook" name="lookId"><option value="">Загружаем ваши образы…</option></select>
        <span class="hint" id="vcLookHint">Видео появится в карточке образа — рядом с фото готового костюма.</span></div>
      <div id="vcCharBox">
        <div class="field"><label for="cr-ch">Персонаж или название образа</label><input class="input" id="cr-ch" name="character" maxlength="80" list="charList" autocomplete="off" placeholder="Мику, Годжо, Эльза…">${charDatalist()}<span class="hint" id="vcChHint"></span></div>
        <div class="row"><div class="field"><label for="cr-src">Откуда персонаж</label>${sourceSelect()}</div>
          <div class="field"><label for="cr-fa">Произведение</label><input class="input" id="cr-fa" name="fandom" maxlength="80"></div></div>
      </div>
      <div class="field"><label for="vcCap">Подпись</label><textarea class="input" id="vcCap" name="caption" maxlength="2200" placeholder="Что происходит в ролике, какие материалы, сколько ушло времени"></textarea></div>
      <div class="field"><label for="vcTags">Хэштеги</label><input class="input" id="vcTags" name="tags" maxlength="400" autocomplete="off" autocapitalize="none" placeholder="#косплей #крафт">
        <span class="hint" id="vcTagsN">До 10 тегов. Можно писать и прямо в подписи через #.</span>
        <div class="chips wrap vc-tags" id="vcSugg" aria-label="Популярные теги"></div></div>
      <fieldset class="field vc-music"><legend class="label">Музыка</legend><div id="vcTracks"><p class="muted small">Загружаем каталог…</p></div>
        <label class="check"><input type="checkbox" name="sound" checked> Оставить звук из самого видео</label></fieldset>
      <div class="vc-progress" id="vcProg" hidden><div class="bar"><i id="vcBar"></i></div><span class="small" id="vcProgT">Загружаем видео…</span></div>
      <p class="error" id="vcE" role="alert" hidden></p>
      <button class="btn primary lg block" id="vcB">Опубликовать видео</button></form>`));
  const form = $('#vcF', o), err = $('#vcE', o), prev = $('#vcPrev', o), at = $('#vcAt', o);
  const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
  bindCharInput(form, $('#vcChHint', o));

  // выбор файла и кадра обложки
  const pick = async (f) => {
    err.hidden = true;
    try { info = await readVideo(f); } catch (e) { return fail(e.message); }
    file = f;
    prev.src = info.url;
    at.max = Math.max(0.1, info.duration - 0.1);
    at.value = Math.min(1, info.duration / 3).toFixed(1);
    prev.addEventListener('loadeddata', () => { prev.currentTime = +at.value; }, { once: true });
    $('#vcAtT', o).textContent = mmss(+at.value);
    $('#vcPrevBox', o).hidden = false;
    $('#vcDrop', o).hidden = true;
  };
  $('#vcFile', o).onchange = (e) => { if (e.target.files[0]) pick(e.target.files[0]); e.target.value = ''; };
  const drop = $('#vcDrop', o);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); };
  at.oninput = () => { prev.pause(); prev.currentTime = +at.value; $('#vcAtT', o).textContent = mmss(+at.value); };
  $('#vcOther', o).onclick = () => { if (info) URL.revokeObjectURL(info.url); file = info = null; prev.removeAttribute('src'); $('#vcPrevBox', o).hidden = true; drop.hidden = false; $('#vcFile', o).click(); };

  // хэштеги: счётчик и подсказки популярных тегов
  const tagsIn = $('#vcTags', o);
  const tagList = () => {
    const src = tagsIn.value + ' ' + ($('#vcCap', o).value.match(/#[\p{L}\p{N}_]{2,30}/gu) || []).join(' ');
    return [...new Set([...src.matchAll(/#?([\p{L}\p{N}_]{2,30})/gu)].map((m) => m[1].toLowerCase()))];
  };
  const drawTags = () => {
    const have = tagList();
    $('#vcTagsN', o).textContent = have.length > 10 ? `Тегов ${have.length} — сохранятся первые 10` : `Тегов: ${have.length} из 10. Можно писать и прямо в подписи через #.`;
    $('#vcSugg', o).innerHTML = popular.filter((t) => !have.includes(t.tag)).slice(0, 14)
      .map((t) => `<button type="button" class="chip tag" data-tag="${esc(t.tag)}">#${esc(t.tag)}${t.n ? ` <span class="muted num">${t.n}</span>` : ''}</button>`).join('');
  };
  tagsIn.addEventListener('input', drawTags);
  $('#vcCap', o).addEventListener('input', drawTags);
  $('#vcSugg', o).onclick = (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    tagsIn.value = (tagsIn.value.trim() + ' #' + b.dataset.tag).trim();
    drawTags();
  };

  // образы, треки и популярные теги грузятся параллельно
  const [lk, tr, tg] = await Promise.all([api('/me/looks').catch(() => ({ looks: [] })), api('/tracks').catch(() => ({ tracks: [] })), api('/tags').catch(() => ({ tags: [] }))]);
  looks = lk.looks; tracks = tr.tracks; popular = tg.tags;
  const lookSel = $('#vcLook', o);
  lookSel.innerHTML = `<option value="">Без привязки к образу</option>${looks.map((l) => `<option value="${l.id}">${esc(l.character || 'Без названия')}${l.fandom ? ' — ' + esc(l.fandom) : ''}</option>`).join('')}`;
  if (!looks.length) $('#vcLookHint', o).textContent = 'У вас пока нет фото готовых образов. Опубликуйте костюм — и видео можно будет привязать к нему.';
  lookSel.onchange = () => { $('#vcCharBox', o).hidden = !!lookSel.value; };
  drawTags();
  $('#vcTracks', o).innerHTML = `<label class="track"><input type="radio" name="trackId" value="" checked><span><b>Без музыки</b></span></label>
    ${tracks.map((t) => `<label class="track"><input type="radio" name="trackId" value="${t.id}"><span><b>${esc(t.title)}</b> — ${esc(t.artist)}<small>${esc(t.licenseName)}</small></span>
      <button type="button" class="iconbtn" data-listen="${t.id}" aria-label="Послушать «${esc(t.title)}»">${ic.play}</button></label>`).join('')}
    ${tracks.length ? '' : '<p class="muted small">Каталог музыки пока пуст. Мы добавляем только треки, права на которые подтверждены лицензией или разрешением автора.</p>'}`;
  let listen = null;
  $('#vcTracks', o).onclick = (e) => {
    const b = e.target.closest('[data-listen]');
    if (!b) return;
    e.preventDefault();
    const t = tracks.find((x) => x.id === b.dataset.listen);
    if (listen && listen.dataset.id === t.id && !listen.paused) { listen.pause(); b.innerHTML = ic.play; return; }
    listen?.pause();
    $$('[data-listen]', o).forEach((x) => (x.innerHTML = ic.play));
    listen = new Audio(t.url);
    listen.dataset.id = t.id;
    listen.play().catch(() => toast('Не удалось включить трек'));
    b.innerHTML = ic.pause;
  };

  const forget = S.keepForm(form, 'video', { lost: 'Видео нужно выбрать заново.' });
  form.onsubmit = async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!file) return fail('Выберите видео');
    if (!lookSel.value && !form.character.value.trim()) return fail('Выберите образ или напишите, какой это персонаж');
    const btn = $('#vcB', o);
    btn.disabled = true;
    listen?.pause();
    const prog = $('#vcProg', o);
    prog.hidden = false;
    const guard = (ev) => { ev.preventDefault(); ev.returnValue = ''; }; // закрытие вкладки прервёт загрузку — браузер переспросит
    addEventListener('beforeunload', guard);
    try {
      // обложка — выбранный кадр; ждём, пока плеер на него перемотается
      if (Math.abs(prev.currentTime - +at.value) > 0.2) await new Promise((r) => { prev.addEventListener('seeked', r, { once: true }); prev.currentTime = +at.value; });
      const poster = captureFrame(prev);
      const videoId = await uploadVideo(file, (p) => {
        $('#vcBar', o).style.width = Math.round(p * 100) + '%';
        $('#vcProgT', o).textContent = p < 1 ? `Загружаем видео… ${Math.round(p * 100)}%` : 'Публикуем…';
      });
      const fd = Object.fromEntries(new FormData(form));
      const { post } = await api('/posts', { body: {
        kind: 'video', videoId, duration: info.duration, slides: [{ image: poster, caption: '' }], lookId: fd.lookId,
        character: fd.character || '', fandom: fd.fandom || '', source: fd.source || '', charId: lookSel.value ? '' : form.dataset.charId || '',
        caption: fd.caption, tags: fd.tags, trackId: fd.trackId || '', sound: !!form.sound.checked,
      } });
      forget();
      URL.revokeObjectURL(info.url);
      closeOverlay({ silent: true });
      toast('Видео опубликовано');
      loadChars(true);
      location.hash = '#/process?f=video';
      setTimeout(() => openPost(post.id), 300);
    } catch (ex) {
      prog.hidden = true;
      btn.disabled = false;
      fail(ex.message);
    } finally { removeEventListener('beforeunload', guard); }
  };
}

// ---------- плеер ----------
// Видео играет со своей музыкой: трек запускается и останавливается вместе с роликом, перематывается вместе с ним
function videoHtml(p) {
  const v = p.video;
  return `<div class="vplayer"><video src="${esc(v.url)}" poster="${esc(p.slides[0]?.image || '')}" playsinline controls preload="metadata"
      aria-label="Видео: ${esc(p.character || 'процесс создания костюма')}" ${v.sound ? '' : 'muted'}></video>
    ${v.track ? `<audio src="${esc(v.track.url)}" preload="none" loop></audio>` : ''}</div>`;
}
const trackCredit = (t) => `<div class="vtrack small"><span aria-hidden="true">♪</span> <b>${esc(t.title)}</b> — ${esc(t.artist)} ·
  ${t.licenseUrl ? `<a class="link" href="${esc(t.licenseUrl)}" target="_blank" rel="noopener">${esc(t.licenseName)}</a>` : esc(t.licenseName)} ·
  <a class="link" href="${esc(t.sourceUrl)}" target="_blank" rel="noopener noreferrer">источник</a>
  <button type="button" class="btn sm ghost" data-music aria-pressed="true">Музыка вкл.</button></div>`;
function bindVideo(root, p) {
  const v = $('.vplayer video', root);
  if (!v) return;
  const a = $('.vplayer audio', root);
  let counted = false;
  const sync = () => { if (a && isFinite(a.duration) && a.duration > 0) a.currentTime = v.currentTime % a.duration; };
  v.addEventListener('play', () => {
    if (a) { sync(); a.play().catch(() => {}); }
    if (!counted && state.me && state.me.id !== p.authorId) {
      counted = true;
      api(`/posts/${p.id}/view`, { method: 'POST' }).then((r) => $$(`[data-views="${p.id}"]`).forEach((x) => (x.textContent = viewsText(r.views)))).catch(() => {});
    }
  });
  v.addEventListener('pause', () => a?.pause());
  v.addEventListener('ended', () => a?.pause());
  v.addEventListener('seeked', sync);
  a?.addEventListener('loadedmetadata', sync);
  const mb = $('[data-music]', root);
  if (mb && a) mb.onclick = () => {
    a.muted = !a.muted;
    mb.setAttribute('aria-pressed', String(!a.muted));
    mb.textContent = a.muted ? 'Музыка выкл.' : 'Музыка вкл.';
  };
  v.onerror = () => { if (v.error) $('.vplayer', root).insertAdjacentHTML('beforeend', '<p class="vp-err">Видео не открылось. Проверьте интернет или обновите страницу.</p>'); };
  return () => { v.pause(); a?.pause(); };
}
const viewsText = (n) => `${n} ${plural(n, 'просмотр', 'просмотра', 'просмотров')}`;

// Видео в карточке образа и ссылка из видео на образ
function lookBlock(extra) {
  if (extra?.look) return `<button type="button" class="look-link" data-open="${extra.look.id}">${extra.look.image ? `<img src="${esc(S.thumb(extra.look.image, 160))}" alt="" loading="lazy" decoding="async">` : ''}
    <span><small class="muted">Образ — фото готового костюма</small><b class="notranslate" translate="no">${esc(extra.look.character || 'Без названия')}</b></span></button>`;
  if (extra?.videos?.length) return `<div><h3 class="h4" style="margin-bottom:8px">Видео о создании · ${extra.videos.length}</h3>
    <div class="look-videos">${extra.videos.map((v) => `<button class="tile vtile" data-open="${v.id}" aria-label="Видео: ${esc(v.caption.slice(0, 60) || v.character || 'процесс')}, ${mmss(v.video?.duration || 0)}">
      <img src="${esc(S.thumb(v.slides[0]?.image, 160))}" alt="" loading="lazy" decoding="async"><span class="vbadge">${ic.play}${mmss(v.video?.duration || 0)}</span></button>`).join('')}</div></div>`;
  return '';
}
const tagChips = (tags) => (tags?.length ? `<div class="chips wrap">${tags.map((t) => `<a class="chip tag" href="#/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div>` : '');

// Лента по хэштегу
async function pageTagFeed(tag) {
  const clean = String(tag).replace(/^#/, '').toLowerCase().slice(0, 30);
  view().innerHTML = '<div class="skel" style="height:260px"></div>';
  const { posts } = await api('/feed?tag=' + encodeURIComponent(clean));
  view().innerHTML = `<div class="page-head"><div><h1>#${esc(clean)}</h1><p class="muted">${posts.length ? `${posts.length} ${plural(posts.length, 'публикация', 'публикации', 'публикаций')} с этим тегом` : 'Публикаций с этим тегом пока нет'}</p></div>
    <a class="btn" href="#/">Вся лента</a></div>
    ${posts.length ? `<div class="grid">${posts.map(card).join('')}</div>` : '<div class="empty"><p>Добавьте этот тег к своему видео или фото — оно появится здесь.</p></div>'}`;
  bindCards(view());
  document.title = `#${clean} — Cosplaygram`;
}

// ---------- каталог музыки (модераторы) ----------
async function adminTracks(box) {
  let data;
  try { data = await api('/admin/tracks'); } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  const { tracks, licenses } = data;
  box.innerHTML = `<p class="muted small">Добавляйте только треки с подтверждёнными правами: открытая лицензия, разрешающая коммерческое использование (CC0, CC BY, CC BY-SA), или письменное разрешение правообладателя. Треки «только некоммерческие» (NC) не подходят — у сайта есть платные подписки.</p>
    <div class="list">${tracks.map((t) => `<div class="item"><span style="flex:1;min-width:0"><b>${esc(t.title)}</b> — ${esc(t.artist)}
        <span class="meta" style="display:block">${esc(t.licenseName)} · <a class="link" href="${esc(t.sourceUrl)}" target="_blank" rel="noopener">источник</a> · в ${t.uses} ${plural(t.uses, 'видео', 'видео', 'видео')}${t.active ? '' : ' · скрыт'}</span></span>
      <button class="btn sm ghost" data-tact="${t.id}" data-on="${t.active ? '0' : '1'}">${t.active ? 'Скрыть' : 'Вернуть'}</button></div>`).join('') || '<p class="muted small">Треков пока нет.</p>'}</div>
    <form class="form" id="trF" style="margin-top:14px"><h3 class="h4">Добавить трек</h3>
      <div class="row"><div class="field"><label for="tr-t">Название</label><input class="input" id="tr-t" name="title" required maxlength="120"></div>
        <div class="field"><label for="tr-a">Исполнитель</label><input class="input" id="tr-a" name="artist" required maxlength="120"></div></div>
      <div class="field"><label for="tr-l">Лицензия</label><select class="input" id="tr-l" name="license">${Object.entries(licenses).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select></div>
      <div class="row"><div class="field"><label for="tr-s">Страница трека (источник)</label><input class="input" id="tr-s" name="sourceUrl" type="url" required placeholder="https://"></div>
        <div class="field"><label for="tr-lu">Текст лицензии <span class="muted">(необязательно)</span></label><input class="input" id="tr-lu" name="licenseUrl" type="url" placeholder="https://creativecommons.org/…"></div></div>
      <div class="field" id="trPermBox" hidden><label for="tr-p">Разрешение правообладателя</label><textarea class="input" id="tr-p" name="permission" maxlength="1000" placeholder="Кто разрешил, когда, где хранится письмо"></textarea></div>
      <div class="field"><label for="tr-f">Файл</label><input class="input" id="tr-f" type="file" accept="audio/mpeg,audio/ogg,audio/mp4,audio/wav" required></div>
      <p class="error" id="trE" role="alert" hidden></p><button class="btn primary">Добавить в каталог</button></form>`;
  $('#tr-l', box).onchange = (e) => { $('#trPermBox', box).hidden = e.target.value !== 'permission'; };
  $$('[data-tact]', box).forEach((b) => (b.onclick = async () => {
    try { await api(`/admin/tracks/${b.dataset.tact}/active`, { body: { active: b.dataset.on === '1' } }); adminTracks(box); } catch (e) { toast(e.message); }
  }));
  $('#trF', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, er = $('#trE', box), file = $('#tr-f', box).files[0];
    er.hidden = true;
    if (!file) { er.textContent = 'Выберите аудиофайл'; er.hidden = false; return; }
    if (file.size > 15 * 1024 * 1024) { er.textContent = 'Файл больше 15 МБ'; er.hidden = false; return; }
    const audio = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    const duration = await new Promise((r) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => r(a.duration || 0); a.onerror = () => r(0); a.src = URL.createObjectURL(file); });
    try {
      await api('/admin/tracks', { body: { ...Object.fromEntries(new FormData(f)), audio, duration } });
      toast('Трек добавлен в каталог');
      adminTracks(box);
    } catch (x) { er.textContent = x.message; er.hidden = false; }
  };
}
