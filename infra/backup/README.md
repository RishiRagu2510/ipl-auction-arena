# Backups and restore (ROADMAP P7-02)

> This is for a database server of our own. The live database on Render is backed up from the owner's
> Mac with `pnpm live:backup` (`docs/adr/0073`),
> every night with `pnpm live:nightly on` (`docs/adr/0074`).

Why it is built this way: `docs/adr/0056-backup-and-restore.md`. The owner's targets (20 December
2026): **at most 5 minutes of play lost, and the game serving again within 1 hour.**

| What | How |
| --- | --- |
| PostgreSQL | A full physical backup every night, plus every change (WAL) archived as it happens, so it can be restored to any moment. Tool: WAL-G v3.0.10. |
| Valkey | **Not backed up.** A running auction is rebuilt from PostgreSQL when its creator presses Start again; matchdays carry on by themselves. |
| Storage | A local folder now; Cloudflare R2 later (change `backup.env` only). Encrypted with a key only you hold. 30 nightly backups kept. |

The restore drill (`pnpm load restore`) runs all of this end to end: it loses the database and
Valkey in the middle of auctions and matchdays, restores, and checks the targets.

## Files

| File | Purpose |
| --- | --- |
| `postgres.Dockerfile` | PostgreSQL 18 with WAL-G (download checked against its SHA-256) and these scripts in `/opt/arena/backup`. |
| `backup.env.example` | The settings. Copy to `backup.env` (git-ignored, never committed). |
| `walg.sh` | WAL-G with `backup.env` loaded. PostgreSQL and both scripts call WAL-G through it. |
| `postgresql.backup.conf` | The four archiving settings, for a server not run with Docker. |
| `backup.sh` | The nightly full backup, then removes backups beyond 30. |
| `restore.sh` | Restores the latest backup plus every archived change (or up to a chosen time). |

## Set up (once, on the database host)

1. **The key.** Create it, and keep a second copy somewhere safe and apart from the server and the
   backups (a password manager). Without it no backup can be read, by anyone, you included.

   ```bash
   sudo mkdir -p /etc/arena
   head -c 32 /dev/urandom | sudo tee /etc/arena/walg.key >/dev/null
   sudo chown 999:999 /etc/arena/walg.key && sudo chmod 400 /etc/arena/walg.key   # 999: postgres in the image
   ```

2. **The storage folder** (local for now). WAL-G does not create it.

   ```bash
   sudo mkdir -p /var/backups/arena/walg && sudo chown 999:999 /var/backups/arena/walg
   ```

   Keep it on a different disk from the database, or copy it off the machine nightly: a backup on
   the same disk is lost with it. R2 (step 6) solves this.

3. **The settings.** `cp backup.env.example backup.env`, check the values, `chmod 600 backup.env`.

4. **The image and the archiving settings.** Build the image, then run PostgreSQL with the four
   settings as `-c` flags (the official image has no folder for extra config files):

   ```bash
   docker build -f infra/backup/postgres.Dockerfile -t arena-postgres infra/backup
   ```

   ```yaml
   services:
     postgres:
       image: arena-postgres
       command:
         - postgres
         - -c
         - wal_level=replica
         - -c
         - archive_mode=on
         - -c
         - archive_timeout=60
         - -c
         - archive_command=/opt/arena/backup/walg.sh wal-push %p
       volumes:
         - arena-pg:/var/lib/postgresql
         - ./infra/backup/backup.env:/opt/arena/backup/backup.env:ro
         - /etc/arena/walg.key:/etc/arena/walg.key:ro
         - /var/backups/arena:/var/backups/arena
   ```

   Check archiving works: `SELECT archived_count, failed_count FROM pg_stat_archiver;` grows within
   a minute, and failed_count stays 0.

5. **The nightly backup** (host crontab, 03:15 UTC):

   ```cron
   15 3 * * * docker compose exec -T -u postgres postgres /opt/arena/backup/backup.sh >> /var/log/arena-backup.log 2>&1
   ```

   Take the first one by hand straight away (the same command without cron), then check
   `walg.sh backup-list` shows it.

6. **Later, R2.** In `backup.env` comment out `WALG_FILE_PREFIX` and fill the S3 lines (bucket,
   access key, endpoint). Take a full backup at once after switching; the old folder can be deleted
   when the R2 copy is 30 days old.

## Restore (the runbook)

Use this when the database is lost or damaged. Target: serving again within 1 hour.

1. **Stop the game server** (all roles), so nothing writes to a half-restored database.
2. **Stop PostgreSQL** and move its data folder aside (do not delete it until the restore is
   checked): `mv /var/lib/postgresql/18/docker /var/lib/postgresql/18/docker.broken`.
3. **Restore**, as the postgres user, inside the container started with `bash` instead of
   `postgres` (so PostgreSQL is not running):

   ```bash
   /opt/arena/backup/restore.sh
   # or to a moment before a mistake, in UTC:
   RECOVERY_TARGET_TIME="2026-12-20 18:05:00+00" /opt/arena/backup/restore.sh
   ```

   It fetches the latest backup, replays every archived change, and ends with
   `done: PostgreSQL is up and writable`. Then stop it (`pg_ctl -D "$PGDATA" stop`) and start the
   container normally.
4. **Valkey.** If Valkey was lost too, start it empty. Nothing else is needed.
5. **Start the game server.**
6. **Running auctions:** tell each league's creator to press **Start** again. The auction is rebuilt
   from PostgreSQL where the last saved bid left it; bids from the last minute or so before the loss
   may be gone. **Matchdays** carry on by themselves.
7. **Check**, then take a fresh full backup (`backup.sh`): the restored server begins a new history.

Practise it: run the drill (`pnpm load restore`, see `tools/load`) after any change to these
files, and restore a real backup to a spare machine every few months.
