# 0064: Skip set and Skip to tournament

Date: 20 December 2026. Status: accepted (owner).

## Why

The owner asked for two creator buttons in the auction room: **Skip set** (the rest of the open
player's set) and **Skip to tournament** (every player left). The first version changed the
auction state from TypeScript using field names the auction does not use (`cursor`, `finished`,
`bidder`) and read the lot list as a hash. Skip to tournament only blanked the open lot's id and
deadline, so the lot closed with an empty id and the auction carried on; Skip set never did
anything. Fixed by doing both in one Valkey script, like every other auction step.

## Rules (owner decisions, 20 December 2026)

- **The player on the block closes as usual first**: sold to the leading bidder, with a
  right-to-match offer if one applies, otherwise unsold. A right-to-match step already running
  keeps its own timer. Bids after the skip are refused (`LOT_CLOSED`).
- **Skipped players count as unsold.** After Skip set they come back in the unsold (accelerated)
  round, if the league has one, in their first order. After Skip to tournament there is no unsold
  round. Either way they can fill short squads when the auction ends (README "Squad below 18").
- **Skip set is not offered in the unsold round** (that round has no sets); Skip to tournament is.
- **The creator confirms each skip** on the page before it is sent; it cannot be undone.
- Only the creator; neither while paused (`AUCTION_PAUSED`). Skip set needs a player on the block
  (`LOT_CLOSED`); Skip set in the unsold round, or any skip after the auction, is refused with the
  new code `SKIP_NOT_ALLOWED`.

## How

- `SKIP` (lua.ts) checks the rules, records `skipTo` (the last lot to skip) and `skipMode` in the
  state hash, and makes the open lot due now (its deadline, or the gap's end between players).
  Skip to tournament also turns the league's unsold round off for this auction (`accel` 0). A
  second skip only reaches further.
- `TICK`, as the next lot would open, writes an `unsold` ledger entry for each skipped lot (with
  `"skipped":true`; PostgreSQL marks the lot `UNSOLD` as for any unsold lot, so a rebuild resumes
  after them), adds them to the unsold-round list after Skip set, moves `lot` to `skipTo`, and
  sends one room event, `auction.skipped { mode, lots }`, then opens the next lot or finishes.
- The set of a lot is read from its player summary (`auctionSet`); the lot format is unchanged.
- The browser refreshes the players list on `auction.skipped` and announces it.

## Limit

If Valkey is lost and the auction rebuilt in the seconds between a skip and the open lot closing,
the skip is forgotten (it lives only in Valkey); the creator presses it again.

Tests: `backend/server/test/skip.test.ts` (sale then skip, set boundary, unsold-round list,
PostgreSQL rows, no unsold round and finish, skip between players, right-to-match timer kept,
every refusal) and `frontend/web/test/auction.test.ts` (which buttons show).
