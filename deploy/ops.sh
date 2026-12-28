#!/usr/bin/env bash
# Действия на сервере, которые нужно выполнить один раз (или дождаться условия).
# Запускается из update.sh каждые 5 минут (cron, root), журнал — /var/log/cosplaygram-ops.log.
# Каждый шаг безопасно запускать повторно; сделанное отмечается файлом в /opt/cosplaygram/.ops.
# Правила общего сервера — в SERVER.md: чужие сайты не трогать, после правки Caddy проверять все сайты.
set -uo pipefail
CG=/opt/cosplaygram
OPS=$CG/.ops
mkdir -p "$OPS"
exec 9>"$OPS/lock"
flock -n 9 || exit 0
cd "$CG" || exit 0

log() { echo "$(date '+%F %T') ops: $*"; }
caddy_id() { docker compose ps -q caddy 2>/dev/null; }
# Отвечает ли сайт через наш Caddy. Сертификат проверяется по-настоящему (без -k).
https_ok() { curl -fsS --max-time 15 --resolve "$1:443:127.0.0.1" -o /dev/null "https://$1${2:-/}" 2>/dev/null; }
caddy_reload() {
  local c; c=$(caddy_id); [ -n "$c" ] || return 1
  docker exec "$c" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || return 1
  docker exec "$c" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
}
env_get() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2-; }
env_set() {
  if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi
}
IP=$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')

# ---------- 1. ICity (inclusivecity.uk) больше не живёт на этом сервере ----------
# Ничего не удаляется: файлы, настройки и сервисы переносятся в /opt/archive/icity-<дата>,
# чтобы ICity можно было вернуть. Cosplaygram и Bilim Arena не трогаются.
if [ ! -f "$OPS/icity-removed" ]; then
  if grep -qs "Caddyfile.icity" docker-compose.override.yml; then
    log "ICity подключён по старой схеме (Caddyfile.icity) — сам не снимаю, нужен человек"
  else
    A=/opt/archive/icity-$(date +%F)
    mkdir -p "$A" && chmod 700 /opt/archive "$A"
    log "ICity: останавливаю и переношу в $A"
    systemctl disable --now icity-update.timer icity.service >/dev/null 2>&1 || true
    SITE=/opt/edge/sites/inclusivecity.caddy
    if [ -f "$SITE" ]; then
      mv "$SITE" "$A/"
      if ! caddy_reload; then
        mv "$A/inclusivecity.caddy" "$SITE"; caddy_reload
        log "ICity: Caddy не принял настройку без ICity — вернул как было"
      fi
    fi
    if [ ! -f "$SITE" ]; then
      for f in /etc/systemd/system/icity.service /etc/systemd/system/icity-update.service /etc/systemd/system/icity-update.timer /usr/local/bin/icity-update /etc/icity.env; do
        [ -e "$f" ] && mv "$f" "$A/"
      done
      [ -d /opt/icity ] && mv /opt/icity "$A/app"
      systemctl daemon-reload
      if command -v ufw >/dev/null; then ufw delete allow from 172.16.0.0/12 to any port 3010 proto tcp >/dev/null 2>&1 || true; fi
      touch "$OPS/icity-removed"
      log "ICity снят с сервера"
    fi
  fi
fi

# ---------- 2. Caddy обслуживает и cosplaygram.com, и cosplaygram.kz ----------
WANT="cosplaygram.com, www.cosplaygram.com, cosplaygram.kz, www.cosplaygram.kz, http://$IP"
if [ -n "$IP" ] && [ "$(env_get DOMAIN)" != "$WANT" ]; then
  cp -a .env "$OPS/env.before-com"
  env_set DOMAIN "$WANT"
  log "Caddy: добавляю cosplaygram.com"
  docker compose up -d --no-deps caddy >/dev/null 2>&1
  ok=0
  for i in $(seq 1 12); do https_ok cosplaygram.kz /healthz && { ok=1; break; }; sleep 5; done
  if [ $ok = 0 ]; then
    cp -a "$OPS/env.before-com" .env
    docker compose up -d --no-deps caddy >/dev/null 2>&1
    log "Caddy: после добавления .com перестал отвечать cosplaygram.kz — вернул как было"
  fi
fi

# ---------- 3. Главный адрес — cosplaygram.com, cosplaygram.kz пересылает туда ----------
# Переключаем, только когда .com уже смотрит на этот сервер и у него есть настоящий сертификат https.
if [ ! -f "$OPS/canonical-com" ]; then
  DNS=$(getent ahostsv4 cosplaygram.com 2>/dev/null | awk '{print $1; exit}')
  # Пока домен не работал, Caddy всё реже пробовал получить сертификат (пауза доходит до нескольких часов).
  # Домен заработал, а сертификата ещё нет — перезапускаем Caddy, чтобы он попробовал сразу; не чаще раза в час
  if [ -n "$IP" ] && [ "$DNS" = "$IP" ] && ! https_ok cosplaygram.com /healthz && [ -z "$(find "$OPS/com-cert-try" -mmin -60 2>/dev/null)" ]; then
    touch "$OPS/com-cert-try"
    log "cosplaygram.com смотрит на сервер: прошу сертификат"
    docker compose restart caddy >/dev/null 2>&1
    for i in $(seq 1 18); do https_ok cosplaygram.com /healthz && break; sleep 5; done
    for d in cosplaygram.kz bilimarena.com; do https_ok "$d" / || log "Внимание: после перезапуска Caddy не отвечает $d"; done
  fi
  if [ -n "$IP" ] && [ "$DNS" = "$IP" ] && https_ok cosplaygram.com /healthz; then
    cp -a .env "$OPS/env.before-canonical"
    env_set CANONICAL_URL https://cosplaygram.com
    log "Главный адрес: cosplaygram.com"
    docker compose up -d --no-deps app >/dev/null 2>&1
    ok=0
    for i in $(seq 1 24); do
      to=$(curl -sS --max-time 10 --resolve cosplaygram.kz:443:127.0.0.1 -o /dev/null -w '%{redirect_url}' https://cosplaygram.kz/ 2>/dev/null)
      if [ "${to#https://cosplaygram.com}" != "$to" ] && https_ok cosplaygram.com /; then ok=1; break; fi
      sleep 5
    done
    if [ $ok = 1 ]; then touch "$OPS/canonical-com"; log "cosplaygram.kz пересылает на cosplaygram.com"
    else
      cp -a "$OPS/env.before-canonical" .env; docker compose up -d --no-deps app >/dev/null 2>&1
      log "Переключение на .com не прошло проверку — вернул cosplaygram.kz"
    fi
  fi
fi

# ---------- 4. Настройки и копии базы читает только root; код переезда больше не нужен ----------
if [ ! -f "$OPS/hardened" ]; then
  sed -i '/^MIGRATE_CODE=/d' .env
  chmod 600 .env
  chmod 700 "$OPS" && chmod 600 "$OPS"/env.* 2>/dev/null
  if [ -d /opt/backups ]; then chmod 700 /opt/backups; find /opt/backups -name 'cosplaygram-*' -type f -exec chmod 600 {} +; fi
  touch "$OPS/hardened"
  log "Права на .env и резервные копии: только root; код переезда удалён"
fi
exit 0
