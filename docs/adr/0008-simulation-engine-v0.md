# ADR 0008: Simulation engine v0 and the rating model

- Status: accepted. The model's strengths wait for the owner's approval with the role starting values.
- Date: 17 December 2026
- Task: P0-07

## Decisions

1. **Pure and seeded.** `@arena/sim-engine` imports nothing and does no I/O. The base rates (`data/out/base-rates.json`, now schema 2) are passed in. It has its own copy of the mulberry32 generator from `@arena/rules`, because pure packages may not import each other. Both copies are tested against the same reference sequence: seed 42 gives 2581720956, … (0.6011… × 2³²).
2. **Every ball is drawn from real counts.** Per phase, the delivery is first a fair ball, a wide or a no ball, weighted by the real 2023–2026 counts. A fair ball's outcome comes from the disjoint real counts: wicket, runs off the bat 0 to 6, byes, leg byes. All weights are whole numbers and every draw is an integer, so there is no floating point and no transcendental function.
3. **Laws in v0.** 20 overs; the powerplay is the first phase. A bowler bowls at most 4 overs and never two in a row; the captain picks the best-rated bowler who still leaves the remaining overs possible. Wides and no balls are not fair balls. A no ball is followed by a free hit, and v0 has no dismissals on a free hit (run outs on a free hit come later). Strike changes on odd runs and at the end of each over. The chase stops as soon as the target is passed. Dismissal kinds follow the real mix, and run outs are not credited to the bowler.
4. **Rating model.** The edge is the batter's bat rating minus the bowler's bowl rating; 50 is league average. The weights of 4s and 6s, of wickets and of dots change by a whole number of parts per thousand per point of edge (`boundary`, `wicket`, `dot`). No weight falls below 10% of its base, and a possible outcome never becomes impossible. **The default model is neutral (all 0)**, so every player plays at league average. The real strengths are proposed together with the role starting values, calibrated against `role-evidence.json`, for the owner to approve (the rest of P0-06). The tests use their own strengths to show the mechanics.
5. **Stubs (allowed until P4-02).** Impact Player is not used. A tie is decided by a seeded coin and marked `superOver: 'STUB'`.
6. **Realism, average sides, 2,000 matches:**

   | | Simulated | Real 2023–26 |
   |---|---|---|
   | First-innings runs | 188.0 | 189.7 |
   | First-innings wickets | 6.38 | 6.32 |
   | Tied matches | 1.25% | 1.3% |
   | First innings all out | 9.9% | 7.7% |
   | Second innings all out | 8.0% | 15.1% |

   The tests require first-innings runs within 5%, first-innings wickets within 10% and runs per over in each phase within 5%.
7. **Known limitation.** There is no chase pressure: real sides chasing take more risks and are bowled out about twice as often. This is left for the full engine (P4-02), not tuned by hand.
