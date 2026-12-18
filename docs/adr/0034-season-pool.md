# ADR 0034: The auction pool of later seasons

- Status: accepted
- Date: 19 December 2026
- Task: P2-05

## Owner decisions (19 December 2026)

1. **New entrants come from the admin players import** (P1-14), not from a separate `yearly_entrants.csv`. The README no longer lists that file.
2. **Who may be offered.** In later seasons any active, visible catalog player not under contract in the league may be offered, including players outside the 2027 list (`in_2027_pool = N`). Reserve-list players are never offered: they only complete short squads (decision D1).
3. **Starting a later auction.** The creator starts it with a button once the retention window has closed, as in season 1. The README diagram now says "window closed, then the creator starts it".

## How it works

- **The rule.** `seasonPool(catalog, underContract, seasonNo)` in `@arena/rules`:
  - Season 1: the 2027 pool.
  - Later seasons: `is_active AND NOT hidden AND NOT is_reserve AND not under contract`.
  - Released players, earlier unsold players and new entrants all fall out of this one rule. Every player offered before was either sold (so is under contract or released since) or unsold, and the import adds new players to the catalog.
  - A property test checks that nobody under contract is ever offered, and that nobody eligible is left out.
- **Lot order.** As in season 1 (`auctionOrder`): the sets in order, with the order inside each set drawn from a fresh seed.
- **Who is under contract.** Every open contract (`to_season IS NULL`). After the retention close, only the RETAINED players of this season have one.
- **Starting.**
  - `startAuction` accepts a season past 1 that is in RETENTION with its window closed, otherwise `FORBIDDEN` (and `NOT_CREATOR` for anyone but the creator).
  - The season's frozen rules (P2-01) are kept. Starting adds the seed and fills only missing keys, and the bid timer, lot gap, accelerated round and ratings version come from the frozen copy.
  - A rebuild after a Valkey loss uses the frozen values too. Before, a rebuild read the league's current settings; one test was updated for this.
  - The room gets `season.phase AUCTION` as soon as the auction starts.
- **Player details.** A rebuild reads the lots' players without the pool filters, so a player hidden mid-auction keeps his lot.
- **Bots** now count the squads carried into the season (kept players) when they value a lot. This closes a limit noted in ADR 0033.
