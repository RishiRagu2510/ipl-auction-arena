# 0080: Skipped players cost a fair price

30 December 2026. Status: accepted (owner). Amends ADR 0022 and ADR 0064.

**Problem.** A skip closed the open player at whatever the bid was, often his base price, and after
Skip to tournament every squad was filled at base price. The owner asked that skipped players go
for an increased price.

**Now.**
- **The player on the block** (Skip player, Skip set, Skip to tournament). The bots finish their
  bidding at once, by their usual values (`botsLastBids`). Only the last two bids are placed, as real
  bids, so the ledger still matches every sale and the room does not hear fifty. A person who leads
  can be outbid, as in live bidding; if no bot goes higher he keeps the player at his bid. A bot
  alone in wanting a player nobody has bid for pays one step above base. If nobody wants him he goes
  unsold as before. A right-to-match offer follows as usual, on the new price.
- **Players who fill short squads** (`fillSquads`). Who goes where is unchanged: it is settled at base
  prices first. Then each is priced in the same order, for people's and bots' franchises alike: one
  bid step past the keenest other franchise's value (`botValue`, each franchise's appetite from the
  auction's seed), at most his new franchise's own value, and at least one step above base. The
  purse's needs for that franchise's later fills are set aside first, so a higher price never costs a
  squad a player. A tenth of the purse is kept for the trade window (added the same day: purses spent to
  the last lakh could swap for nobody dearer). Only a purse with no room for a step still pays base price.
- This covers every fill, not only those after a skip. After a full auction the other squads want
  nobody else, so a fill costs one step above base.
- Reserve-list players keep their fixed price.

**Unchanged.** After Skip set the rest of the set comes back in the unsold round, at base price, and
is bid for as usual.

**Known limit.** A bot already leading at base price, with no other bot interested, keeps that price:
nobody bids against himself.

**Seen** with the real pool, ten empty squads and seed 42: ₹2 Cr players went for ₹2.2 to 14 Cr, ₹30 L
players for ₹35 L to 1.1 Cr, and each franchise spent ₹107 to 108 Cr of its ₹120 Cr.

Tests: `shared/rules/test/fill.test.ts`, `backend/server/test/skip.test.ts`,
`backend/server/test/finish.test.ts`.
