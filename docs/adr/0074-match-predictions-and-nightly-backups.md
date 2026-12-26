# 0074: Match predictions and nightly backups

26 December 2026. Asked for by the owner ("except 2 proceed with everything": the practice auction was
offered with these two and left out). The details are Claude's choices, for the owner to change.

**Match predictions.** Every member may pick the winner of any match that has not started: today's
until the ready check ends, and later matchdays at any time, so an owner whose matchday starts early
does not miss out.
- **Points only:** 1 for a right pick, 2 in the playoffs. No money, no purse, and nothing in the
  season reads them: not the table, the statistics, the ratings or the head-to-head.
- **Hidden until the match starts.** The server sends other people's picks only for matches that can no
  longer be picked, and a closed match never opens again (a pause with no time left stays closed).
  Saving a pick takes the same lock as the matches, so it is either in before they start or refused.
- **Your own match: only your own team.** Otherwise an owner could gain by losing on purpose.
- The leaderboard is in the room all season; equal points share a place. The best predictor, with
  at least one point, is on the awards card. He is not in the text to share, which holds no owner names.
- A pick belongs to the person, not the franchise. It is deleted with the account. Not told to the
  room as it is made.

**Nightly backups** (`pnpm live:nightly on | off | status`, on the owner's Mac). The same proven backup
as `pnpm live:backup` (ADR 0073), free, with the files staying with the owner.
- macOS (launchd) starts the job every hour and at sign-in; it does something only if no good backup
  has been taken since 3 am. So a night missed asleep, off or without Docker is caught up. After 2 days
  without one, the Mac shows a message, at most once a day.
- The job is one bundled file in `~/Library/Application Support/AuctionArena`, not in the project:
  macOS does not let a background job read the Desktop. The live address lies beside it, readable by
  the owner only. Every `pnpm live:*` command writes both again, so a changed password reaches the job
  with the next one. `off` deletes them. `esbuild` (already used by `tsx`) does the bundling.
- The check no longer needs the project's local database: when that is not running, it uses a
  PostgreSQL in Docker that lives for the check only.
- A backup counts as good only once its restore has been compared. One that failed is replaced by the
  next, so failures never push good ones out of the newest 30.
- Neon's pooled address (`-pooler`) cannot be backed up from; the direct one is used by itself.

**Putting it online.** One database change (`tournament/0009_predictions.sql`): `pnpm live:migrate`
first, then the server, then the web app. Until it is applied, predictions and deleting an account
fail on the new server.
