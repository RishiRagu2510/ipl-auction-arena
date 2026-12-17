# ADR 0010: Role starting values and rating-model strengths

- Status: **accepted**. The owner approved the values as proposed on 17 December 2026. `data/out/role-ratings-v1.json` has `status: APPROVED`. `pnpm calibrate` now writes `role-ratings-candidate.json` and never changes the approved file.
- Date: 17 December 2026
- Task: P0-06 (part 2)

## Method (owner decisions of 17 December 2026)

1. **Evidence.** `data/out/role-evidence.json` (schema 2) holds real group totals per phase, on fair balls only, from Cricsheet 2023–2026. Batting is grouped by batting position (1–3, 4–5, 6–7, 8–11). Bowling is grouped by overs bowled in the match (1, 2, 3, 4) and counts wickets credited to the bowler. Byes, leg byes, wides and no balls are left out, because ratings do not change them.
2. **Mapping.** Batting: BAT and WK like positions 1–5, AR like 6–7, PACE and SPIN like 8–11. Bowling: PACE and SPIN like bowlers given 4 overs, AR like 2–3 overs, BAT and WK like 1-over part-timers. The data cannot tell pace from spin, or batters from keepers, so each pair shares its values.
3. **Scale.** The wicket strength is fixed at 10 per mille per point: one point of edge (bat minus bowl) changes the chance of a wicket by 1%.
4. **Fit.** `pnpm calibrate` (`shared/sim-engine/scripts/calibrate.ts`) uses the engine's own weight code. For each group and phase it works out the expected runs off the bat and dismissals per fair ball. It then searches whole-number role values (0–99) and the boundary and dot strengths (0–40) to minimise the squared log error in runs and dismissals over the six groups. Opponents are taken as league average (50). The output is the same on every run.

## Proposal

| Role | bat | bowl |
|---|---|---|
| BAT | 53 | 13 |
| WK | 53 | 13 |
| AR | 51 | 40 |
| PACE | 34 | 55 |
| SPIN | 34 | 55 |

Model strengths: wicket 10 (fixed), **boundary 27**, **dot 0** per mille per point. The fit puts the whole skill difference in runs into boundaries.

Fit, actual v fitted (runs per 100 fair balls; balls per dismissal or per wicket):

| Group | Runs per 100 | Balls per out |
|---|---|---|
| Batting, BAT/WK (positions 1–5) | 152.7 v 153.5 | 21.4 v 21.4 |
| Batting, AR (positions 6–7) | 149.7 v 157.5 | 16.6 v 15.8 |
| Batting, PACE/SPIN (positions 8–11) | 121.5 v 126.4 | 11.3 v 10.8 |
| Bowling, BAT/WK (1 over) | 194.9 v 203.7 | 39.9 v 39.5 |
| Bowling, AR (2–3 overs) | 165.5 v 166.1 | 24.8 v 24.6 |
| Bowling, PACE/SPIN (4 overs) | 141.9 v 141.1 | 18.1 v 18.1 |

Full-match check, 3,000 matches between XIs of 4 BAT, WK, 2 AR, 2 PACE and 2 SPIN: first innings 184.8 runs v 189.7 real (−2.6%), 6.31 wickets v 6.32. The shortfall comes from the XI, not the model: specialists bowl 16 of the 20 overs here, while in real IPL all-rounders and part-timers bowl about a third.

## Consequences (now in effect)

- 50 means league average per ball. Specialist batters sit just above it (53), and specialist bowlers are 55 with the ball.
- With the ±15 league adjustment, a tail-ender (34) can grow to at most 49 with the bat, and a batter to at most 68.
- The default `RatingModel` becomes {boundary 27, dot 0, wicket 10}. Seeding and the preview page use these role values.

## Known gap found after approval

With these values in the preview page (1,000 matches, XIs from the 2027 pool), first innings are all out 14.6% of the time against 7.7% in real IPL, and second innings 11.4% against 15.1%. Runs, wickets and every phase's run rate stay within 4%. The v0 engine has no game situation: a side does not protect its wickets once the tail is in, and a chasing side takes no extra risk. Both belong to the full engine (P4-02) and the phase 0 report (P0-09). They are not fixed by changing the approved values.
