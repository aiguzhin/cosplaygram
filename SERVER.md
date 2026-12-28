# Общий сервер ps.kz (212.116.235.159) — читать перед любыми правками сервера

На одном сервере работают два сайта: **Cosplaygram** (cosplaygram.com, второй адрес cosplaygram.kz пересылает на него) и **Bilim Arena** (bilimarena.com).
ICity (inclusivecity.uk) снят с сервера 25.12.2026: его файлы, настройки и сервисы — в `/opt/archive/icity-<дата>`, ничего не удалено.
Разовые действия на сервере выполняет `deploy/ops.sh` (его запускает `update.sh`), журнал — `/var/log/cosplaygram-ops.log`.
У них ОДИН вход https — контейнер `cosplaygram-caddy-1` (каталог `/opt/cosplaygram`).

- Его `docker-compose.override.yml` (создан установщиком Bilim Arena) подключает `/opt/edge/Caddyfile`:
  `import /etc/caddy/base.caddy` (= `deploy/Caddyfile` Cosplaygram) и `import /etc/caddy/sites/*.caddy` (= `/opt/edge/sites`).
- Каждый сайт — СВОЙ файл в `/opt/edge/sites` (сейчас `bilim-arena.caddy`). Чужие файлы не удалять и не перезаписывать,
  override и `/opt/edge/Caddyfile` целиком не переписывать (14.11.2026 так на 8 часов пропал ICity).
- После любой правки: `docker exec cosplaygram-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`,
  затем `caddy reload` и проверка ВСЕХ сайтов:
  `for d in cosplaygram.com cosplaygram.kz bilimarena.com; do curl -sk -o /dev/null -w "$d %{http_code}\n" --resolve $d:443:127.0.0.1 https://$d/; done`
- Переезд на другой сервер: установить сайт там (`deploy/install.sh`), затем восстановить последнюю копию —
  `gunzip -c /opt/backups/cosplaygram-<дата>.sql.gz | docker compose exec -T db psql -U cosplaygram cosplaygram` — и распаковать архив с видео в том `media`.
  Копии и `.env` читает только root, передавать их можно только по ssh.
- Главный адрес — `CANONICAL_URL` в `.env`; все адреса Cosplaygram перечислены в `DOMAIN` (`.env`), Caddy выпускает сертификаты сам.
- Смена главного адреса не выкидывает людей из профилей: старый адрес выдаёт одноразовый пропуск на минуту, новый меняет его на тот же сеанс (`move.js`).
