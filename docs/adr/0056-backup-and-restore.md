# ADR 0056: Backups and the restore drill

- Status: accepted
- Date: 20 December 2026
- Task: P7-02

## Owner decisions (20 December 2026)

1. **What is backed up:** a full backup of PostgreSQL every night, plus every change archived as it happens (continuous WAL archiving), so the database can be restored to any moment.
2. **Targets:** at most **5 minutes** of play lost; the game serving again within **1 hour**.
3. **Storage:** behind an interface. A local folder now, Cloudflare R2 later; 30 days kept; encrypted.
4. **Valkey is not backed up.** A running auction is rebuilt from PostgreSQL.

## What was built

- **WAL-G v3.0.10** (released 18 November 2026). It takes physical base backups, archives WAL, encrypts with libsodium, and writes to a folder or to any S3 store (R2 speaks S3). Switching to R2 is a change to `backup.env` only, which is the storage interface the owner asked for. A `pg_dump` cannot be replayed to a moment, so it would not meet the 5-minute target.
- **`infra/backup/`:**
  - `postgres.Dockerfile`: PostgreSQL 18 with WAL-G. The download is checked against the release's SHA-256.
  - `walg.sh`: WAL-G with `backup.env` loaded. PostgreSQL's archive and restore commands and both scripts all call WAL-G through it, so every caller sees the same storage and key.
  - `backup.sh`: the nightly full backup, then removal of backups beyond 30.
  - `restore.sh`: fetches the latest backup and replays the archive to the end or to a chosen time, then waits until the server accepts writes.
  - `README.md`: the setup and the restore runbook.
- **Archiving every 60 s at the latest** (`archive_timeout = 60`). A quiet server still sends its changes within a minute, so the worst loss is about a minute, well inside the 5-minute target.
- **The official image has no folder for extra config files.** With Docker, the four archiving settings are passed as `-c` flags (README). `postgresql.backup.conf` is kept for a server run without Docker.

## A bug the drill found: bids lost after a rebuild

After a restore with an empty Valkey, the creator pressed Start and the auction was rebuilt. But the room's event counter lived only in Valkey, so it began again at 1. New bids then took sequence numbers that `auction.bids` already held under `UNIQUE (room_id, room_seq)`. The ledger writer could not store them: the first drill run lost 95 of 463 bids placed after the restore.

**Fix:**
- The room record read from PostgreSQL now carries the ledger's last event number.
- A rebuild into an empty Valkey moves the counter `SEQ_STEP_AFTER_REBUILD` (100,000) past that number, never backwards.
- Why a wide step and not +1: events after the last saved bid (lots opened, sales) were lost too. A client that reconnects must see the new numbers as newer than anything it was sent before.
- Test: `backend/server/test/rebuild.test.ts`. It fails without the fix (the bid is never stored) and passes with it.

## The drill: `pnpm load restore`

It runs everything above end to end on its own PostgreSQL cluster (port 55440) and Valkey:

1. **Setup.** It sets up archiving exactly as in production, using the shipped `walg.sh`, `backup.sh` and `restore.sh`, and its own `backup.env` and key.
2. **Play and backups.** It plays auctions and matchdays while taking full backups at 0, 30 and 60 s, with 2 backups kept.
3. **The disaster, at 120 s.** All server processes are killed, Valkey is crashed and its files are deleted, PostgreSQL is stopped with `-m immediate`, and its data folder is deleted.
4. **Restore.** It runs `restore.sh` and starts a new stack, then measures what was lost.
5. **After the restore.** Owners re-enter, the creators press Start, bidding goes on, and the matchdays resume. It then checks the bid ledger and every season.

Result in the workspace (5 auction leagues, 5 matchday leagues), all checks passing:

| Check | Result |
| --- | --- |
| Data lost (latest stored row before the loss vs after) | **1.0 s** (target 300 s) |
| Restore time (`restore.sh`) | **2.0 s** |
| Serving again (restore plus the server up) | **8.8 s** (target 3,600 s) |
| Full backups kept after the third | 2 of 3 (retention works) |
| Player names or table names readable in the stored files | none (encrypted) |
| Auctions sell again after the restore | yes |
| Bids announced after the restore and stored | 467 of 467 |
| Seasons finished and archived | 5 of 5 (120 matches) |

These times are for a small database on the same machine. With real data the restore time grows with the database size and the amount of WAL since the last nightly backup. It should be measured again on the hosted stage (P7-01's rerun) and twice a year after that.

## Consequences

- **The key must be kept safe and apart from the backups.** Losing it makes every backup unreadable. The README's setup step 1 says so.
- **Until R2, a backup on the same disk as the database dies with that disk.** The README says to use another disk or copy the folder off the machine.
- **Bids from up to about a minute before a database loss can be gone after a restore.** This is within the owner's target. The creator's Start rebuilds from the last saved state.
- **The restored server starts a new timeline.** Take a fresh full backup at once (runbook step 7).
