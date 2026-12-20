#!/usr/bin/env bash
# WAL-G with the backup settings loaded (ROADMAP P7-02; docs/adr/0056). PostgreSQL calls it as its
# archive_command and restore_command, and backup.sh and restore.sh use it, so every caller sees
# the same storage and key. Settings: backup.env next to this script, or the file BACKUP_ENV names.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
set -a
# shellcheck disable=SC1091
. "${BACKUP_ENV:-$here/backup.env}"
set +a
exec "${WALG_BIN:-/usr/local/bin/wal-g}" "$@"
