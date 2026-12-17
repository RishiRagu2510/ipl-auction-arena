# ADR 0006: Tournament rules: draw, fixtures, table order, net run rate

- Status: accepted
- Date: 17 December 2026
- Task: P0-04

## Decisions

1. **Seeded random numbers.** `seededRandom` (mulberry32) uses only 32-bit integer operations, so the same seed gives the same draw on every JavaScript engine. A seed is a whole number from 0 to 2^32 − 1.
2. **Table draw.** The 10 franchises are shuffled into Table A and Table B. If the previous champion and runner-up are given, a seeded coin puts the champion in one table and the runner-up in the other; the rest are shuffled in.
3. **Fixtures.** This is the circle method for 5 teams. Round r (from 0) rests the team at position r and pairs the positions that add up to 2r (mod 5). The team at position i hosts positions i+1 and i+2, so every team has 2 home and 2 away matches. Round r of both tables is played on matchday r. With `group_meetings` 2, rounds 6 to 10 repeat the pairings with home and away swapped.
4. **Table order** (README; IPL playing conditions): points, then wins, then net run rate, then wickets taken per fair ball bowled in matches with a result, then a seeded draw of lots. The fourth step follows the official IPL wording: the team with the higher rate ranks higher. Head-to-head (an optional README setting, off by default) is **not implemented yet**.
5. **Net run rate as an exact fraction.** NRR is compared as a fraction of whole numbers (BigInt), never as a floating-point number. An all-out side counts as facing 120 balls, for its own rate and for its opponent's. No-results are left out. `formatNrr` rounds half away from zero to 3 decimals, and it reproduces the published NRR of all ten teams in the real IPL 2024 table.
6. **Playoffs.** Table winners are seeds 1 and 2 and runners-up are seeds 3 and 4, each pair ordered by the table order across tables, with a seeded draw of lots as the last step. Then Qualifier 1 (1 v 2), the Eliminator (3 v 4), Qualifier 2 (loser of Q1 v winner of the Eliminator) and the Final.
7. **Test inputs (owner decision).** The real franchises from `teams.csv` are used throughout. Match results in property tests are game output (scores the simulator could produce). The NRR and table-order examples use the real IPL 2024 table published by ESPNcricinfo.
