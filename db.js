// Слой базы данных Cosplaygram.
// С переменной DATABASE_URL — настоящий PostgreSQL (Supabase, Render, Neon…).
// Без неё — встроенный PostgreSQL (PGlite) в папке data/, удобно для локальной разработки.
const path = require('path');
const fs = require('fs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT,
  name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  specialty TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  avatar_id TEXT,
  color TEXT NOT NULL DEFAULT 'lapis',
  role TEXT NOT NULL DEFAULT 'user',
  demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  owner_id TEXT,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'costume',
  character TEXT NOT NULL DEFAULT '',
  fandom TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  materials TEXT NOT NULL DEFAULT '[]',
  hours INTEGER NOT NULL DEFAULT 0,
  demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created_at DESC);
CREATE TABLE IF NOT EXISTS post_images (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  image_id TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (post_id, idx)
);
CREATE TABLE IF NOT EXISTS likes (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS saves (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_id TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'other',
  city TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  place TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'festival',
  link TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_room ON messages(room, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  post_id TEXT,
  thread_id TEXT,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS dms (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS dms_from ON dms(from_id, to_id, created_at);
CREATE INDEX IF NOT EXISTS dms_to ON dms(to_id, read);
CREATE TABLE IF NOT EXISTS msg_reactions (
  msg_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (msg_id, user_id)
);
CREATE TABLE IF NOT EXISTS chat_themes (
  conv TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL,
  set_by TEXT,
  updated_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (conv, user_id)
);
CREATE TABLE IF NOT EXISTS event_going (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS char_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS posts_char ON posts(char_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT '';
ALTER TABLE threads ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS socials TEXT NOT NULL DEFAULT '{}';
ALTER TABLE events ADD COLUMN IF NOT EXISTS major BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE images ADD COLUMN IF NOT EXISTS url TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS orders_open BOOLEAN NOT NULL DEFAULT FALSE;
-- Кто человек на сайте: косплеер, мастер, фотограф, организатор или зритель. Заказы принимают только мастера и фотографы
ALTER TABLE users ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT '';
-- Своя шапка профиля (картинка). Без неё шапка просто в цветах сайта
ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_id TEXT;
UPDATE users SET kind = CASE WHEN orders_open THEN 'master' ELSE 'cosplayer' END WHERE kind = '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
-- До какого момента действует подписка; 0 — без срока. plan_log — история: что, до когда, кто и почему включил
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_until DOUBLE PRECISION NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS plan_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL,
  until DOUBLE PRECISION NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_log_user ON plan_log(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'KZT',
  days INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS services_user ON services(user_id);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id TEXT,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  budget TEXT NOT NULL DEFAULT '',
  deadline TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_master ON orders(master_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_client ON orders(client_id, created_at DESC);
CREATE TABLE IF NOT EXISTS reviews (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  master_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS reviews_master ON reviews(master_id, created_at DESC);
CREATE TABLE IF NOT EXISTS event_results (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  nomination TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS results_event ON event_results(event_id);
CREATE INDEX IF NOT EXISTS results_user ON event_results(user_id);
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'place',
  event TEXT NOT NULL,
  year TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS ach_user ON achievements(user_id);
CREATE TABLE IF NOT EXISTS char_covers (
  char_id TEXT PRIMARY KEY,
  image_id TEXT NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL
);
-- Происхождение обложки персонажа. Обложка показывается, только если это фото косплея
-- с указанными автором, лицензией и источником (старые обложки без этих данных скрыты до проверки)
ALTER TABLE char_covers ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT '';
ALTER TABLE char_covers ADD COLUMN IF NOT EXISTS author TEXT NOT NULL DEFAULT '';
ALTER TABLE char_covers ADD COLUMN IF NOT EXISTS license TEXT NOT NULL DEFAULT '';
ALTER TABLE char_covers ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT '';
-- Без этих индексов лента, профили и форум просматривают таблицы целиком
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, created_at);
CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id);
CREATE INDEX IF NOT EXISTS replies_thread ON replies(thread_id, created_at);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DOUBLE PRECISION NOT NULL
);
-- Обращения о фото (неверная подпись, просьба убрать) может оставить и гость — например, автор фото без аккаунта
ALTER TABLE reports ALTER COLUMN reporter_id DROP NOT NULL;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS contact TEXT NOT NULL DEFAULT '';
-- Вход через Google, Telegram и т. п.: какой внешний аккаунт к какому участнику привязан
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS identities_user ON identities (user_id);
-- Свои персонажи участников: тема оформления из фото их косплея
CREATE TABLE IF NOT EXISTS custom_themes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  fandom TEXT NOT NULL DEFAULT '',
  cat TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'dark',
  bg TEXT NOT NULL,
  accent TEXT NOT NULL,
  accent2 TEXT NOT NULL,
  font TEXT NOT NULL DEFAULT 'Unbounded',
  pattern TEXT NOT NULL DEFAULT 'dots',
  image_id TEXT,
  status TEXT NOT NULL DEFAULT 'private',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS custom_themes_owner ON custom_themes (owner_id);
-- ===== Безопасность сообщества (блокировки, приватность, жалобы, модерация) =====
-- Кто может писать в личку: mutual — взаимные подписки, followers — подписчики, none — только те, кому человек написал сам
ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_policy TEXT NOT NULL DEFAULT 'mutual';
-- Кто может комментировать работы: all — все участники, friends — взаимные подписки, none — никто
ALTER TABLE users ADD COLUMN IF NOT EXISTS comment_policy TEXT NOT NULL DEFAULT 'all';
-- Кто видит профиль и работы: all — все, включая гостей; members — только участники; friends — взаимные подписки.
-- У существующих профилей остаётся 'all' (как было); новые профили по умолчанию 'members' (см. /api/register)
ALTER TABLE users ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'all';
ALTER TABLE users ADD COLUMN IF NOT EXISTS city_visible BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
-- «Без звука»: уведомления и счётчик непрочитанных от этого человека не приходят, сообщения доходят
CREATE TABLE IF NOT EXISTS mutes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, target_id)
);
-- Личное сообщение от заблокированного: хранится у отправителя, но получателю не показывается
ALTER TABLE dms ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;
-- Удаление «у всех»: текст стирается, остаётся отметка «Сообщение удалено»
ALTER TABLE dms ADD COLUMN IF NOT EXISTS deleted_at DOUBLE PRECISION;
ALTER TABLE dms ADD COLUMN IF NOT EXISTS deleted_by TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at DOUBLE PRECISION;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_by TEXT;
-- Голосовые сообщения: запись хранится отдельно, сообщение ссылается на неё.
-- peaks — 48 цифр 0–9, форма волны для плеера (считается в браузере при записи)
CREATE TABLE IF NOT EXISTS voices (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  duration REAL NOT NULL,
  peaks TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
-- Запросы на переписку, как в Instagram. dm_accepted: user_id принимает сообщения от other_id
-- (сам написал ему, принял запрос, общий заказ или тот подходит под настройку «кто может писать напрямую»).
-- Сообщение от того, кого получатель не принял, — запрос: лежит в папке «Запросы», без отметки «Просмотрено».
CREATE TABLE IF NOT EXISTS dm_accepted (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, other_id)
);
-- «Удалить переписку у себя»: сообщения до этого момента человеку больше не показываются
CREATE TABLE IF NOT EXISTS dm_cleared (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  before DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, other_id)
);
-- Принимать ли запросы от тех, кто не может писать напрямую
ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_requests BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE dms ADD COLUMN IF NOT EXISTS voice_id TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_id TEXT NOT NULL DEFAULT '';
-- История в личном сообщении: ответ её автору или пересылка другому человеку
ALTER TABLE dms ADD COLUMN IF NOT EXISTS story_id TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS story_likes (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (story_id, user_id)
);
-- Жалобы: категория, приоритет, снимок содержимого на момент жалобы (виден только модераторам), итог
ALTER TABLE reports ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'other';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS target_user_id TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolved_at DOUBLE PRECISION;
CREATE INDEX IF NOT EXISTS reports_open ON reports(resolved, priority DESC, created_at);
-- Временный запрет писать (час, день, неделя)
CREATE TABLE IF NOT EXISTS restrictions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until DOUBLE PRECISION NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  by_id TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  lifted_at DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS restrictions_user ON restrictions(user_id, until);
-- Журнал действий модераторов: кто, когда, что и по какой категории. Снимок удалённого — для обжалования
CREATE TABLE IF NOT EXISTS mod_log (
  id TEXT PRIMARY KEY,
  mod_id TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  snapshot TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS mod_log_target ON mod_log(target_user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  log_id TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at DOUBLE PRECISION NOT NULL,
  decided_at DOUBLE PRECISION,
  decided_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS appeals_once ON appeals(log_id);
-- Сеансы: браузер и система одной строкой («Chrome, Android») и время последней активности — для списка сеансов
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS agent TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS seen_at DOUBLE PRECISION;
-- Ключ сеанса хранится отпечатком sha256 (64 знака). Старые ключи (48 знаков) переводятся один раз, вход у людей сохраняется
UPDATE sessions SET sid = encode(sha256(convert_to(sid, 'UTF8')), 'hex') WHERE length(sid) = 48;
-- Как вошёл человек (password, google, telegram, reset) и когда администратор подтвердил себя паролем
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS via TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS confirmed_at DOUBLE PRECISION NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
-- Одноразовые ссылки для сброса пароля: в базе только отпечаток ключа из ссылки
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  expires_at DOUBLE PRECISION NOT NULL,
  by_id TEXT
);
-- Журнал подозрительных входов: видит только разработчик, хранится 30 дней, вместо адреса — сеть (95.56.12.x)
CREATE TABLE IF NOT EXISTS security_log (
  id TEXT PRIMARY KEY,
  at DOUBLE PRECISION NOT NULL,
  kind TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  net TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS security_log_at ON security_log(at DESC);
-- Настройки сайта, которые разработчик меняет в админ-панели (ключи входа и т. п.)
-- ===== Видео о создании косплея и музыка =====
-- Файлы видео и треков: во внешнем хранилище (url) или на диске сервера (path, папка MEDIA_DIR)
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  url TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL
);
-- Видео-публикация — это обычный пост (kind = 'video'): обложка — его первое фото,
-- лайки, комментарии и сохранения работают как у фото. look_id — образ (пост-костюм автора), к которому привязано видео
ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_id TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_dur REAL NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_sound BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS look_id TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS track_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS posts_look ON posts(look_id);
CREATE TABLE IF NOT EXISTS post_views (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
-- Каталог музыки: только треки с подтверждёнными правами (лицензия, источник, разрешение), добавляют модераторы
CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  license TEXT NOT NULL,
  license_url TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  permission TEXT NOT NULL DEFAULT '',
  media_id TEXT NOT NULL,
  duration REAL NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at DOUBLE PRECISION NOT NULL
);
-- ===== Параметры мероприятий, съёмок и баттлов =====
-- date — первая (или единственная) дата, по ней сортировка. Гибкие даты: date_mode = 'range' (date … date_end)
-- или 'options' (одна из дат date_options, JSON-массив). Время — 'ЧЧ:ММ' по местному времени площадки
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_mode TEXT NOT NULL DEFAULT 'exact';
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_end TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_options TEXT NOT NULL DEFAULT '[]';
ALTER TABLE events ADD COLUMN IF NOT EXISTS start_time TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS end_time TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS duration_min INTEGER NOT NULL DEFAULT 0;
-- Регламент: fixed — правила окончательные, may_change — возможны изменения, preliminary — предварительная программа
ALTER TABLE events ADD COLUMN IF NOT EXISTS rules_mode TEXT NOT NULL DEFAULT 'fixed';
ALTER TABLE events ADD COLUMN IF NOT EXISTS rules_url TEXT NOT NULL DEFAULT '';
-- обложка афиши: необязательная картинка мероприятия
ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_id TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS schedule TEXT NOT NULL DEFAULT '[]';
ALTER TABLE events ADD COLUMN IF NOT EXISTS conditions TEXT NOT NULL DEFAULT '';
-- Лимит участников (0 — без лимита) и статус: '' — по датам; open/closed — регистрация; postponed; cancelled
ALTER TABLE events ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at DOUBLE PRECISION;
-- Заявки участников и билеты: '' — не указано, soon — ещё не открыты, open — открыты, closed — закрыты (распроданы)
ALTER TABLE events ADD COLUMN IF NOT EXISTS apply_state TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS apply_url TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS tickets_state TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS tickets_url TEXT NOT NULL DEFAULT '';
-- Кто попросил сообщить, когда откроются заявки и билеты, объявят время и расписание
CREATE TABLE IF NOT EXISTS event_watch (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
-- Уведомление о мероприятии: event_id — какое, note — что изменилось (коды через запятую)
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_id TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
-- ===== Локации для съёмок =====
-- access: free — свободный вход, paid — платно, permission — по договорённости или с разрешения
-- setting: outdoor — на улице, studio — фотостудия
CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  setting TEXT NOT NULL DEFAULT 'outdoor',
  access TEXT NOT NULL DEFAULT 'free',
  price_note TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  step_free BOOLEAN NOT NULL DEFAULT FALSE,
  map_url TEXT NOT NULL DEFAULT '',
  image_id TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS places_city ON places(country, city);
-- Фото залов и видов: [{ id, caption }], первое — обложка (она же в image_id). Теги — для поиска по настроению.
-- booking_url — Instagram студии или её страница записи
-- ширина ÷ высота: лента сразу отводит под фото место нужной формы. 0 — ещё не посчитано, -1 — не удалось прочитать
ALTER TABLE images ADD COLUMN IF NOT EXISTS ratio DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE places ADD COLUMN IF NOT EXISTS photos TEXT NOT NULL DEFAULT '[]';
ALTER TABLE places ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE places ADD COLUMN IF NOT EXISTS booking_url TEXT NOT NULL DEFAULT '';
-- Типа «в помещении» больше нет: закрытые площадки — это фотостудии
UPDATE places SET setting = 'studio' WHERE setting = 'indoor';
-- ===== Прокат и барахолка =====
-- kind: sale — продажа (состояние; статус «продано»), rent — прокат (цена за день, залог, даты доступности; статус «сдан»)
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'costume',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'KZT',
  condition TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  deposit INTEGER NOT NULL DEFAULT 0,
  available_from TEXT NOT NULL DEFAULT '',
  available_to TEXT NOT NULL DEFAULT '',
  delivery TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  images TEXT NOT NULL DEFAULT '[]',
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS listings_kind ON listings(kind, status, created_at DESC);
-- ===== Заказы: когда менялся статус и срок, который назвал мастер =====
ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at DOUBLE PRECISION;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS done_at DOUBLE PRECISION;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS master_deadline TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`;

// Postgres по адресу (Supabase, Render и т. п.)
function pgPool(url) {
  const { Pool, types } = require('pg');
  types.setTypeParser(20, (v) => Number(v)); // bigint → number
  // без SSL: локальная база или база в соседнем контейнере на том же сервере (docker compose).
  // Удалённая база — только с настоящим сертификатом; DB_SSL_NO_VERIFY=1 отключает проверку, если у базы он самодельный
  const local = /localhost|127\.0\.0\.1|@db[:/]|sslmode=disable/.test(url);
  const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: process.env.DB_SSL_NO_VERIFY !== '1' }, max: 5 });
  return {
    query: async (sql, params = []) => (await pool.query(sql, params)).rows,
    exec: async (sql) => { await pool.query(sql); },
    end: () => pool.end(),
  };
}

// Основная база: NEW_DATABASE_URL (Neon, после переезда) → DATABASE_URL (Render) → локальная PGlite
async function connect() {
  let query, exec, kind;
  const url = process.env.NEW_DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
  if (url) {
    ({ query, exec } = pgPool(url));
    kind = process.env.NEW_DATABASE_URL || process.env.SUPABASE_DB_URL ? 'новая база (Neon)' : 'postgres';
  } else {
    const dir = process.env.DATA_DIR || path.join(__dirname, 'data', 'pg');
    fs.mkdirSync(dir, { recursive: true });
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite(dir);
    await db.waitReady;
    query = async (sql, params = []) => (await db.query(sql, params)).rows;
    exec = async (sql) => { await db.exec(sql); };
    kind = 'pglite';
  }
  await exec(SCHEMA);
  return { query, exec, kind };
}

// Перенос всех данных из старой базы в новую (по порядку, чтобы не сломать связи между таблицами)
const TABLES = ['users', 'sessions', 'images', 'voices', 'posts', 'post_images', 'likes', 'saves', 'comments', 'follows', 'stories', 'story_likes',
  'threads', 'replies', 'events', 'event_going', 'event_watch', 'event_results', 'achievements', 'messages', 'notifications', 'reports',
  'dms', 'msg_reactions', 'chat_themes', 'char_covers', 'services', 'orders', 'reviews', 'identities', 'settings', 'custom_themes',
  'blocks', 'mutes', 'restrictions', 'mod_log', 'appeals', 'dm_accepted', 'dm_cleared', 'media', 'post_views', 'tracks', 'places', 'listings', 'plan_log'];
async function copyAll(src, dst, log = console.log) {
  for (const t of TABLES) {
    const [ex] = await src.query('SELECT to_regclass($1) AS r', ['public.' + t]);
    if (!ex.r) continue;
    const cols = (await dst.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [t])).map((r) => r.column_name);
    const size = t === 'images' || t === 'voices' ? 10 : 400;
    let off = 0;
    for (;;) {
      const rows = await src.query(`SELECT * FROM ${t} ORDER BY 1 LIMIT ${size} OFFSET ${off}`);
      if (!rows.length) break;
      const use = Object.keys(rows[0]).filter((c) => cols.includes(c));
      const vals = [];
      const ph = rows.map((r, i) => '(' + use.map((c, j) => { vals.push(r[c]); return '$' + (i * use.length + j + 1); }).join(',') + ')').join(',');
      await dst.query(`INSERT INTO ${t} (${use.join(',')}) VALUES ${ph} ON CONFLICT DO NOTHING`, vals);
      off += rows.length;
    }
    log(`  перенесено: ${t} — ${off}`);
  }
}

module.exports = { connect, pgPool, copyAll, TABLES };
