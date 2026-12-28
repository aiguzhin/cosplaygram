#!/usr/bin/env bash
# Ночная копия базы в /opt/backups, старше 14 дней удаляются
set -euo pipefail
# в копиях — вся база, поэтому читать их может только root
umask 077
mkdir -p /opt/backups
chmod 700 /opt/backups
cd /opt/cosplaygram
docker compose exec -T db pg_dump -U cosplaygram cosplaygram | gzip > "/opt/backups/cosplaygram-$(date +%F).sql.gz"
find /opt/backups -name 'cosplaygram-*.sql.gz' -mtime +14 -delete
# видео и треки с диска сервера (если они не во внешнем хранилище); копии старше 7 дней удаляются — файлы большие
docker compose exec -T app sh -c 'cd /app/data/media 2>/dev/null && tar -cz . || true' > "/opt/backups/cosplaygram-media-$(date +%F).tar.gz"
find /opt/backups -name 'cosplaygram-media-*.tar.gz' -mtime +7 -delete
echo "$(date '+%F %T') копия готова"
