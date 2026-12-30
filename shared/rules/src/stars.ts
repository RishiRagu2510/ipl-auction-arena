// A team's stars in a match played ball by ball (owner decision, 30 December 2026; docs/adr/0085): its 3
// dearest players, and at most 2 others in form. A star has one bonus a match, by his role.
import type { Role } from './bots';
import { IN_FORM, inForm } from './form';

export const PRICE_STARS = 3;
export const FORM_STARS = 2;

/** BAT: his first "out" does not count. BOWL: one danger ball. BOTH: whichever comes first. */
export type StarBonus = 'BAT' | 'BOWL' | 'BOTH';
export interface Star {
  playerId: number;
  kind: 'PRICE' | 'FORM';
  bonus: StarBonus;
}
const BONUS: Record<Role, StarBonus> = {
  BAT: 'BAT',
  WK: 'BAT',
  AR: 'BOTH',
  PACE: 'BOWL',
  SPIN: 'BOWL',
};

export interface StarPlayer {
  playerId: number;
  role: Role;
  /** Contract price, whole lakh. */
  lastPrice: number;
}

/**
 * Equal prices: the lower player id. Players in form who are not price stars come in order of how far they
 * are over the mark (runs against 35 a match, wickets against 2), then price, then player id.
 */
export function starsOf(
  squad: readonly StarPlayer[],
  /** His latest matches in this league, at most 3; quick matches count none. */
  latest: ReadonlyMap<number, readonly { runs: number; wickets: number }[]> = new Map(),
): Star[] {
  const byPrice = [...squad].sort((a, b) => b.lastPrice - a.lastPrice || a.playerId - b.playerId);
  const price = byPrice.slice(0, PRICE_STARS);
  // Per match and against the mark, in whole numbers: 6 matches fit 1, 2 or 3.
  const level = (p: StarPlayer) => {
    const m = latest.get(p.playerId) ?? [];
    const sum = (k: 'runs' | 'wickets') => m.reduce((t, x) => t + x[k], 0);
    return (6 / m.length) * Math.max(sum('runs') * IN_FORM.wickets, sum('wickets') * IN_FORM.runs);
  };
  const form = byPrice
    .slice(PRICE_STARS)
    .filter((p) => inForm(latest.get(p.playerId) ?? []))
    .sort((a, b) => level(b) - level(a)) // a stable sort: price and id stand
    .slice(0, FORM_STARS);
  const star = (kind: Star['kind']) => (p: StarPlayer) => ({
    playerId: p.playerId,
    kind,
    bonus: BONUS[p.role],
  });
  return [...price.map(star('PRICE')), ...form.map(star('FORM'))];
}
