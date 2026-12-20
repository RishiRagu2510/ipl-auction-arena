#!/usr/bin/env bash
# The nightly full backup (ROADMAP P7-02; docs/adr/0056): a physical base backup of PostgreSQL with
# WAL-G, then old ones beyond BACKUP_RETAIN_FULL are removed (with the WAL only they needed).
# Together with continuous archiving (postgresql.backup.conf) it allows a restore to any moment.
# Run from cron once a night:   15 3 * * *  /opt/arena/backup/backup.sh >> /var/log/arena-backup.log 2>&1
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
set -a
# shellcheck disable=SC1091
. "${BACKUP_ENV:-$here/backup.env}"
set +a
WALG="$here/walg.sh"
echo "[backup] $(date -u +%FT%TZ) full backup of $PGDATA"
"$WALG" backup-push "$PGDATA"
"$WALG" delete retain FULL "${BACKUP_RETAIN_FULL:-30}" --confirm
echo "[backup] $(date -u +%FT%TZ) done; backups now:"
"$WALG" backup-list
