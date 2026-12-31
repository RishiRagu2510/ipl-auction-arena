# ADR 0094: Body positions as cricketers have them

Date: 31 December 2026. Status: accepted (owner: "can we able to fix all our flaws").

## Why

The recordings (ADR 0089) are of golfers and baseball players. Measured on the figure and set against
published studies of cricketers, several positions were wrong.

| | Studies | Before | Now |
|---|---|---|---|
| Fast bowler's front knee at the release | 164 (SD 21) degrees | 122 | 166 |
| Release height, share of body height | 113 % (SD 4) | 98 to 100 % | 110 % |
| Last stride, share of body height | 79 % (SD 7) | 66 % | 80 % |
| Front foot's step for a drive | 35 to 68 cm | 6 cm to a good length | 40 to 58 cm |
| Bat to the ground, drive | 68 to 78 degrees | 40 | 72 to 75 |
| Front knee, drive and big hit | 140 to 162; 142 (SD 14) | 126; 121 | 142; 132 to 143 |
| Front elbow, pull | 147 | 63 to 147 | 140 to 144 |

Sources: Felton et al. 2019 (male and female fast bowlers), a 2023 Journal of Sports Sciences study of 45 fast
bowlers, a review of batting technique (Elliott 1993, Stretch 1998, Stuelcken 2005, Taliep 2007),
McErlain-Naylor et al. 2021 (power hitting), a study of the pull by five university players (small), and
King et al. on elite finger spin. They are averages of groups; no single player is copied.

## What

- `src/stage/posture.ts`: stand up on a leg to a knee angle, lean the trunk, move a foot, and keep both legs
  within reach (the heel lifts, then the toes drag). Laid over the recordings; no new files to download.
- Fast bowler: longer last stride, firm front leg, trunk over to the left. Spinner: more side on, then
  further round, on his own release point.
- Batter: waits at the crease (35 cm further back than before), strides with the front foot while the back one
  stays, and bends from the hips to the ball. Before, his whole body was pulled down to a low ball.
- Keeper: steps across instead of sliding. Fielder: throws over a firm front leg with the arm out.
- A ball hit along the ground now leaves from where the bat met it. Before, it jumped to 75 cm at once.

The rules of the match (timing, runs, wickets) are untouched. `test/posture.test.ts` holds the positions in
their ranges.

## Not solved

Keeper, sweep, scoop and glide have no published angles that we found; they were judged by eye. The timing and
flow of a real cricketer still need real recordings.
