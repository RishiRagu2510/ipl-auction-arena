# ADR 0011: Bot policy

- Status: accepted. The settings are to be tuned with the owner against the P0-09 report.
- Date: 17 December 2026
- Task: P0-08

## Decisions

1. **Where.** `@arena/rules` (`src/bots.ts`), because bots are built on its rule checks. Every bid passes `checkBid`, and every retention set passes `checkRetentions`, so a bot never does anything the server would refuse. Every decision returns a reason code (`NEEDS_ROLE`, `FILLER`, `ABOVE_VALUE`, `ROLE_FULL`, `SQUAD_FULL`, `OVERSEAS_LIMIT`, `ABOVE_MAX_BID`, `SQUAD_COMPLETE`, `ALREADY_OWNED`), so its behaviour can be explained.
2. **Preference signal (owner decision).** In season 1 every player of a role has the same rating, so the real base price (₹30L to ₹2 Cr) decides how much a bot values a player. From season 2, a player's rating relative to his role's starting value adds or takes away `ratingPct` % per point.
3. **Value of a lot, in whole lakh:**
   `base price × (1 + needPremium × players still needed in the role) × rating factor × appetite`.
   This is capped at `budgetFactor` times the average budget per remaining target slot, where the budget is the purse minus the ₹30L reserve per slot still needed to reach 18. It is never below the base price. When the role is already covered, the bot buys only at base price as a filler, and only while its squad is short of 18.
4. **Bidding.** The bot bids the next legal amount (the base price to open, then the README increments) while that amount is within its value and its `maxBid`.
5. **Right to match.** A bot uses a card if the winning price is within its own value and the bid would be legal.
6. **Retention (README AUTO_TOP).** A bot keeps the best players, up to the cap, within the purse and the mega capped/uncapped limits. "Best" is measured against each player's own role: his rating minus his role's starting value, then the price paid, then the lower id. Raw ratings would always favour pace bowlers (55) over batters (53) just because their scales start differently. Nobody is kept in season 1.
7. **Settings** (chosen by Claude with the owner's leave; `DEFAULT_BOT_SETTINGS`):

   | Setting | Value |
   |---|---|
   | Targets | BAT 5, WK 2, AR 5, PACE 5, SPIN 3 (20 players) |
   | Role caps | BAT 7, WK 3, AR 7, PACE 7, SPIN 5 |
   | Need premium | 100% of base price per player still needed |
   | Rating effect | 3% per point of form |
   | Budget cap | 300% of the average budget per remaining slot |
   | Appetite | 80–120%, seeded per league and franchise |

## Tests

There are 13 bot tests on the real players. They include 20 seeded mega auctions of the whole 2027 pool among 10 bots, with an accelerated round: every bid was legal, every squad ended legal, and no purse went below zero. Retention property tests cover both auction kinds, with league rating changes up to ±15.

## Known weakness, for P0-09

In a bots-only mega auction the bots finished with 20–21 players but left ₹30–98 Cr of their ₹120 Cr purses unspent. The top price was ₹14.25 Cr and the median ₹1.2 Cr. Real franchises spend almost all their purse. The budget cap and need premium are too cautious; tune them with the owner using the P0-09 report on purse use.
