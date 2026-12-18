# ADR 0031: The retention window

- Status: accepted
- Date: 18 December 2026
- Task: P2-02

The README fixes the behaviour: the window opens with the season, lasts `retention_minutes` or until everyone has submitted, keeps picks hidden until it closes, applies `retention_default` to a missed deadline, and bots keep automatically. These are the choices it leaves open.

1. **Opening.** Starting the next season (P2-01) sets `retention_deadline = now + retention_minutes` in the same transaction and announces `retention.opened` (season, deadline, the cap: `mini_max_retentions` in a mini season, 6 in a mega one). A league with no human owner closes at once.
2. **Nothing can stall it.** A `retention.close` job is queued for the deadline (one per season). A `retention.sweep` job also runs every minute and closes any window past its deadline. So an owner who goes offline, a lost job or a restart cannot hold a league up (the P2-02 "done when").
3. **Submitting is HTTP** (`PUT /api/seasons/:id/retention`, as the README's API plan says). The WebSocket `retention.submit` command in the contracts was unused, so it is removed. Picks may be changed until the close. Each must come from the owner's own squad (`NOT_IN_SQUAD`) and pass `checkRetentions`; the first rule broken is the reply (`TOO_MANY_RETENTIONS`, `DUPLICATE_PLAYER`, `PURSE_EXCEEDED`, ...). After the close: 409 `RETENTION_CLOSED`.
4. **"Everyone has submitted"** means every franchise with a human owner right now. Bots never hold the window open.
5. **Hidden picks.** `GET` shows an owner only their own picks and squad, plus how many owners have submitted; `retention.submitted` carries only that count. At the close, `retention.closed` and then `retention.revealed` give every franchise's picks with each player's price and the RTM cards (`rtmCards`).
6. **Defaults and bots at the close.**
   - An owner with no submission gets AUTO_TOP (`autoTopRetentions`, Phase 0, ADR 0011), or nobody with `retention_default = NONE`, read from the season's frozen ruleset.
   - Bots use `botRetentions` (good value only, owner review 17 December 2026). Each bot's appetite comes from a seed made from the season's id, and the pool average base from the current catalog pool, until the P2-05 pool builder.
   - League ratings are not built yet (Phase 5), so every player sits at his role's starting value. AUTO_TOP therefore keeps the most expensive players first, then the lower player id.
7. **Prices** come from a new pure function, `retentionPrices` (rules). Mini: each at his last price. Mega: capped slabs in pick order, uncapped ₹4 Cr. They always add up to `checkRetentions`' cost (a property test).
8. **Storage.** `league.retention_picks` holds one row per season and franchise, in pick order, with prices and the source: OWNER, DEFAULT or BOT. `league.seasons.retention_closed_at` marks the close.
9. **After the close the season stays in RETENTION** until its auction starts (P2-05 builds the pool, then the mini auction). Turning picks into RETAINED contracts, ending the others and charging the purse is P2-03, together with the screen for choosing players. For now the room shows the countdown, the submitted count and the revealed picks.
10. **Found on the way:** a P1-09 test hand-steps an auction while a shared background worker runs. The worker could open lot 1 in the moment before the test paused it, so the test then counted one lot off (about 1 run in 3 when run with the other auction tests). The test now uses a lot the worker already opened.
