# ADR 0046: Awards and the season archive

- Status: accepted
- Date: 19 December 2026
- Task: P4-06

## Owner decisions (19 December 2026)

- **MVP on the IPL's weights:** 3.5 points a wicket, 3.5 a six, 2.5 a four, 1 a dot ball bowled. Catches and stumpings are not counted, because the simulator names no fielders. Ties are shared.
- **Most Sixes:** equal sixes go to fewer balls faced; still level, the award is shared (as with the Orange Cap).
- **Archive storage:** one gzip file per season, written through a small storage interface to a local folder now (`ARCHIVE_DIR`, default `.data/archive`, git-ignored). An R2 adapter is added when hosting is set up in Phase 7.
- **The auction ledger** goes into the archive file, but its rows stay in PostgreSQL. It is append-only and small, and deleting it would need a privileged role.

## What was built

- **Lines.** Each player's line now counts dot balls bowled: fair balls with nothing off the bat (byes and leg byes are not the bowler's).
- **Rules.** `mostSixes`, `mvp` and `mvpTenths`. Points are kept in tenths so they stay whole numbers.
- **Awards.** When the season is archived after the Final, the job writes:
  - the champion and runner-up;
  - every holder of the Orange Cap (runs), the Purple Cap (wickets), Most Sixes (sixes) and MVP (points).
  All are worked out by the rules from every match's lines, over the league stage and the playoffs, never Super Overs. The awards table now allows several rows per award (one per player) for shared awards.
- **Archive file.** `{format, league, season, engine version, every match (seed, summary, full scorecard with every ball), the tactical calls, the auction ledger (lots and bids)}`, gzipped.
  - It is written once and read back, and its size and SHA-256 are recorded in `league.season_archives`.
  - Only then does the ball-by-ball leave the database (`results.card` set to null, calls cleared).
  - Summaries, player lines, tables and awards stay, so the table, caps and history keep working.
  - A read checks the SHA-256.
  - The once-a-minute sweep archives any archived season whose ball-by-ball is still in the database. That includes a season the creator ended early, until P4-07.
- **API and screens.** The season table adds the Most Sixes and MVP races and, once archived, the awards. The table card shows them.

## Tests

- **rules (2):** Most Sixes and MVP order, weights and ties.
- **sim-engine:** dot balls add up over 300 seeds.
- **server:**
  - the storage keeps keys inside its folder and leaves no half-written file;
  - a whole season with two humans offline is archived. The awards equal the rules' holders worked out from every match's lines. The archive file reads back with all 24 matches and the database's summaries. The ball-by-ball is gone from the database, and the table still reads;
  - a season ended early still has its played matches archived.

**Changed on 26 December 2026 (ADR 0073):** without `ARCHIVE_DIR` no file is written and the ball-by-ball
stays in the database.
