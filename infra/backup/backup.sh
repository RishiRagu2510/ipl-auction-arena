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
started=$(date +%s)
"$WALG" backup-push "$PGDATA"
"$WALG" delete retain FULL "${BACKUP_RETAIN_FULL:-30}" --confirm
# For the "no backup in 26 hours" alert (P7-04): a metrics file Grafana Alloy's textfile collector
# reads. Written whole, then moved into place, so it is never read half-written.
if [ -n "${BACKUP_METRICS_FILE:-}" ]; then
  finished=$(date +%s)
  tmp="$BACKUP_METRICS_FILE.$$"
  {
    echo "# HELP arena_backup_last_success_timestamp_seconds When the last full backup finished."
    echo "# TYPE arena_backup_last_success_timestamp_seconds gauge"
    echo "arena_backup_last_success_timestamp_seconds $finished"
    echo "# HELP arena_backup_last_duration_seconds How long the last full backup took."
    echo "# TYPE arena_backup_last_duration_seconds gauge"
    echo "arena_backup_last_duration_seconds $((finished - started))"
  } > "$tmp"
  mv "$tmp" "$BACKUP_METRICS_FILE"
fi
echo "[backup] $(date -u +%FT%TZ) done; backups now:"
"$WALG" backup-list
