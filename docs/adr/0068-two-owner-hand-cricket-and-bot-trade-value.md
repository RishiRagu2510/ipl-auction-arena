# 0068: Hand cricket between two owners, and what a bot accepts in a trade

26 December 2026. Amends ADR 0066 and 0067. Built after the owner said yes to a review of matches
between two people; the numbers below are Claude's choices, for the owner to change.

**Hand cricket between two owners**
- One change to a match at a time (the row is locked). Before, two picks at the same moment could
  lose one, or undo a ball.
- The server takes only 1, 2, 3, 4 or 6, with 4 and 6 at most twice an over. Before, a pick of 5 was
  taken, and nobody can match a 5.
- The clock now runs: 7 seconds a ball, 15 for the first ball of an over (the end-of-over notice and
  choosing the bowler), 10 for each toss step. When it runs out the ball is played without the late
  owner (the rules in `hand.ts`: a missed bat is a dot and minus 5, a missed bowl a no-ball). A late
  toss is called or chosen by the server.
- Against a bot there is no clock, as nobody is waiting. Before, a refresh or a bowler change after 7
  seconds could cost a missed ball.
- An owner who chose *Simulate quickly* is played by the server, and cannot pick.
- The bowler can be changed only before the over's first fair ball.

**Bot trades.** A bot accepts when what it gets is worth at least what it gives, and its best new
player at least three quarters of the best one it loses. Worth: half the base price, moved 3% per
rating point from the role's starting value (as in the auction), plus half the contract price. With a
Gemini key, Gemini may still refuse a fair trade; it can no longer accept an unfair one.

**Solved later.** An owner who leaves for good: ADR 0070.
