# 0079: Right to match: the holder names his price

30 December 2026. **Owner decision.** Until now a claimed card followed the official IPL steps (ADR 0033):
the winner raised, the holder matched. The owner wants the team with the card to name a price of its own,
with one answer for the other team.

**The steps**
1. Bidding ends. The team that released the player, if it has a card and could pay the winning bid, is asked.
2. It names any whole lakh from the winning bid up to its maximum bid, or passes.
3. The winner answers once. He pays more, at least the next bid step above that price, and has the player;
   or he lets him go, and the holder buys him at the price it named, with a card.

Each step has the league's bid timer (10 s). No price named is a pass; no answer lets the holder buy. A
winner who cannot pay a step more is not asked. A card is used only when the holder gets the player.

**Claude's choices, for the owner to change**
- The winner's answer on the screen is one button, *Keep him for* the next step: nothing is gained by
  paying more than that, as his answer is final. So the holder does best to name the most the player is
  worth to it, not a little over the bid.
- On the screen the price is typed in crore ("13.5") or built with +₹50 L, +₹1 Cr and +₹5 Cr; it is kept in
  whole lakh.
- A bot with a card names a price halfway from the winning bid to what the player is worth to it. A bot that
  won pays the next step if he is worth that to it.
- The rules lab still lets a holder take the player at the winning bid, as before (ADR 0033).

**Records.** A price above the winning bid is stored as a bid of the holder's, so a lot's price is always
its highest bid. The event `rtm.claimed` carries the price; `rtm.raised` is the winner's final answer; the step
`MATCH` is gone. `rtm.decide` takes an optional `amount`.

**Putting it online.** No database change. The server and the web app belong together: put both online when
no auction is running. A page still open from before needs a refresh.
