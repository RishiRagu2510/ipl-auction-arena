# ADR 0038: League history screens

- Status: accepted
- Date: 19 December 2026
- Task: P3-02

## What it shows

A new **Season history** page (`/league/:id/history`), linked from the league page. Members only: everyone else gets `NOT_A_MEMBER`. For each season:

- **Squads.** Every franchise's squad with each player's price and how he came: Auction, Accelerated round, Right to match, Kept or Squad fill. Also what the franchise spent that season and what was left.
- **Retentions** (seasons 2 onward):
  - who each franchise kept, at which retention price;
  - whether the owner chose, the default for a missed window applied, or a bot chose;
  - in mini seasons, the RTM cards given and used.
- **The auction: who bought whom.** Every lot in order, with the buyer and price, marked when bought by right to match or in the accelerated round. Filters: one team; sold, RTM, unsold or every lot.

APIs: `GET /api/leagues/:id/history` (the seasons) and `GET /api/leagues/:id/history/:seasonNo`.

## Choices the docs did not cover

1. **Where the data comes from.** Only the league's own records: contracts, retention picks and the auction's lots. No real IPL statistics (CLAUDE.md rule 7).
   - A season's squad is every contract that ran in it (`from_season <= n <= to_season`, or still open).
   - A player is on one team at a time, so past seasons never change.
   - "Spent" is the contracts that began that season.
   - The server builds the page from the league, auction and catalog modules through their public entry points.
2. **Hidden until revealed.** Retention picks stay hidden while the window is open, even from the owner who made them (README: hidden until the window closes).
3. **The current season.** Its auction's lots show live as the ledger writes them. Its squads show contracts, which are written when the auction finishes, so the room's squad panel stays the live view during an auction.
4. **Tests.** A server test covers season 1 squads, hidden then revealed picks with prices and cards, lots with a sale, an RTM sale and an unsold player, that season 1 is unchanged, and members only. The two-season browser test now ends on the history page: the retentions and the RTM purchase in season 2, and season 1.
