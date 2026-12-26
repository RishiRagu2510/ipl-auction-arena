# 0067: Saving hand cricket results

26 December 2026.

**Problem.** After a hand cricket match, Next match did nothing and the matchday stayed "being
played". The result was often never stored:
- when the last ball ended by the 7 seconds running out, nothing stored it;
- the scorecard check, written for simulated matches, refused cards with a missed ball (minus 5), a
  no-ball the batter also picked on, or a Super Over;
- the simulator's 20-second windows ran on for the same match, so after about 13 minutes a simulated
  result could be stored instead of the one played.

**Now.**
- `advance` (the one place that moves a matchday on) stores a finished hand cricket match and ends
  the matchday. It also runs every minute, so matches left over but unsaved are picked up.
- Cards record penalties (`penalty` on a ball and an innings), and Super Over balls are kept apart
  from the match's. A batter's number on a no-ball counts as byes, not against the bowler.
- The simulator keeps out while a hand cricket match is being played. If nobody touches it for 5
  minutes, or the creator uses Simulate the rest, it finishes the match as before. 5 minutes is my
  choice (`HAND_IDLE_MS`), for the owner to change.
- After a pause, the open ball gets its 7 seconds again.
- When a bowler misses twice in a row, the server picks the third ball, as the rules in `hand.ts` say.
- Next match leaves the finished match and shows the next matchday. The winner is shown only once
  the match is over.
- Owner request, later the same day: the live card's Bowlers table shows who bowled the last over and
  who bowls this one, from the moment he is chosen. The server sends the last over's bowler at the end
  of the innings being played. The highlighted bowler button is always the one bowling.
