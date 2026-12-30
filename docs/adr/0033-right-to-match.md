# ADR 0033: Right to match in the live auction

- Status: accepted; the steps are replaced by ADR 0079 (30 December 2026)
- Date: 19 December 2026
- Task: P2-04

## Owner decisions (19 December 2026)

- **The official IPL steps**, not a simple match:
  1. the holder is offered the match;
  2. if it claims, the winning bidder makes one final raise;
  3. the holder may then match the raise.
- **Each step has 10 seconds**, the league's bid timer (5 to 60 s setting). No answer means no match.

## Choices the docs did not cover

1. **Who is offered.** The offer goes to the franchise whose contract with the player ended with the previous season and who did not keep him (`releasedPlayers`). It is made only if that franchise:
   - is not the winner;
   - has a card left;
   - could legally pay the winning bid under the same rules as any bid: squad below 25, overseas below 8, and the maximum bid (₹30L kept for each slot still needed to reach 18).
   Otherwise the lot is sold at once, with no offer and no wait.
2. **The final raise** is any whole number of lakh from the next bid step up to the winner's maximum bid. It does not have to land on a bid step, as in the IPL, where the raise is free. "No raise" means the holder buys at the winning bid.
   - If the winner cannot pay even one step more, the claim ends the lot at once: the holder buys at the winning bid.
   - If the raise is more than the holder could legally pay, the winner buys at the raise at once.
3. **Cards.** A card is used only when the holder gets the player (source `RTM`). Passing, a timeout or declining a raise keeps the card.
   - Cards = 5 minus players kept, from the retention window (`seasonRtmCards`). There are none in mega seasons or with `rtm_in_mini` off.
   - When Valkey's state is rebuilt, the cards used are counted back from `auction.lots.rtm`.
4. **Records.**
   - The raise is stored as the lot's last bid (`auction.bids`), so the lot's price is always its highest bid.
   - An RTM lot has `rtm = true`, and its buyer is the holder, not the top bidder. The finish check (`auctionOutcome`) accepts exactly that.
   - At the finish, RTM sales become `RTM` contracts.
5. **Live protocol.**
   - Events: `rtm.offered` (holder, winner, price, deadline), `rtm.claimed` (deadline), `rtm.raised` (amount, deadline), `rtm.decided` (used), then `lot.sold` with source `RTM` or `AUCTION`.
   - Commands: `rtm.decide {use}` from the holder (claim, or match the raise; false passes) and `rtm.raise {amount | null}` from the winner.
   - Refusals: `RTM_NOT_ALLOWED` (not your step), `LOT_CLOSED`, `AUCTION_PAUSED`, `NOT_NEXT_INCREMENT`, `ABOVE_MAX_BID`, `SQUAD_FULL`, `OVERSEAS_LIMIT`.
   - Bids are refused with `LOT_CLOSED` once the RTM steps start.
   - `room.state` shows the step (`lot.rtm`) and each franchise's cards left. Pausing keeps the step and its time left.
6. **Bots.**
   - As holder, a bot uses the card when the price is within its value (`botUsesRtm`, as in the rules lab).
   - As winner, a bot raises to its own value, capped at its maximum bid, or makes no raise if its value is below the next step.
   - A bot's step comes after its usual 1 to 2 s pause.
7. **The reference.** `settleRtm`, `rtmMatchErrors` and `finalRaiseRange` in `@arena/rules` describe the steps, and property tests check them. The Lua scripts implement the same steps against live state, and the server tests drive every path.

## Known limits

- Mini auctions cannot be started until the pool builder (P2-05). The RTM server tests rebuild a season-1 room's live state as a mini auction, and the full browser flow comes with P2-08.
- A bot sees only this auction's players when it values its squad: players it carried over are not counted. The engine's own checks still apply, so a bot can never break a limit. P2-05 gives bots their carried squads.
- The rules lab (phase 0) still simulates the simple match: the holder matches the winning price, with no raise. Its numbers were reviewed that way.
