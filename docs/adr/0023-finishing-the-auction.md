# ADR 0023: Finishing the auction

- Status: accepted
- Date: 18 December 2026
- Task: P1-10

## Owner decision (18 December 2026)

1. **A squad still short after the fill holds the season.** Every sale is saved as a contract. The season stays in `AUCTION` with `seasons.held` naming the short franchises and how many places each is missing, and the room gets `season.held`. An hourly job (`auction.retry-held`) tries again, so the season finishes once the reserve list allows. This can happen only while the reserve list is missing or used up.

## How it works

2. **Trigger.** When the ledger writer has written an auction's `finished` entry, and before acknowledging it, the worker queues a pg-boss job `auction.finish` with the room as its `singletonKey`, so it is queued once. Because this happens before the acknowledgement, a crash queues it again, harmlessly.
3. **The job is safe to repeat and runs in this order:**
   - If the season is no longer in `AUCTION`, nothing happens.
   - If any lot is still `PENDING`, or the room has no `finished_at`, the ledger is still being written (for example, a dead worker's entries are being taken over). The job fails and pg-boss retries it, up to 30 times, 2 s apart.
   - **Exact match with the ledger.** Every sold lot's franchise and price must be its highest bid in `auction.bids`, and an unsold lot must have no bids. Any difference stops the job with the lots named, and nothing is written.
   - Squads are worked out from contracts already active plus this auction's sales. Purse = season purse minus their prices. No purse column is stored, because the contracts are the record.
   - `fillSquads` chooses fills from the real players nobody bought (in either round) and the reserve list (`catalog.players.is_reserve`, loaded from the owner's file).
   - In one transaction: write the sales as contracts (`AUCTION`, or `ACCELERATED` for the second round). Then either hold the season, or check every squad (18 to 25 players, at most 8 overseas, purse not below zero), write the fills as `FILL` contracts at the price chosen, and move the season to `LEAGUE_STAGE`. Contract writes skip a player already under an active contract, so a repeat writes nothing twice.
   - After the commit: `auction.filled` (if any fills), `season.phase`, and the live auction state is removed from Valkey. The room's event stream stays. `room.state` then comes from the contracts.
4. **Contract and schema changes.** New events `auction.filled`, `season.held` and `season.phase`. Round-2 sales now say `ACCELERATED` in `lot.sold` and in the contract. `catalog.players.is_reserve` is added (a reserve is never in the auction pool), and so is `league.seasons.held`.
5. **Workers stop promptly.** A worker sleeping between loop steps now wakes at once when it is stopped.

## Result

A whole real auction (1 person, 9 bots) went through the full production path: auction, ledger, finish job, contracts and the move to `LEAGUE_STAGE`. 204 players were sold and 3 filled from unsold players. The squads ended at 18 to 23 players, all legal, and the sales matched the bid ledger exactly. Tested separately: a finish before the ledger is complete waits; a result that does not match the ledger is refused; a season that cannot reach 18 is held and later finished by the hourly job.
