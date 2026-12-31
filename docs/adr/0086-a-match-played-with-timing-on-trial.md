# 0086: A match played with timing, on trial

30 December 2026. Status: accepted as a trial (the owner asked for it; he decides after playing it). The picture, hitting left or
right, and the numbers under *Fair?* were changed the same day: ADR 0087.

**Problem.** Hand cricket is a choice of numbers. The owner wants to feel the bat and the ball, as in timing
games, and asked how bowling would work.

**What it is.** In the *Quick match* tab, 2 overs or 3 wickets a side against the computer, *Easy* or *Normal*.
- **Batting:** one press, *Along the ground* or *Big hit*, as the ball arrives. Within 60 ms is perfect, 145 ms good,
  270 ms early or late, else a miss. A yorker cannot be lifted, a short ball not be pushed: one step worse.
- **Bowling:** one of 4 balls (fast, slower, yorker, spin), one of 3 lengths, then stop the meter. Green goes where it
  was meant; yellow misses its length (a yorker becomes a full fast ball); red is a full toss, or 4 times in 10 a wide.
- **The computer's batter** reads the last 3 balls: the more of the same kind, the better he times it. After
  a fast ball he is through a slower one too early. A yorker on green is hard whatever he expects.

**It runs on the player's device.** This is an exception to rule 3 (the server decides), and only because nothing
counts: it is not sent, stored or shown to anyone. Before it can count, or be played with a friend, the server must
choose the balls and judge the presses, and a press's time comes from the player's device, so it can be faked.

**How.** `@arena/cricket-physics` `timed.ts`: `playTimed(seed, first, inputs, level)` is pure and replays the same.
It uses the ball paths of the 3D test. The flight is shown 1.6 (Easy) or 1.25 (Normal) times slower than real. No server or database change.

**Fair?** 3,000 matches for each kind of invented tester (how far off his presses are is assumed, not measured):

| Presses off by about | Easy, won | Normal, won |
|---|---|---|
| 130 ms, always the same ball | 26% | 14% |
| 80 ms, always the same ball | 55% | 40% |
| 80 ms, mixed balls | 91% | 80% |
| 50 ms, mixed balls | 99% | 95% |

So varying the bowling matters. Real players decide whether the numbers are right.

**Later, only if the owner likes it:** stars, 5 overs, tired bowlers, playing with a friend.
