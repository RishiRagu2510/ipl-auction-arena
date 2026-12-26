// Seasons, retentions and RTM cards (README section 2, "Seasons, retentions and the 3-season
// cycle"). Follows the README's reference implementation; money is whole lakh.
import { assertLakh } from './money';

export type SeasonKind = 'MEGA' | 'MINI';

const assertWhole = (value: number, what: string, min: number): void => {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${what} must be a whole number of at least ${min}, got ${value}`);
  }
};

/** Season 1 is a mega auction, then one more every `megaEvery` seasons (default 3, at least 2). */
export function seasonKind(seasonNo: number, megaEvery = 3): SeasonKind {
  assertWhole(seasonNo, 'season number', 1);
  assertWhole(megaEvery, 'mega_every', 2);
  return (seasonNo - 1) % megaEvery === 0 ? 'MEGA' : 'MINI';
}

/** Fixed retention prices in lakh (the official 2025 slabs), in the order capped players are kept. */
export const RETAIN_CAPPED_PRICES: readonly number[] = Object.freeze([
  1800, 1400, 1100, 1800, 1400,
]);
export const RETAIN_UNCAPPED_PRICE = 400;
export const MAX_RETENTIONS = 6;
export const MAX_RETAINED_CAPPED = 5;
export const MAX_RETAINED_UNCAPPED = 2;

export interface RetentionPick {
  playerId: number;
  capped: boolean;
  /** The player's current contract price, in lakh. */
  lastPrice: number;
}

export interface RetentionRules {
  /** League setting mini_max_retentions (default 6; never more than MAX_RETENTIONS). */
  miniMaxRetentions: number;
  /** False in season 1, when nobody has a squad. */
  hasPriorSquads: boolean;
  /** League setting rtm_in_mini (default true). */
  rtmInMini: boolean;
  /** The season's purse in lakh, before retentions. */
  purse: number;
}

export type RetentionError =
  | 'DUPLICATE_PLAYER'
  | 'NOTHING_TO_RETAIN'
  | 'TOO_MANY_RETENTIONS'
  | 'TOO_MANY_CAPPED'
  | 'TOO_MANY_UNCAPPED'
  | 'PURSE_EXCEEDED';

/** The most players a franchise may keep: none in a mega season, the league's limit in a mini one. */
export const retentionLimit = (
  kind: SeasonKind,
  r: Pick<RetentionRules, 'miniMaxRetentions'>,
): number => (kind === 'MEGA' ? 0 : Math.min(r.miniMaxRetentions, MAX_RETENTIONS));

/**
 * Checks one franchise's retention picks. Returns every rule they break and what they cost in
 * lakh (owner decision, 26 December 2026; docs/adr/0069). Mega: nobody is kept. Mini: up to the
 * league's limit, at most 5 capped and 2 uncapped; capped players are charged the fixed prices in
 * the order they are picked, uncapped ₹4 Cr.
 */
export function checkRetentions(
  kind: SeasonKind,
  picks: readonly RetentionPick[],
  r: RetentionRules,
): { errors: RetentionError[]; cost: number } {
  assertLakh(r.purse, 'purse');
  for (const p of picks) assertLakh(p.lastPrice, 'last price');
  if (!r.hasPriorSquads && picks.length > 0) return { errors: ['NOTHING_TO_RETAIN'], cost: 0 };
  const errors: RetentionError[] = [];
  if (new Set(picks.map((p) => p.playerId)).size !== picks.length) errors.push('DUPLICATE_PLAYER');
  if (picks.length > retentionLimit(kind, r)) errors.push('TOO_MANY_RETENTIONS');
  if (kind === 'MINI') {
    const capped = picks.filter((p) => p.capped).length;
    if (capped > MAX_RETAINED_CAPPED) errors.push('TOO_MANY_CAPPED');
    if (picks.length - capped > MAX_RETAINED_UNCAPPED) errors.push('TOO_MANY_UNCAPPED');
  }
  const cost = retentionPrices(kind, picks).reduce((a, b) => a + b, 0);
  if (cost > r.purse) errors.push('PURSE_EXCEEDED');
  return { errors, cost };
}

/**
 * What each retained player costs, in pick order: the fixed prices for capped players in the order
 * they are picked (beyond 5 the picks are refused, priced 0 here); uncapped ₹4 Cr. Nobody is kept
 * in a mega season, so nothing is charged.
 */
export function retentionPrices(kind: SeasonKind, picks: readonly RetentionPick[]): number[] {
  let capped = 0;
  return picks.map((p) => {
    if (kind === 'MEGA') return 0;
    if (!p.capped) return RETAIN_UNCAPPED_PRICE;
    return RETAIN_CAPPED_PRICES[capped++] ?? 0;
  });
}

/** RTM cards exist in mini seasons only. Retentions and RTM cards share the retention cap. */
export function rtmCards(kind: SeasonKind, retained: number, r: RetentionRules): number {
  assertWhole(retained, 'players retained', 0);
  return kind === 'MINI' && r.rtmInMini ? Math.max(0, retentionLimit(kind, r) - retained) : 0;
}
