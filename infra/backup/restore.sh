#!/usr/bin/env bash
# Restores PostgreSQL from the backups (ROADMAP P7-02; docs/adr/0056): the latest full backup, then
# every archived change up to the end (or to RECOVERY_TARGET_TIME, e.g. "2026-12-20 18:05:00+00").
# Run as the postgres user, with PostgreSQL stopped and PGDATA empty or absent:
#   RECOVERY_TARGET_TIME="..." ./restore.sh
# Afterwards start the game server as usual: a running auction is rebuilt from PostgreSQL when its
# creator presses Start again (Valkey is not backed up; owner decision 20 December 2026), and
# matchdays carry on by themselves.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
set -a
# shellcheck disable=SC1091
. "${BACKUP_ENV:-$here/backup.env}"
set +a
WALG="$here/walg.sh"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/18/bin}"
PSQL="${PSQL:-$PG_BIN/psql}"
if [ -d "$PGDATA" ] && [ -n "$(ls -A "$PGDATA" 2>/dev/null)" ]; then
  echo "[restore] $PGDATA is not empty: move it aside first" >&2
  exit 1
fi
mkdir -p "$PGDATA" && chmod 700 "$PGDATA"
echo "[restore] $(date -u +%FT%TZ) fetching the latest full backup"
"$WALG" backup-fetch "$PGDATA" LATEST
# Replay the archived changes, then become a normal server.
{
  echo "restore_command = '$WALG wal-fetch %f %p'"
  echo "recovery_target_action = 'promote'"
  if [ -n "${RECOVERY_TARGET_TIME:-}" ]; then echo "recovery_target_time = '$RECOVERY_TARGET_TIME'"; fi
} >> "$PGDATA/postgresql.auto.conf"
touch "$PGDATA/recovery.signal"
echo "[restore] starting PostgreSQL to replay the archived changes"
"$PG_BIN/pg_ctl" -D "$PGDATA" -l "${RESTORE_LOG:-$PGDATA/../restore.log}" ${PG_CTL_OPTS:+-o "$PG_CTL_OPTS"} -w -t 3600 start
# Wait until recovery has finished and the server accepts writes.
for _ in $(seq 1 3600); do
  if [ "$("$PSQL" -Atc 'SELECT pg_is_in_recovery()' postgres 2>/dev/null)" = "f" ]; then
    echo "[restore] $(date -u +%FT%TZ) done: PostgreSQL is up and writable"
    exit 0
  fi
  sleep 1
done
echo "[restore] recovery did not finish within an hour" >&2
exit 1
