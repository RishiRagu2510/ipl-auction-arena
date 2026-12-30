# 0085: Stars in matches played ball by ball

30 December 2026. Status: accepted (the owner approved these exact rules).

**Problem.** In hand cricket only the numbers decided, so a player bought for ₹14 Cr was worth no more
than one for ₹30 L.

**Who is a star.**
- The 3 dearest players of the squad by contract price (equal prices: the lower player id). Always 3 a team.
- At most 2 others in form: the rule of ADR 0077, at least 2 of a player's latest 3 matches in this
  league, averaging 35 runs or 2 wickets. The furthest over the mark first. Form carries over from the season before.
- Nobody counts twice. Computer teams have stars by the same rule. A substitute has his bonus once he comes on.

**One bonus a star, a match.**
- Batter, keeper: his first out does not count. No run, he stays, and it is a fair ball.
- Bowler: one danger ball, when the owner chooses. His number and the ones beside it on the buttons are all out
  (4 is beside 3 and 6). Not on a free hit. It is used whatever happens. The other owner sees it only afterwards.
- All-rounder: whichever comes first.
- The computer, and an owner who is away, bowl it at a seeded random moment (1 ball in 6).
- It can be used in a Super Over if it is still there.

**Where.** Season and quick matches played ball by ball; quick matches keep no form, so only the 3
dearest. Simulated matches already use ratings: no change. Results already stored do not change.

**How.** Stars are worked out when the match begins and stored with it (`tournament.hand.stars`, migration
0011), so it is replayed the same every time. A match already being played has none. `HandInput.stars`,
`HandBall.danger`, `BallEvent.dropped` and `danger`; the scorecard lists every bonus used.

**Fair?** 600 matches with random numbers: with stars on both sides the home team won 48.3% (49.2% without
any). With stars on one side only it won 63.3%, so they matter. A first innings rises from 122 to 147 on average.
