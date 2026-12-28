// Доступ к профилю: «Забыли пароль», новый пароль по одноразовой ссылке, подтверждение опасных действий
// в админ-панели и журнал подозрительных входов. Вызывается из app.js.
const SUPPORT_MAIL = 'help@cosplaygram.com';
const PASSWORD_RULE = ['[name=password]', (v) => v.length >= 8, 'Пароль должен быть не короче 8 символов'];

// Экран в том же виде, что и вход: корона сверху, под ней форма
function accessScreen(title, inner) {
  document.body.classList.add('welcome');
  document.title = `${title} — Cosplaygram`;
  view().innerHTML = `<section class="wl" data-step="2">${CGSplash.html()}
    <div class="wl-panel"><a class="wl-back" href="${welcomeHash('login', { mail: true })}">${ic.back}Ко входу</a><h1 class="wl-title">${title}</h1><div id="acBox" class="stack">${inner}</div></div></section>`;
  state.cleanup = CGSplash.mount($('.wl-splash'), { spin: false });
  bindEyes(view());
  return $('#acBox');
}

async function pageForgot() {
  const pv = await getProviders();
  const social = [pv.google && 'Google', pv.telegram && 'Telegram'].filter(Boolean).join(' или ');
  const viaSocial = social ? `<p><b>Привязан ${social}?</b> Войдите через него и в течение 15 минут задайте новый пароль в настройках — старый не понадобится.</p>` : '';
  const noLetter = `<p class="muted">Почты в профиле нет или письмо не приходит? Напишите на <a class="link" href="mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent('Cosplaygram: забыли пароль')}">${SUPPORT_MAIL}</a>.</p>`;
  const viaMail = `<p><b>${social ? 'Другого входа нет?' : 'Напишите нам.'}</b> Письмо отправьте с почты, указанной в профиле, на <a class="link" href="mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent('Cosplaygram: забыли пароль')}">${SUPPORT_MAIL}</a>. В ответ придёт одноразовая ссылка. Пароль и коды не присылайте.</p>`;
  const box = accessScreen('Забыли пароль', pv.mail ? `<form class="form" id="fgF" novalidate>
      <div class="field"><label for="fg-m">Почта, указанная в профиле</label><input class="input" id="fg-m" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" required placeholder="name@mail.ru"></div>
      <p class="error" id="fgE" role="alert" hidden></p>
      <button class="btn primary lg block" type="submit">Прислать ссылку</button></form>
    ${viaSocial}${noLetter}` : viaSocial + viaMail);
  const form = $('#fgF', box);
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const problems = validateForm(form, [SIGNUP_RULES[0]]);
    if (problems.length) return showErr($('#fgE', box), problems[0] + '.');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('/password/forgot', { body: { email: $('#fg-m', box).value.trim() } });
      box.innerHTML = `<p role="status">Если на Cosplaygram есть профиль с почтой <b class="notranslate" translate="no">${esc($('#fg-m', box).value.trim())}</b>, мы отправили на неё ссылку. Она работает один раз и действует час.</p>
        <p class="muted">Письма нет? Проверьте папку «Спам».</p>`;
    } catch (x) { showErr($('#fgE', box), x.message); btn.disabled = false; }
  };
}

// Новый пароль по ссылке из письма или от поддержки
async function pageReset(token) {
  // ключ сразу убираем из адресной строки: он не останется в истории и на снимке экрана
  history.replaceState(history.state, '', '#/reset');
  let who;
  try { who = await api('/password/check', { body: { token } }); } catch (e) {
    accessScreen('Ссылка не сработала', `<p role="alert">${esc(e.message)}.</p><a class="btn block" href="#/forgot">Получить новую ссылку</a>`);
    return;
  }
  const box = accessScreen('Новый пароль', `<form class="form" id="rsF" novalidate>
    <p class="muted">Профиль ${nt('@' + who.username)}. После сохранения вы выйдете на всех других устройствах.</p>
    <input type="text" name="username" value="${esc(who.username)}" autocomplete="username" hidden>
    <div class="field"><label for="rs-p">Новый пароль</label>${pwField('rs-p', 'password', 'new-password', 'Не короче 8 символов')}</div>
    <p class="error" id="rsE" role="alert" hidden></p>
    <button class="btn primary lg block" type="submit">Сохранить и войти</button></form>`);
  $('#rsF', box).onsubmit = async (e) => {
    e.preventDefault();
    const problems = validateForm(e.target, [PASSWORD_RULE]);
    if (problems.length) return showErr($('#rsE', box), problems[0] + '.');
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const { user } = await api('/password/reset', { body: { token, password: $('#rs-p', box).value } });
      state.me = user;
      toast('Пароль изменён');
      await afterLogin();
      location.hash = '#/';
    } catch (x) { showErr($('#rsE', box), x.message); btn.disabled = false; }
  };
}

// Опасное действие в админ-панели: сервер просит ещё раз ввести пароль. Обещание выполняется после верного пароля
function confirmIdentity() {
  return new Promise((ok, fail) => {
    let done = false;
    const o = openOverlay(sheet('Подтвердите, что это вы', `<form class="form" id="cfF" novalidate>
      <p class="muted">Это действие доступно только после пароля. Полчаса мы больше не будем спрашивать.</p>
      <input type="text" name="username" value="${esc(state.me.username)}" autocomplete="username" hidden>
      <div class="field"><label for="cf-p">Ваш пароль</label>${pwField('cf-p', 'password', 'current-password', '')}</div>
      <p class="error" id="cfE" role="alert" hidden></p>
      <button class="btn primary lg block" type="submit">Продолжить</button></form>`), { onClose: () => { if (!done) fail(new Error('Действие отменено')); } });
    bindEyes(o);
    $('#cfF', o).onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api('/admin/confirm', { body: { password: $('#cf-p', o).value } });
        done = true;
        closeOverlay();
        ok();
      } catch (x) { showErr($('#cfE', o), x.message); btn.disabled = false; }
    };
  });
}

// Одноразовая ссылка для участника, который написал в поддержку: показываем её разработчику один раз
async function adminResetLink(u) {
  const { link } = await api(`/admin/users/${u.id}/reset`, { method: 'POST' });
  const o = openOverlay(sheet('Ссылка для нового пароля', `<div class="stack">
    <p>Для ${nt('@' + u.username)}. Отправьте её только на почту, указанную в профиле. Она работает один раз и действует час; участник получит уведомление.</p>
    <input class="input" id="rlV" readonly value="${esc(link)}" aria-label="Одноразовая ссылка">
    <button class="btn primary block" type="button" id="rlC">Скопировать</button></div>`));
  $('#rlC', o).onclick = async () => {
    $('#rlV', o).select();
    try { await navigator.clipboard.writeText(link); toast('Ссылка скопирована'); } catch { toast('Скопируйте выделенную ссылку'); }
  };
}
async function adminBackup() {
  const data = await api('/admin/backup');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `cosplaygram-backup-${data.createdAt.slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function drawSecurityLog(box) {
  const { log } = await api('/admin/security');
  box.innerHTML = log.map((l) => `<div class="item plain"><span style="min-width:0"><b>${esc(l.title)}</b>
    <span class="meta" style="display:block">${when(l.at)}${l.username ? ' · ' + nt('@' + l.username) : ''} · сеть ${esc(l.net)} · ${esc(l.agent)}</span></span></div>`).join('')
    || '<p class="muted small">За 30 дней ничего подозрительного.</p>';
}
