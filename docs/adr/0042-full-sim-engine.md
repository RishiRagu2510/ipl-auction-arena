# ADR 0042: The full simulation engine (Impact Player, Super Over, game situation)

- Status: accepted (the owner approved the calibration as is, 19 December 2026)
- Date: 19 December 2026
- Task: P4-02

## Owner decisions (19 December 2026)

- **No result** only when a match is abandoned by the server. Simulated matches always finish, so the engine never produces one; the result type has `NO_RESULT` for the server to record.
- **Calibration** aims at the real 2023-2026 bands, and the owner approves a report (as in phase 0):
  - first-innings all out 6-10% (real 7.7%);
  - second-innings all out 12-18% (real 15.1%);
  - first-innings runs and wickets within 4% of the real averages.
- **Impact Player AI** (for absent owners and bots) swaps at the innings break. The side batting first brings on its best bowling substitute for a non-bowler; the chasing side brings on its best batting substitute for a bowler. The overseas limits apply.

## What was built (`shared/sim-engine`)

- **Impact Player** (README "Impact Player", "Overseas cap").
  - A team sheet may name up to 5 substitutes and an `impact` choice: `AUTO` (the AI above, the default), `NONE`, or a plan `{in, out, at}`.
  - `at` is the innings break or the end of an over (`{innings, over}`; over 0 is the start of an innings).
  - One swap per side. The replaced player never bats or bowls again. The substitute takes the replaced player's batting place, or bats at the end if that player has already batted; he can bowl a full 4 overs.
  - At most 4 overseas in the XI; an overseas substitute only if the starting XI has 3 or fewer. A plan that breaks a rule is refused before the match starts. At least 5 bowlers must be in the XI.
  - Not yet: a swap after a wicket or when a batter retires hurt (the README allows both). The engine has no retired hurt, and the call after a wicket belongs to the tactical match center (P4-05), which will add that moment.
- **Super Over** (README "Super Over").
  - A tie goes to Super Overs: 6 balls, 2 wickets, 3 batters chosen by batting rating and 1 bowler by bowling rating.
  - The side that batted second bats first; in a repeat the order alternates. A batter dismissed in an earlier Super Over and the bowler of the previous one are not chosen again.
  - Repeated until there is a winner. The result is `TIE` with `winner` and `superOverWinner`.
  - Super Over balls are kept apart (`superOvers`), so they never reach the match's balls, net run rate or statistics.
- **Game situation** (`situation.ts`).
  - An intent from -900 to +900 on each ball changes the chances of a boundary, a wicket and a dot ball.
  - Protecting: from 4 wickets down, more so with more balls left.
  - Accelerating: in the last 36 balls with 3 or fewer wickets down.
  - Chasing: from the required rate against a par of 9.5 an over.
  - `GAME_SITUATION` holds the calibrated settings and is the default; `NO_SITUATION` gives the v0 engine.
- **`scorecardProblems`** checks a finished match against its balls and the laws: fair balls, runs, extras, wickets, balls faced, bowlers' runs and wickets, 4 overs a bowler, no consecutive overs, the innings ended for a reason, the result agrees with the totals, Super Over rules, and no replaced player returns.
- **Determinism** is kept: every choice comes from the match seed.

## Calibration report (approved by the owner as is)

Sides: XIs from the real 2027 pool (4 batters, a keeper, 2 all-rounders, 2 spinners, 2 pace, at most 4 overseas) with 5 substitutes and AI Impact Players, using the approved role ratings. A grid search over the settings (`pnpm --filter @arena/rules-lab calibrate`) used seeds 1-3000. The results below are from seeds the search never saw.

| | Real 2023-2026 | v0 (no situation) | Proposed, 5,000 matches from seed 1,000,000 | Proposed, 3,000 matches from seed 2,000,000 (the test) | Band |
|---|---|---|---|---|---|
| 1st innings runs | 189.7 | 184.8 | 187.0 (−1.4%) | 187.8 (−1.0%) | within 4% |
| 1st innings wickets | 6.32 | 6.31 | 6.32 | 6.31 | within 4% |
| 1st innings all out | 7.7% | 13.8% | 8.0% | 8.2% | 6-10% |
| 2nd innings runs | 175.0 | 171.6 | 175.8 | 175.8 | — |
| 2nd innings wickets | 5.94 | — | 6.13 | 6.31 | — |
| 2nd innings all out | 15.1% | 11.3% | 13.4% | 14.8% | 12-18% |
| Chasing side wins | — | 49.1% | 52.8% | 50.3% | — |
| Ties (Super Over) | — | — | 1.7% | 2.0% | — |
| Impact Player used | — | — | 98.5% | 98.3% | — |

Proposed settings: protect from 4 wickets down at strength 500, accelerate with 3 or fewer down at 120, chase 40 per tenth of a run an over above par, par 9.5 an over; a full intent changes boundaries by 80%, wickets by 100% and dots by 50%.

Notes:

- Second-innings wickets (6.13-6.31 against 5.94) are 3-6% high; the bands set no limit on them.
- The tie rate (about 2%) is above the real IPL's (about 1%). Simulated totals cluster more tightly than real ones.

If the owner wants a change, the search script prints the best settings for any new band, and `GAME_SITUATION` is one constant.

## Tests

- sim-engine (10 new): 400 random seeds pass `scorecardProblems`; the AI swaps; a planned swap at an over end; the overseas rules and refused plans; no swap without substitutes; Super Overs (who bats first, 3 batters and 1 bowler, a repeat with no dismissed batter and no repeated bowler); the game-situation intent; first-innings all out against v0.
- rules-lab (3 new):
  - 60 seeded tables of 10 matches through the rules package's `standings`: points, wins, net run rate (all out counted as 120 balls; Super Overs left out) and table order agree with the scorecards.
  - An abandoned match gives a point each and no net run rate.
  - The calibration bands on unseen seeds.

## Next

The server stores results and runs matches with lineups in P4-03 and P4-04. The Orange and Purple Caps come from these scorecards in P4-04.
