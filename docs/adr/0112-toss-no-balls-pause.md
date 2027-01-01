# ADR 0112: A toss in the middle, no-balls, the new man after a wicket, the Impact Player and pausing in 3D

Date: 1 January 2027. Status: accepted (owner: five points with two pictures, "toss should be done like real", "after wicket only we need to decide
who next should be", "impact players can be done inside that", "able to pause it or resume it", bowling at the side of the screen with the
ball first and then the speed, "above the line … no-ball … show that in replay also").

- **Toss** (matches of the season). Both captains and the umpire stand in the middle. The away side calls, as in hand cricket; against the
  computer the owner does. The coin comes from the match's seed, which the server does not tell before the call. The winner chooses. Our own plain
  coin: H and T. A quick match keeps its two buttons.
- **The new man.** Asked only after a wicket (`TimedInput.comes`, on the ball after it). Against the computer it is sent with that ball.
  Between two owners it is a turn of its own (`NEXT`) before the bowler's; who is late sends the next in his order. This replaces the "Next
  in" button of ADR 0111; `TimedInput.next` stays in the rules, for matches begun before.
- **Impact Player** (README rules): once a side, one of the substitutes of the matchday's list, before an innings, between overs or after a
  wicket; at most four from overseas; nobody at the crease; the overs still to come must be bowled by somebody. He who goes off takes no more part. It
  is in the stored result like in the other matches. Not in a Super Over, nor in a quick match (no substitutes there). The computer does not use its own in 3D.
- **Pause.** Before the ball leaves the hand at once (the same ball is bowled again), else after that ball. Against the computer the match
  waits up to 30 minutes, between two owners 5, and either of them lets it go on. Then the usual clock and the 5 minutes of idle time run again.
  The creator's own pause is a separate thing and stays.
- **Bowling at the side.** Round buttons for the ball (1), then an upright speed meter (2); the pitch is free. The swing and spin dial of
  ADR 0108 is gone: a ball has its usual swing or spin. Faster is still less accurate.
- **No-ball.** Above the meter's line his foot is over the crease: one run, not one of the over, nobody out but run out, and the next ball is
  a free hit (a wide does not use it up). The replay shows the foot and the crease. The computer's bowlers overstep in about 3 balls of 100.

**Older matches.** Each match keeps the rules it began with (`tournament.timed.rules`), so one in progress is worked out as before.

**Database.** Migration `0013_timed_toss_and_pause.sql`, only added columns and one that may now be empty. Order: migrate, server, web app.
