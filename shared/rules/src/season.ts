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

/** Official 2025 mega retention prices in lakh, in the order capped players are retained. */
export const MEGA_CAPPED_PRICES: readonly number[] = Object.freeze([1800, 1400, 1100, 1800, 1400]);
export const MEGA_UNCAPPED_PRICE = 400;
export const MEGA_MAX_RETENTIONS = 6;
export const MEGA_MAX_CAPPED = 5;
export const MEGA_MAX_UNCAPPED = 2;

export interface RetentionPick {
  playerId: number;
  capped: boolean;
  /** The player's current contract price, in lakh. */
  lastPrice: number;
}

export interface RetentionRules {
  /** League setting mini_max_retentions (default 5). */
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

/**
 * Checks one franchise's retention picks. Returns every rule they break and what they cost in
 * lakh. Mini: up to `miniMaxRetentions` at their last price. Mega: up to 6 (at most 5 capped and
 * 2 uncapped); capped players are charged the slabs in the order they are picked, uncapped ₹4 Cr.
 */
export function checkRetentions(
  kind: SeasonKind,
  picks: readonly RetentionPick[],
  r: RetentionRules,
): { errors: RetentionError[]; cost: number } {
  assertLakh(r.purse, 'purse');
  for (const p of picks) assertLakh(p.lastPrice, 'last price');
  const errors: RetentionError[] = [];
  if (new Set(picks.map((p) => p.playerId)).size !== picks.length) errors.push('DUPLICATE_PLAYER');
  if (!r.hasPriorSquads && picks.length > 0) errors.push('NOTHING_TO_RETAIN');
  let cost = 0;
  if (kind === 'MINI') {
    if (picks.length > r.miniMaxRetentions) errors.push('TOO_MANY_RETENTIONS');
    cost = picks.reduce((s, p) => s + p.lastPrice, 0);
  } else {
    const capped = picks.filter((p) => p.capped);
    const uncapped = picks.filter((p) => !p.capped);
    if (picks.length > MEGA_MAX_RETENTIONS) errors.push('TOO_MANY_RETENTIONS');
    if (capped.length > MEGA_MAX_CAPPED) errors.push('TOO_MANY_CAPPED');
    if (uncapped.length > MEGA_MAX_UNCAPPED) errors.push('TOO_MANY_UNCAPPED');
    cost =
      MEGA_CAPPED_PRICES.slice(0, Math.min(capped.length, MEGA_MAX_CAPPED)).reduce(
        (s, x) => s + x,
        0,
      ) +
      uncapped.length * MEGA_UNCAPPED_PRICE;
  }
  if (cost > r.purse) errors.push('PURSE_EXCEEDED');
  return { errors, cost };
}

/**
 * What each retained player costs, in pick order (the sum is checkRetentions' cost). Mini: his
 * last price. Mega: the capped slabs in the order capped players are picked (beyond 5: the
 * picks are refused by checkRetentions anyway, priced 0 here); uncapped ₹4 Cr.
 */
export function retentionPrices(kind: SeasonKind, picks: readonly RetentionPick[]): number[] {
  let capped = 0;
  return picks.map((p) => {
    if (kind === 'MINI') return p.lastPrice;
    if (!p.capped) return MEGA_UNCAPPED_PRICE;
    return MEGA_CAPPED_PRICES[capped++] ?? 0;
  });
}

/** RTM cards exist in mini seasons only. Retentions and RTM cards share the retention cap. */
export function rtmCards(kind: SeasonKind, retained: number, r: RetentionRules): number {
  assertWhole(retained, 'players retained', 0);
  return kind === 'MINI' && r.rtmInMini ? Math.max(0, r.miniMaxRetentions - retained) : 0;
}
