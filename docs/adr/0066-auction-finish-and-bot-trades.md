# 0066: Finishing the auction with a trade window for one owner, and bot trades

26 December 2026. Amends ADR 0065.

**Problem.** After Skip to tournament the room said "The auction is over" with empty squads, and a
reload showed "Next player coming up...". The finish job failed on a column (`trades_until`) and a
table (`league.members`) that do not exist, was retried 30 times, and gave up, so the season stayed
in AUCTION.

**Now.**
- The finish opens the trade window with `openTradesIfAny`, as ADR 0065 did. As the code of 25
  December intended, one human owner is enough. With none, the season goes to the league stage.
- Bots' own trades (at most two swaps) run after the finish is saved, in a transaction of their own,
  so a problem there cannot undo the auction.
- `auction.retry-held` also finishes auctions that are over but whose job gave up. It runs hourly and
  when a worker starts, so a restart or deploy recovers stuck leagues.
- `room.state` carries `finished: true` while the squads are being saved, so a reload no longer says
  a player is coming up. The trade window appears by itself.
- Owner request, later the same day: a *Continue to trade window* button on that screen. It asks the
  server to finish now (`POST /leagues/:id/auction/finish`, any member) and keeps asking for up to 30
  seconds, so it also restarts a finish that gave up.

**Not changed.** README section 2 still says trades are between human owners only and need two of
them. The owner should confirm the new rule before it is rewritten.
