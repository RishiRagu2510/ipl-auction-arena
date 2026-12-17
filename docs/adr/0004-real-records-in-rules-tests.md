# ADR 0004: Rules tests use the real player records

- Status: accepted
- Date: 17 December 2026
- Task: P0-02 (part 2)

## Decisions

1. **Real records only** (owner decision). Squad, overseas and bidding tests in `@arena/rules` draw their players from `data/input/players.csv`, the 295 players of the official IPL 2027 auction list. Property tests (fast-check) only shuffle and pick subsets of those records.
2. **Bid amounts in property tests** are game output, not data. Each is either a price a real auction could reach from the player's base price through the README increments, or exactly `maxBid`. No player, team or price list is invented.
3. **Tests of pure packages may read files.** The boundary check now allows Node built-ins (such as `node:fs`) in the test files of `rules`, `sim-engine` and `cricket-physics`, so the tests can read `players.csv`. Their source still may not. A separate `tsconfig.test.json` gives the tests Node types and leaves the source with none.
4. **The property tests are checked against a broken rule.** With `maxBid` deliberately reserving one slot too few, both completion properties fail. They passed before they were strengthened to bid all the way to the cap, which showed the first version never tested the edge.
5. **Error codes** (`SQUAD_TOO_SMALL`, `SQUAD_TOO_LARGE`, `TOO_MANY_OVERSEAS`, `DUPLICATE_PLAYER`, `SQUAD_FULL`, `OVERSEAS_LIMIT`, `BASE_PRICE_TOO_LOW`, `BELOW_BASE_PRICE`, `ABOVE_MAX_BID`) are string unions in `@arena/rules` for now. They move to `@arena/contracts` in P1-01.
