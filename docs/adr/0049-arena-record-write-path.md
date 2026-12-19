# ADR 0049: The Arena record's write path

- Status: accepted
- Date: 19 December 2026
- Task: P5-01

## Owner decision (19 December 2026)

**No fielding figures.** The simulator names no fielders, so catches, stumpings and run-outs are not counted. The columns stay at 0 and no fielding section is shown. Nothing is invented.

## What was built

- **Engine.** Each player's line also counts maidens: complete overs (6 fair balls) with nothing conceded. Byes and leg byes are not the bowler's.
- **Rules (`stats.ts`).** `matchStats` turns one appearance and its line into a record:
  - batting: innings, not outs, runs, balls, highest score (and whether it was not out), 4s, 6s, 50s, 100s;
  - bowling: innings, balls, runs, wickets, maidens, best figures (most wickets, then fewest runs), 4- and 5-wicket hauls;
  - MVP points in tenths.
  
  `addStats` adds two records: counts add, and the highest score and best figures are the better of the two. `careerStats` adds a player's seasons.
- **Who has played a match.** Every player in the XI, and the Impact substitute who came on. The player he replaced has played too, so a side can have 12 players in a match, as in the IPL's own records.
- **Database.** `league.league_player_season_stats` gains `highest_not_out`, `maidens`, `four_wickets`, `five_wickets` and a check that the counts add up. `mvp_points` is in tenths.
  - After every match, in the same transaction that stores it, the server adds the match's figures to each player's season row. It is one statement per match, run only when the match is first stored, so a repeated job never counts a match twice.
  - The league module refuses to write to a season that is complete or archived.
- **Frozen per season.** When the season is archived its ruleset gets `statsAsOf`, and its rows never change again.
- **Server tests** now allow 30 seconds each, since some play whole seasons to their Finals.

## Not changed

- Matches played before this update have no Arena record. Only test matches exist so far.
- The record is shown in P5-02 (the lot screen) and P5-03 (career pages).

## Also fixed

The browser tests' sign-in helper (`signInOrUp`) took the newest code in the development code log before the new one was written. The log outlives test runs, so it could pick an old, wrong code, and the admin test failed now and then. It now waits for a code sent after its own request.

## Tests

- **rules (5):** one match's batting and bowling, 50s and 100s, hauls, MVP points, appearances without batting or bowling. Records added in any order, and by season or all at once, give the same totals, highest score and best figures (300 random sets).
- **sim-engine:** maidens add up over 300 seeds.
- **server (P5-01 "done when"):** two seasons played to their Finals.
  - Each season's rows equal the record worked out again from every scorecard in its archive file and the stored lineups.
  - Season totals of runs, wickets, balls and appearances equal the scorecards' totals.
  - Season 1 is unchanged while season 2 is played, and further writes are refused.
  - Every player's career is the sum of his seasons and equals the record worked out from all 48 scorecards.
