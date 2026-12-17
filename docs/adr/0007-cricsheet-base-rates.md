# ADR 0007: Cricsheet loader and league-wide base rates

- Status: accepted
- Date: 17 December 2026
- Tasks: P0-05, P0-06 (part 1)

## Context

The owner downloaded Cricsheet's `ipl_male_json.zip`, which holds 1,243 IPL matches from 2008 to 2026 in JSON format 1.3.0 and is licensed ODC-By 1.0. It is kept in git-ignored `data/raw/`. Its SHA-256 is recorded in `data/out/base-rates.json`.

## Decisions

1. **Loader and validator.** `arena_data.ingest.cricsheet` reads every match and reports, without correcting anything, any file that breaks the format or the laws of the game. It checks that runs add up, that extras add up, that there are no runs off the bat on a wide, that no over has more than 6 fair balls (except overs the file marks as miscounted), and that no side loses more than 10 wickets. All 1,243 files pass. A match's season is the year of its first date, so Cricsheet's "2007/08", "2009/10" and "2020/21" become 2008, 2010 and 2020.
2. **Independent check.** The loader's runs and fair-ball counts, with all-out sides counted as 20 overs, reproduce every team's published runs and overs for and against in the real IPL 2024 table exactly. This is a test.
3. **Seasons 2023–2026 (owner decision).** These are the Impact Player era, 293 matches. Scoring rose sharply from 2023, and the game uses the Impact Player rule.
4. **Phases (owner decision):** powerplay overs 1–6, middle overs 7–15, death overs 16–20.
5. **Base rates are counts.** `data/out/base-rates.json` stores whole-number counts per phase: fair balls, runs off the bat per fair ball (0 to 6), boundary fours and sixes, wides, no balls, byes, leg byes, penalty runs, and wickets by kind on fair balls and on extras. It also stores first- and second-innings totals of completed full-length matches. Super Overs are excluded. Nothing is per player. The simulator works out rates from the counts.
6. **Role evidence, group totals only.** `data/out/role-evidence.json` holds batting by position group (1–3, 4–5, 6–7, 8–11) and bowling by overs bowled in the match (1 to 4), so it has no player names. "Retired hurt" is not counted as a dismissal. Byes and leg byes are not charged to the bowler.
7. **Order change.** The role starting ratings (the rest of P0-06) need the simulator's rating model to turn this evidence into 0–99 values. They are therefore proposed right after P0-07, from this evidence, for the owner to approve. Until then the simulator's tests use only the base rates.
8. **Credit.** Cricsheet must be credited on the app's credits page (ODC-By).
