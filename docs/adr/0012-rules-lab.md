# ADR 0012: The rules lab (`pnpm sim`)

- Status: accepted
- Date: 17 December 2026
- Task: P0-09

## Decisions

1. **`tools/rules-lab` (`@arena/rules-lab`)** is a developer tool that runs in Node through `tsx`. It reads the real data files and uses `@arena/rules` and `@arena/sim-engine`. The boundary check gains a `tools` zone: a tool may import shared packages, Node and libraries, never the game's frontend or backend, and nothing may import a tool (two tests).
2. **A season:** retention window (none in season 1), auction, Table A/B league stage, then Qualifier 1, Eliminator, Qualifier 2 and the Final.
   - **Retention:** bots keep players by AUTO_TOP (ADR 0011). Mini retentions keep their contract price. Mega retentions pay the capped slabs in the order picked, and ₹4 Cr for uncapped players. The purse is `seasonPurse` minus the retention cost, and RTM cards are `rtmCards`.
   - **Auction pool:** every player not under contract.
   - **Lot order:** set by set; within a set, a seeded shuffle. Bots are asked in turn, starting from a different bot each lot, until nobody raises.
   - **Unsold players** get one accelerated round and then stay in the pool.
   - **Right to match:** in mini auctions, a released player won by another franchise may be matched by the franchise that released him, if it has a card (README). There is no raise by the winning bidder.
   - **XIs:** a v0 bot captain picks 4 batters, a keeper, 2 all-rounders, 2 pace and 2 spin where possible, at most 4 overseas and at least 5 bowlers.
   - **Ties:** a tie is settled by the engine's Super Over stub.
3. **Checks, never corrections.** After every step the lab checks squads (18–25, at most 8 overseas), purses (0 or more), one contract per player, and retentions. Any break is a recorded violation, and the command exits with code 1. A short squad would be reported, not filled, because decision D1 is still open.
4. **Seeds.** Each league, season and step gets its own seed from `mixSeed`, made of integer operations only. The same `--seed` gives identical output.
5. **Ratings** stay at the approved role starting values in every season until the phase 5 ratings update. The report says so.
6. **Report.** The text report goes to the console, with `--out` for JSON. The seed-42 run is saved in `docs/reports/phase0-sim-seed42.md` and `.json` for the P0-10 review.
