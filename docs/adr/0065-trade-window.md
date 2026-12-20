# 0065: The trade window after each auction

Date: 20 December 2026. Status: accepted (owner).

## Decision (owner, 20 December 2026)

The README said "no trading in v1". The owner asked that "after the season auction ends, teams
can trade players, then the tournament", and chose the following:

- **When:** after every season's auction, mega and mini, before the matches. The season waits in
  a new status, `TRADES`.
- **What:** player for player, one or more on each side. No money.
- **Who:** human owners with human owners only. Bots never trade, so nobody can exploit one. With
  fewer than two human owners there is no window.
- **How:** an owner offers, and the other owner accepts or declines. The owner who offered may
  withdraw. No creator approval is needed.
- **Prices:** each player keeps his contract price, and purses follow. A purse is the season purse
  less its players' prices, so it changes by the difference.
- **Closing:** the creator presses "Start the season". If he does not, a once-a-minute sweep
  starts the season 48 hours after the window opened.

## Rules (`checkTrade` in `@arena/rules`, checked again at acceptance)

A trade is refused when:
- a side is empty, or both sides are the same team;
- a player is picked twice, or is not with that team (`TRADE_PLAYER_GONE`);
- a squad would end below 18 or above 25. A squad already short (decision D1) may swap but not
  shrink;
- a squad would have more than 8 overseas players;
- a purse would go below zero;
- a squad that could field an XI no longer could (11 with at most 4 overseas).

## How

- **Database:** migration `league/0011_trades.sql` adds:
  - the `TRADES` status and `seasons.trade_deadline`;
  - the contract source `TRADE` and `contracts.traded_from`;
  - the table `league.trades`, with offers that are PENDING, ACCEPTED, DECLINED, WITHDRAWN or
    VOID.
- **Contracts on acceptance:** a contract begun this season changes hands as it is (franchise,
  source `TRADE`, `traded_from`). One begun earlier ends with the previous season and a new
  `TRADE` contract starts, so history keeps who the player played for. The auction's own lot list
  is unchanged.
- **Other offers:** a completed trade voids the other open offers that include any of its players.
- **Opening:** the auction's finish opens the window inside its transaction (`openTradesIfAny`).
- **Routes:**
  - `GET /api/seasons/:id/trades`: the human owners' squads and purses, my offers, and every
    completed trade;
  - `POST /api/seasons/:id/trades`;
  - `POST /api/trades/:id/answer` (ACCEPT, DECLINE or WITHDRAW);
  - `POST /api/seasons/:id/trades/close` (the creator).
- **Room events:** `trades.opened`, `trade.offered`, `trade.updated` and `trade.done` (which
  carries the new purses). `season.phase` fires when the season starts.
- **Room:** a Trades card shows offers to answer, my offers, and an offer form whose effect (both
  purses and sizes, or the problem) appears before sending, using the same rules. It also lists
  the trades made and the creator's "Start the season" button.

## Tests

- `shared/rules/test/trade.test.ts` (8);
- `backend/server/test/trades.test.ts` (8): opening, swap and purses, refusals, answers, lapses,
  an earlier-season contract, close, and the 48-hour sweep;
- `frontend/web/test/trade-view.test.ts`;
- `frontend/web/e2e/trades.spec.ts`: two owners in a browser, with accessibility checks.
