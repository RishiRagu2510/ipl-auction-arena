# 0073: Keeping the live data, and hearing of problems

26 December 2026. Asked for by the owner. Details are Claude's choices, for the owner to change.

**What was wrong.** Checked on 26 December against Render's documentation (render.com/docs/free):
- A free Render database expires 30 days after it was made, has no backups, and is deleted 14 days
  later. The backup design of ADR 0056 (WAL-G) needs the owner's own database server; Render's is not
  one, so nothing was backing up the live data. Which plan the live database has is not known here.
- The server's own disk is wiped at every deploy. A finished season's ball-by-ball left the database
  for a file on that disk (ADR 0046), so on Render it was lost at the next deploy, and opening such a
  scorecard was a server fault.

**Ball-by-ball.** It leaves the database only when `ARCHIVE_DIR` is set, to a folder that lasts.
Without it nothing is dropped. A file already lost is "not found", and the page says so; the result,
the table, statistics and awards were never in the file.

**Backups from the owner's Mac** (`backend/server/scripts/live.ts`), until the database moves to a
host with its own:
- `pnpm live:backup` saves the live database (`LIVE_DATABASE_URL` in `.env`) to `~/ArenaBackups`,
  outside the project so it cannot be committed, readable by the owner only. It then restores the
  file into a throwaway local database and compares the row count of every table with the live
  database at that same moment. Only then does it say OK. The newest 30 are kept.
- `pnpm live:check` proves an older file again. `pnpm live:migrate` applies database changes to the
  live database, always after a backup. `pnpm live:restore <file>` fills a new, empty database
  (`RESTORE_DATABASE_URL`) and refuses one that holds anything.
- Addresses are never printed. The files hold people's email addresses: keep them private. They are
  not encrypted by the tool; FileVault on the Mac does that.
- By hand, not on a timer: macOS does not let background jobs read a project on the Desktop.
- Not backed up: Valkey, as in ADR 0056. A running auction is rebuilt from the database.

**Report a problem.** In the footer of every page, over the page so nobody leaves the room, and on a new
page shown when a screen breaks (before, a technical error page). It sends the person's words, name,
page path, browser, window size and the last error (emails and room codes taken out). It is on the
admin page, first tab, until marked Done; admins get a push if they allow them. At most 5 an hour a
person; deleted after 90 days and with the account.

**For the lawyer and the owner:** the privacy draft does not list these reports yet. A new text needs a
new version, which asks everyone to accept again, so it is left for the owner to decide; the form
itself says what is sent and for how long it is kept.

**Putting it online.** One database change (`0006_problem_reports`): `pnpm live:migrate` first, then the
server, then the web app. Until it is applied, sending a report and deleting an account fail.

Found by the phone check of this batch: outside the auction, a phone hid the league chat and the
activity feed because their tabs exist only during the auction. Both now show there.
