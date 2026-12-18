# ADR 0022: Accelerated round and short squads

- Status: accepted (the reserve step waits for the owner's file)
- Date: 17 December 2026
- Task: P1-09

## Owner decisions (17 December 2026)

1. **D1: option (A).** A squad still below 18 is completed first from real unsold players at their base price, then from a reserve list of real uncapped Indian domestic players at ₹30 lakh that the owner supplies (`data/input/reserve_players.csv`, format in `docs/data/reserve-players.md`). No players are generated. The README's "emerging players" and `generated_for_league` are replaced by `is_reserve`.
2. **Accelerated round:** every player unsold in the main sets comes up once more, in the order he first came up, on the league's normal timer. Anyone unsold again stays in the pool for the next season. There is no third round. It runs only when `accelerated_round` is on (default on).
3. **Fill choice:** the role the squad lacks most against the bots' role targets, then the higher rating (equal for everyone in season 1), then the higher base price, then the lower player id.

## How it works

4. **In Valkey**, each lot entry carries a second lot id kept for the accelerated round, and the main round's unsold lots are listed as they close. When the last main lot closes, one script step does the following:
   - appends the unsold players as new lots, numbered after the main sets, with their new ids;
   - sends `auction.accelerated { lots }`, a new contract event;
   - writes an `accelerated` ledger entry.

   Then the round runs like the main one. A rebuild from PostgreSQL restores the round and the main round's unsold list.
5. **In PostgreSQL**, `auction.lots` gains `round` (1 or 2). A player may have one lot per round, so `UNIQUE (room_id, player_id)` becomes `UNIQUE (room_id, player_id, round)`. The ledger writer inserts the round-2 lots, which is safe to repeat.
6. **`fillSquads`** (`@arena/rules`, pure) chooses fills. The shortest squad picks first, one player per turn, then the next shortest, and so on. It never breaks the overseas limit, never passes 25, and never spends money needed to keep ₹30 lakh for each place still missing. It reports any squad the reserve list could not complete. Writing the chosen fills as `FILL` contracts is part of P1-10 (finishing the auction).

## Still to do for P1-09

- The owner prepares `reserve_players.csv`. Claude then adds the loader with every check in the format document, loads reserves into the catalog with `is_reserve`, tests the reserve step on that real file (currently a to-do test), and ticks P1-09. Its "done when" says every franchise ends with at least 18, which needs the reserve list in the worst case.
