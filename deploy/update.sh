#!/usr/bin/env bash
# Подтягивает новую версию с GitHub и перезапускает сайт, только если что-то изменилось
set -euo pipefail
# Старый адрес cosplaygram.onrender.com больше не будим: круглосуточная работа съедала почти все
# бесплатные часы Render (750 в месяц на все сайты аккаунта). Он просыпается сам, когда кто-то
# открывает старую ссылку, и пересылает на cosplaygram.kz.
cd /opt/cosplaygram
mkdir -p .ops
# сборка может идти дольше пяти минут — вторую рядом не запускаем
exec 8>.ops/update.lock
flock -n 8 || exit 0
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || git reset -q --hard origin/main
WANT=$(git rev-parse HEAD)
# .ops/deployed — какая версия действительно запущена: если сборка сорвалась, через пять минут попробуем снова
if [ "$(cat .ops/deployed 2>/dev/null)" != "$WANT" ]; then
  chmod +x deploy/*.sh
  # --pull берёт свежий образ Node с исправлениями безопасности; если реестр недоступен, собираем на том, что есть
  docker compose build --pull app || docker compose build app
  docker compose up -d
  echo "$WANT" > .ops/deployed
  docker image prune -f >/dev/null
  echo "$(date '+%F %T') обновлено до $(git rev-parse --short HEAD)"
fi
# Разовые действия на сервере (снять ICity, подключить cosplaygram.com) — см. deploy/ops.sh
[ -f deploy/ops.sh ] && bash deploy/ops.sh >> /var/log/cosplaygram-ops.log 2>&1 || true
