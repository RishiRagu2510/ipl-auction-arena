// Trades in the trade window, after each season's auction and before its matches (owner
// decisions, 20 December 2026; docs/adr/0065). Player for player, between two human owners; each
// player keeps his contract price, so a franchise's purse (the season purse less its players'
// prices) moves by the difference. Every check here; the server runs it again at acceptance.
import { canFieldXi } from './lineup';
import { AUCTION_DEFAULTS } from './money';

export interface TradePlayer {
  playerId: number;
  isOverseas: boolean;
  /** Contract price, whole lakh. */
  price: number;
}

export interface TradeTeam {
  franchiseId: number;
  squad: readonly TradePlayer[];
}

export type TradeError =
  | 'TRADE_EMPTY'
  | 'TRADE_SAME_TEAM'
  | 'DUPLICATE_PLAYER'
  | 'NOT_IN_SQUAD'
  | 'TRADE_SQUAD_SIZE'
  | 'TOO_MANY_OVERSEAS'
  | 'PURSE_EXCEEDED'
  | 'CANNOT_FIELD_XI';

export interface TradeSideAfter {
  size: number;
  overseas: number;
  /** Purse left after the trade, whole lakh (negative means refused). */
  purse: number;
}

export interface TradeCheck {
  errors: TradeError[];
  from: TradeSideAfter;
  to: TradeSideAfter;
}

export interface TradeInput {
  /** The franchise that offers: it gives `give` and receives `get`. */
  from: TradeTeam;
  to: TradeTeam;
  give: readonly number[];
  get: readonly number[];
  seasonPurse: number;
  minSquad?: number;
  maxSquad?: number;
  maxOverseas?: number;
}

/**
 * Checks a trade and says how both squads end up. A squad must stay within 18 to 25 players; one
 * already below 18 (it plays the season short, decision D1) may swap but not shrink. At most 8
 * overseas, a purse of at least zero, and still able to field a legal XI.
 */
export function checkTrade(t: TradeInput): TradeCheck {
  const minSquad = t.minSquad ?? AUCTION_DEFAULTS.minSquad;
  const maxSquad = t.maxSquad ?? AUCTION_DEFAULTS.maxSquad;
  const maxOverseas = t.maxOverseas ?? AUCTION_DEFAULTS.maxOverseas;
  const errors = new Set<TradeError>();

  if (t.give.length === 0 || t.get.length === 0) errors.add('TRADE_EMPTY');
  if (t.from.franchiseId === t.to.franchiseId) errors.add('TRADE_SAME_TEAM');
  const ids = [...t.give, ...t.get];
  if (new Set(ids).size !== ids.length) errors.add('DUPLICATE_PLAYER');
  const fromById = new Map(t.from.squad.map((p) => [p.playerId, p]));
  const toById = new Map(t.to.squad.map((p) => [p.playerId, p]));
  if (
    errors.has('TRADE_SAME_TEAM') ||
    t.give.some((id) => !fromById.has(id)) ||
    t.get.some((id) => !toById.has(id))
  ) {
    if (!errors.has('TRADE_SAME_TEAM')) errors.add('NOT_IN_SQUAD');
  }

  const leaving = new Set(t.give);
  const arriving = new Set(t.get);
  const given = t.give.flatMap((id) => fromById.get(id) ?? []);
  const got = t.get.flatMap((id) => toById.get(id) ?? []);
  const fromAfter = [...t.from.squad.filter((p) => !leaving.has(p.playerId)), ...got];
  const toAfter = [...t.to.squad.filter((p) => !arriving.has(p.playerId)), ...given];

  const side = (after: TradePlayer[]): TradeSideAfter => ({
    size: after.length,
    overseas: after.filter((p) => p.isOverseas).length,
    purse: t.seasonPurse - after.reduce((sum, p) => sum + p.price, 0),
  });
  const from = side(fromAfter);
  const to = side(toAfter);

  if (errors.size === 0) {
    for (const [before, after, a] of [
      [t.from.squad, fromAfter, from],
      [t.to.squad, toAfter, to],
    ] as const) {
      if (a.size > maxSquad || a.size < Math.min(minSquad, before.length))
        errors.add('TRADE_SQUAD_SIZE');
      if (a.overseas > maxOverseas) errors.add('TOO_MANY_OVERSEAS');
      if (a.purse < 0) errors.add('PURSE_EXCEEDED');
      if (canFieldXi(before) && !canFieldXi(after)) errors.add('CANNOT_FIELD_XI');
    }
  }
  return { errors: [...errors], from, to };
}
