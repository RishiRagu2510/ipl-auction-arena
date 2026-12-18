# ADR 0032: Retention contracts and the retention screen

- Status: accepted
- Date: 19 December 2026
- Task: P2-03

## Choices the docs did not cover

1. **Picks take effect when the window closes, in the same transaction as the close** (`applyRetentions`):
   - every contract carried into the window ends with the previous season (`to_season = n − 1`);
   - each kept player starts a new contract this season: source RETAINED, price = his retention price (mini: the price paid; mega: the slab, or ₹4 Cr uncapped).
   - A new row, rather than editing the old one, keeps the history of what each player cost in each season. A player kept season after season has one contract per season.
2. **Purses follow from the contracts.** A franchise's purse left is the season purse minus contracts that began this season (ADR 0029), so retained prices come off with no separate purse record. Right after the reveal the room gets `season.phase` with every franchise's new purse and squad size.
3. **Released players** have no open contract. They return to the pool built in P2-05 (released players, earlier unsold, new entrants).
4. **Mega slab order is the owner's pick order** (README: "capped ₹18 Cr, ₹14 Cr, ₹11 Cr, ₹18 Cr, ₹14 Cr in that order"). The total does not depend on the order, but each player's price does, and that price is what a later mini season keeps. The screen shows each pick's price and lets the owner move a capped pick earlier.
5. **The screen checks with the server's own rules.** `frontend/web/src/season/retention.ts` uses `checkRetentions`, `retentionPrices` and `rtmCards` from `@arena/rules`:
   - It shows the count against the cap, the cost, the purse left and the RTM cards, and names any broken rule in words.
   - It disables the button while any rule is broken. "Keep nobody" is a valid submission.
   - The server checks again: 6th pick `TOO_MANY_RETENTIONS`, duplicate `DUPLICATE_PLAYER`, over the purse `PURSE_EXCEEDED`, not your player `NOT_IN_SQUAD`.
6. **After the close** the card lists every franchise's kept count and cost.
