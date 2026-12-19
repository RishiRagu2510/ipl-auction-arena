# ADR 0052: The rating update, checked over 20 seasons

- Status: accepted
- Date: 19 December 2026
- Task: P5-04 (P5-05 builds it into the season rollover)

## The design as decided (D3, 17 December 2026)

A player's rating in a league is his role's starting value (ADR 0010) plus a league adjustment. After each season his batting (runs per ball, balls per dismissal) and bowling (runs conceded per ball, balls per wicket) were to be compared with **the league's average**, read as rating 50. The simulator's calibration table turns the result into an implied rating. The adjustment then moves by `weight × (implied − start − old)`, with weight `balls / (balls + K)` (K = 300 faced, 240 bowled). No change under 30 balls faced or 24 bowled; at most 5 points a season; within ±15.

## What was built for the check

- **Calibration table** (`calibrationTable` in `@arena/sim-engine`): for each rating 0 to 99, the engine's runs off the bat and dismissal (or credited wicket) chance per fair ball against a 50 opponent, averaged over the phases by their overs, from the real base rates.
- **The update** (`updateRatings` in `@arena/rules`): pure and deterministic, the same in any order. A season with no dismissal or no wicket counts one league-average one, so nothing is infinite. P5-05 will call it at the rollover.
- **The rules lab's ratings mode** (`pnpm --filter @arena/rules-lab ratings`): bot leagues from the real 2027 pool and real base rates, with retentions, auctions and full seasons. The update runs between seasons, and the next season's auction, retentions and XIs see the new ratings.

## What 20 leagues × 20 seasons showed (seed 42)

Columns: the spread (standard deviation) of the batters' (BAT, WK) and specialist bowlers' (PACE, SPIN) adjustments among players with enough balls that season, the share at ±15, the mean adjustments, and the average first-innings score.

**The first design (league baseline):**

| Season | Bat spread | Bat at ±15 | Bowlers' bowl mean | AR bowl mean | 1st innings |
|---|---|---|---|---|---|
| 1 | 2.8 | 0% | −1.9 | +1.4 | 186.2 |
| 5 | 5.2 | 1.4% | −3.0 | +5.5 | 193.7 |
| 10 | 6.5 | 4.2% | −5.2 | +6.8 | 201.1 |
| 20 | 7.1 | 4.2% | −6.8 | +6.6 | 201.8 |
| 40 | 8.1 | 7.1% | −7.4 | +6.1 | 203.0 |

It fails the check:
- **Specialist bowlers slide.** Their implied bowling rating reads about 12 below their start of 55, because they bowl most of the overs and so *are* the league average. All-rounders read high. The bowling reading also hardly follows the rating played with (slope about −0.4): when a bowler bowls, death or powerplay, matters more than his rating.
- **Scores creep.** Batters rise and bowlers fall, so first innings go from 186 to 202 and keep rising, out of the calibrated range (real IPL 189.7).
- **Luck builds up.** In season 1 every player of a role plays alike, so its adjustments are pure luck. Ten seasons later 56% of an adjustment is still there, and the spread keeps growing.

**Comparing within the role only** (no pull): the bowler slide is gone (−1.7 by season 20) and scores settle near 197. But the spread still grows: batters 7.0 at season 20, 6.5% at ±15 by season 40.

**Approved: within the role, plus a 20% pull back toward the start:**

| Season | Bat spread | Bat at ±15 | Bowl spread | Bowlers' bowl mean | AR bowl mean | 1st innings |
|---|---|---|---|---|---|---|
| 1 | 2.7 | 0% | 3.4 | −0.7 | −0.5 | 186.2 |
| 5 | 4.6 | 0.7% | 4.0 | −0.1 | +0.5 | 191.4 |
| 10 | 5.1 | 1.3% | 4.3 | −1.0 | +0.1 | 196.4 |
| 20 | 5.3 | 0.8% | 4.9 | −1.4 | −0.6 | 194.4 |
| 40 | 5.3 | 0.1% | 5.1 | −1.5 | −1.4 | 197.1 |

The spread levels off by season 10 and stays there to season 40. Hardly anyone reaches ±15. Role means stay within 1.5 points. Only 24% of an adjustment remains 10 seasons on. Seed 7 gives the same picture (batters' spread 5.3, 1% at ±15 at season 20). Scores rise about 4% (186 to 194–197) and then stay, because once players differ the bots pick the better ones. That stays within 4% of real IPL.

## Owner decision (19 December 2026)

**Approved: within the role, plus a 20% pull. K and the limits are unchanged.**

1. **Baseline.** A player is compared with the players who share his starting value (BAT with WK, AR, PACE with SPIN, as ADR 0010 pairs them). Their average this season stands for that starting value in the calibration table.
2. **Pull.** Before the step, 20% of the old adjustment is given back (rounded toward zero).
3. Unchanged: K = 300 faced and 240 bowled, at least 30 faced or 24 bowled, at most 5 points a season, within ±15, rating kept 0–99.

`RATING_RULES` in `@arena/rules` holds these values. The first design stays available in the lab (`--league --pull 0`) to reproduce this report.

## Known limits

- The lab picks one XI per franchise per season; the game's AI picks each matchday. Rotation spreads balls across more players, so real leagues should change a little less than the lab shows.
- The bowling reading is weak, because when a bowler bowls matters more than his rating. The pull and the caps keep it from doing harm. Splitting by phase is a possible later improvement, like the pace and spin split the README already lists.
- With every same-role player equal in season 1, all differences between them are luck that the simulator then plays out. That is the game's design (form in this league); the pull makes it fade.
