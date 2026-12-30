# 0081: Changes during a match, and positions in the auction

30 December 2026. Status: accepted (owner requests).

## During a hand cricket match

Hand cricket had no team changes once it had begun; over by over (ADR 0045) had the Impact Player.

- **The batting order.** The owner may reorder the batters still to come, at any time, also while his
  side is in the field. A batter who has just come in can still be changed until his first ball,
  so after a wicket the owner chooses who comes in. Batters who have faced a ball stay.
- **The Impact Player.** The README's rules: once a match; at the start of an innings or an over, or
  after a wicket; one of the substitutes named before the match; the overseas limits; the replaced
  player cannot return. Nobody at the crease or bowling the over may be replaced, and the side must
  still be able to bowl its overs. In for a batter still to come he takes his place; in for one who
  is out he goes in last. Not in a Super Over.
- **Nothing else about the XI** can change once the match has begun: that is cricket's rule, and the
  Impact Player is its one exception.
- The computer's sides make no changes: in hand cricket the numbers decide, not the players.
- **Engine.** `HandInput.changes`: each change with the number of balls bowled before it. A match is
  still its seed, sides and inputs, replayed the same every time. What the owner is offered
  (`HandState.next.teams`) and what is applied come from the same function; the server checks against
  it (`HAND_REFUSED`). A swap after a wicket in mid-over keeps the ball it came at (`ImpactSwap.ball`).
- A substitute no longer bowls without having come on: the default bowler was taken from the whole team
  sheet once the XI's bowlers had bowled out.
- **Stored** in `tournament.hand.changes` (migration 0010); quick matches keep theirs in Valkey.
  `POST /seasons/:id/hand/:matchNo/team` and `/leagues/:id/quick/:host/team` take an order or a swap.
- Playing a friend, a swap gives at least 7 seconds for the next ball; a new order gives no extra
  time, so nobody can use it to stop the clock.

## In the auction

- The squad coach says where the player on the block would bat and whether that position is open,
  filled (a reserve is still useful) or full. Shown with or without the AI, and the AI is told it.
- **By role only**: 4 batters (1 to 4), a keeper (5), 2 all-rounders (6 and 7), 4 bowlers (8 to 11),
  the side of the team of the season; reserves up to the bots' targets. Real batting positions are not
  in our data, so none is claimed (project rule: real data only).
- The coach now counts the whole squad. It counted only this auction's purchases, so from season 2 it
  left out the players kept.
