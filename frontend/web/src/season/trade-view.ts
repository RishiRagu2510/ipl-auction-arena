// The Trades card's pure logic (owner decisions, 20 December 2026; docs/adr/0065), tested without
// a browser. The server checks every trade again; this only shows the effect before sending.
import type { TradeOffer, TradesView } from '@arena/contracts';
import { checkTrade, type TradeError } from '@arena/rules';

export const TRADE_PROBLEMS: Record<TradeError, string> = {
  TRADE_EMPTY: 'Pick at least one player on each side.',
  TRADE_SAME_TEAM: 'Pick another team to trade with.',
  DUPLICATE_PLAYER: 'A player can be picked once.',
  NOT_IN_SQUAD: 'A player picked is no longer with that team.',
  TRADE_SQUAD_SIZE: 'A squad would end up with fewer than 18 or more than 25 players.',
  TOO_MANY_OVERSEAS: 'A squad would have more than 8 overseas players.',
  PURSE_EXCEEDED: 'A purse would go below zero.',
  CANNOT_FIELD_XI: 'A squad could not field 11 with at most 4 overseas.',
};

type Squad = TradesView['squads'][number];

export interface TradePreview {
  problems: string[];
  myPurse: number;
  theirPurse: number;
  mySize: number;
  theirSize: number;
}

/** What my offer would do: both purses and squad sizes after it, and any rule it breaks. */
export function previewTrade(
  view: Pick<TradesView, 'seasonPurse' | 'squads'>,
  mine: number,
  partner: number,
  give: readonly number[],
  take: readonly number[],
): TradePreview {
  const squad = (f: number): Squad =>
    view.squads.find((s) => s.franchiseId === f) ?? { franchiseId: f, purse: 0, players: [] };
  const r = checkTrade({
    from: { franchiseId: mine, squad: squad(mine).players },
    to: { franchiseId: partner, squad: squad(partner).players },
    give,
    get: take,
    seasonPurse: view.seasonPurse,
  });
  return {
    problems: r.errors.map((e) => TRADE_PROBLEMS[e]),
    myPurse: r.from.purse,
    theirPurse: r.to.purse,
    mySize: r.from.size,
    theirSize: r.to.size,
  };
}

/** My offers split for the card: to answer, waiting on others, and finished. */
export function sortOffers(trades: readonly TradeOffer[], mine: number | null) {
  return {
    forMe: trades.filter((t) => t.status === 'PENDING' && t.to === mine),
    fromMe: trades.filter((t) => t.status === 'PENDING' && t.from === mine),
    done: trades.filter((t) => t.status === 'ACCEPTED'),
  };
}

/** "Rohit Sharma, Jasprit Bumrah" */
export const names = (players: readonly { name: string }[]) =>
  players.map((p) => p.name).join(', ');
