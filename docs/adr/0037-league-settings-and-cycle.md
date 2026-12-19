# ADR 0037: League settings and the mega/mini cycle

- Status: accepted
- Date: 19 December 2026
- Task: P3-01

## Owner decisions (19 December 2026)

1. **Phase 3 may start while gate G2 waits** for the owner's check by hand (as with G1).
2. **The creator may change every league setting**, from a settings card on the league page (`PATCH /api/leagues/:id/settings`).
3. **A change applies from the next season.**
   - The current season keeps the rules frozen when it was created. Season 1's rules freeze when its auction starts.
   - So a new cycle length can move the next mega season.
4. **A mega auction every 2 to 10 seasons.**

## The settings and their ranges (`LeagueSettings` in `@arena/contracts`)

| Setting | Range |
|---|---|
| Mega auction every | 2 to 10 seasons |
| Bid timer | 5 to 60 s; it also times each RTM step |
| Gap between players | 0 to 30 s |
| Accelerated round | on or off |
| Players kept in a mini season | 0 to 10 |
| RTM in mini auctions | on or off |
| Retention window | 1 minute to 7 days |
| If an owner misses the window | keep the best, or nobody |
| Season 1 purse | ₹10 Cr to ₹500 Cr |
| Purse rise each season | ₹0 to ₹50 Cr |

The two ranges the owner did not set, players kept (0 to 10) and the purse limits, are my choices. The purse limits keep any legal squad affordable.

**Validation.**
- The contract checks every range, refuses an empty change and refuses unknown keys.
- The database repeats the new limits (migration `league/0006_settings.sql`).
- Only the creator may change settings (`NOT_CREATOR`). Every member sees them.

**Not here yet.** Group meetings and the ratings adjustment limit stay out until their phases (tournament, ratings).

## The cycle

- **How a season gets its kind.** `seasonKind(n, megaEvery)`: season 1 is mega, then every `megaEvery` seasons. Seasons 1, 1 + N, 1 + 2N, ... are mega.
- **At rollover.** The next season's kind, purse and rules come from the settings as they are then (P2-01). The tests check 8 seasons with the default (mega, mini, mini, mega, mini, mini, mega, mini), and a change at season 5 that applies from season 6.
- **Mega seasons after season 1:**
  - 6 retentions, at most 5 capped and 2 uncapped.
  - Slab prices in pick order.
  - No RTM cards.
  These rules already existed (P0-03, P2-02, P2-03, P2-04); the tests now run them in season 4.
- **The room.** The season card names the next season's kind and purse from the league's settings, not the defaults.
- **The settings card** shows the next three seasons' kinds.

## A test changed

The retention test for a cost over the purse set the league purse to ₹5 Cr, which is now out of range. It now sets the season's own purse instead.
