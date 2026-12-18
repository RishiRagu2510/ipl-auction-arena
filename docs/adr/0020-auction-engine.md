# ADR 0020: Auction engine

- Status: accepted
- Date: 17 December 2026
- Task: P1-07

## Owner decisions (17 December 2026)

1. **Lot order:** sets in `auction_set` order. Within a set, players are drawn by a seeded shuffle (`auctionOrder` in `@arena/rules`, sorted by player id first so only the seed matters). A fresh seed is drawn when the auction starts and stored in `auction.rooms.seed` and in the season's frozen rules, so the order can be reproduced.
2. **3 seconds between lots**, as a league setting (`lot_gap_seconds`, 0 to 30).

## How it works

3. **Valkey decides; one script per step.** The Lua scripts in `@arena/auction` (`lua.ts`) start the auction, take a bid, tick, pause and resume. Each runs atomically and does three things or none: changes the lot, appends the room event (stream entry `0-<seq>`, as in ADR 0019) and appends a ledger entry. They read Valkey's own `TIME`, so every process uses one clock for deadlines.
4. **A bid** names the lot, the amount and `seenSeq`: the room seq of the last price the client saw (`lot.opened` or `bid.placed`). It is refused, in this order, when:
   - the auction is paused (`AUCTION_PAUSED`);
   - it names the wrong lot, the lot is between lots, or the deadline has passed (`LOT_CLOSED`);
   - the bidder already leads (`ALREADY_HIGHEST_BIDDER`);
   - `seenSeq` is older than the current price (`STALE_BID`, with the current price and its seq);
   - the amount is not the base price or the next step (`BELOW_BASE_PRICE`, `NOT_NEXT_INCREMENT`);
   - the squad is full (`SQUAD_FULL`), or the lot is overseas and the overseas limit is reached (`OVERSEAS_LIMIT`);
   - the amount is more than the purse (`PURSE_EXCEEDED`), or more than the maximum bid, which keeps ₹30L per slot still needed to reach 18 (`ABOVE_MAX_BID`).

   An accepted bid resets the deadline to the full timer. Each answer is kept for an hour under its `commandId`, so a repeated command gets the first answer and never makes a second bid. Of two bids for the same price, the first to reach Valkey wins and the other is stale. Tested with 10,000 pairs, the second sent 0 to 20 ms after the first: exactly one winner each.
5. **Rules parity.** The scripts carry their own copy of the bid steps. A test compares them with `nextBid` from `@arena/rules` at every price from 0 to 12,100 lakh. The limits (18, 25, 8, ₹30L) come from `AUCTION_DEFAULTS` as arguments.
6. **Timer.** A sorted set holds each running auction's next step time: going once at 6 s left (only when the timer is longer than 6 s), going twice at 3 s, then the deadline. Workers ask for what is due (by Valkey's clock) every 100 ms and run the tick script. Several workers may tick the same auction safely. A lot with no bid by its deadline goes unsold. The next lot opens after the gap, and after the last lot `auction.finished` is sent. (Unsold players' accelerated round, P1-09, and writing contracts, P1-10, come next.)
7. **Ledger.** One stream for all auctions, read by a consumer group of workers. Each entry is written to PostgreSQL with a statement that is safe to repeat: `auction.bids` (append-only, enforced by a trigger, keyed by `commandId`), and lot results in `auction.lots`. Then the entry is acknowledged and deleted. A worker that dies leaves its unfinished entries pending, and another worker claims them after `LEDGER_CLAIM_IDLE_SECONDS` (5 by default). Tested by killing a worker during 1,200 bids: it held 33 to 56 unfinished entries, and every accepted bid reached PostgreSQL.
8. **Start.** Only the creator starts the auction (`auction.start` over the WebSocket), and only season 1 (a mega auction) from `SETUP`; later seasons start after retention. In one transaction the season moves to `AUCTION` with its frozen rules (seed, timer, gap, purse, limits, ratings version), and the room and its lots are written. Then the live state goes to Valkey. A second start changes nothing.
9. **Losing Valkey.** If Valkey loses a running auction, starting again rebuilds it from PostgreSQL. Closed lots stay closed, and purses and squads follow the sold lots. The open lot starts again with no bids, because its bids were only in Valkey. To make that rare, the Compose file now turns on Valkey's append-only file; production must do the same.
10. **Contract changes.** New creator commands `auction.start`, `auction.pause` and `auction.resume`. `auction.resumed` now carries the open lot's new `deadline`, or null between lots, so clients can redraw the countdown. A refused bid answers only its bidder (`bid.rejected`); accepted bids reach everyone as `bid.placed`.
11. **room.state** during an auction comes from Valkey: the live purses, squads and overseas counts, and the open lot with its leader and deadline.

## Not done here

- Bots bidding (P1-08), the accelerated round and short squads (P1-09, decision D1), contracts and the season's next state (P1-10), and RTM in mini auctions (phase 2).

## Change (18 December 2026, found during P1-15)

Each entry is now acknowledged and deleted in one MULTI/EXEC transaction. With two separate commands, a worker killed between XACK and XDEL left an acknowledged entry in the stream that no worker would claim again. It was harmless for the data (the row was already written) but a leak. A regression test (`auction.test.ts`, "acknowledges and deletes each entry in one transaction") fails against the old code.
