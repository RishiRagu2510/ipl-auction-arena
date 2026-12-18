// The retention screen's arithmetic (P2-03): the rules package's own checks, so the screen and
// the server always agree. The server still decides.
import type { RetentionView } from '@arena/contracts';
import { checkRetentions, type RetentionError, retentionPrices, rtmCards } from '@arena/rules';

export interface Summary {
  /** Each pick's retention price, in pick order. */
  prices: number[];
  cost: number;
  purseLeft: number;
  rtmCards: number;
  errors: RetentionError[];
  canSubmit: boolean;
}

export function summarize(v: RetentionView, picks: number[]): Summary {
  const byId = new Map(v.squad.map((p) => [p.playerId, p]));
  const chosen = picks.flatMap((id) => {
    const p = byId.get(id);
    return p ? [{ playerId: id, capped: p.isCapped, lastPrice: p.lastPrice }] : [];
  });
  const rules = {
    miniMaxRetentions: v.kind === 'MINI' ? v.maxRetentions : 5,
    hasPriorSquads: v.seasonNo > 1,
    rtmInMini: v.rtmInMini,
    purse: v.purse,
  };
  const check = checkRetentions(v.kind, chosen, rules);
  return {
    prices: retentionPrices(v.kind, chosen),
    cost: check.cost,
    purseLeft: v.purse - check.cost,
    rtmCards: rtmCards(v.kind, chosen.length, rules),
    errors: check.errors,
    canSubmit: check.errors.length === 0 && v.status === 'OPEN',
  };
}

/** Adds a player at the end of the picks, or takes him out. */
export const toggle = (picks: number[], id: number) =>
  picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id];

/** Moves a pick one place earlier (in a mega season the order sets the slab price). */
export function moveUp(picks: number[], id: number): number[] {
  const i = picks.indexOf(id);
  if (i <= 0) return picks;
  const next = [...picks];
  [next[i - 1], next[i]] = [next[i] as number, next[i - 1] as number];
  return next;
}
