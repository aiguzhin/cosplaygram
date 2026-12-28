// Письма сайта: сейчас одно — ссылка для сброса пароля.
// Почтовый ящик задаёт разработчик в админ-панели (или переменные SMTP_URL и MAIL_FROM).
// Пока ящика нет, письма не отправляются, а сайт честно предлагает другие способы вернуть доступ.
const nodemailer = require('nodemailer');

module.exports = function createMail(settings) {
  const cfg = () => (process.env.SMTP_URL
    ? { url: process.env.SMTP_URL, from: process.env.MAIL_FROM || '' }
    : settings.smtp_host && settings.smtp_user && settings.smtp_pass
      ? { host: settings.smtp_host, user: settings.smtp_user, pass: settings.smtp_pass, from: settings.smtp_user } : null);
  const connect = (c) => nodemailer.createTransport(c.url || {
    host: c.host.split(':')[0], port: Number(c.host.split(':')[1]) || 465, secure: (Number(c.host.split(':')[1]) || 465) === 465, requireTLS: true,
    auth: { user: c.user, pass: c.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  return {
    enabled: () => !!cfg(),
    // проверка ящика до сохранения: сервер отвечает и принимает логин
    check: (host, user, pass) => connect({ host, user, pass }).verify(),
    async send(to, subject, text) {
      const c = cfg();
      if (!c) return false;
      await connect(c).sendMail({ from: { name: 'Cosplaygram', address: c.from }, to, subject, text });
      return true;
    },
  };
};
