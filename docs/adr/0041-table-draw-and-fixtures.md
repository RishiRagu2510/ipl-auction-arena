# ADR 0041: The Table A/B draw and league-stage fixtures

- Status: accepted
- Date: 19 December 2026
- Task: P4-01

## Owner decision (19 December 2026)

Phase 4 starts while gate G3 waits for the owner's checks by hand: real reminder emails and push, and the admin tools.

## What was built

- **The draw.** When a season is created, the league module draws Table A and Table B with `drawTables` (`@arena/rules`, from phase 0). Season 1 is drawn with the league; later seasons at the rollover.
  - The draw uses a fresh seed, kept in the season's rules as `drawSeed`.
  - It is stored in `league.season_groups`.
  - When the previous season has a champion and a runner-up (`league.season_awards`, written by Phase 4's finals), they go into different tables.
  - Reading the tables recomputes the draw from the seed and checks it against the stored groups, so a draw can always be checked again.
- **The fixtures.** The tournament module stores them in `tournament.fixtures` with `tournamentFixtures`.
  - Each team plays the other four in its table once (20 matches over 5 matchdays, 2 home and 2 away each, one team resting per matchday in each table).
  - With `group_meetings` 2 it is twice, home and away swapped (40 matches over 10 matchdays).
  - The database refuses a team twice on one matchday.
  - Making the fixtures is safe to repeat. It runs when the season is created and again on reading, so a season never lacks them.
  - The server makes them from the draw because the draw is the league module's and the fixtures the tournament module's. Neither module reads the other's tables.
- **`group_meetings`** (1 or 2) is a league setting on the settings card. Like the others, it applies from the next season: it goes into the season's frozen rules when the season is created.
- **Shown** in Season history: Table A and Table B, then the fixtures by matchday with each table's resting team.

## Next

Match results and standings come with the tournament tasks (P4-02 on). Fixture status `PLAYED` or `NO_RESULT` is already in place for them.
