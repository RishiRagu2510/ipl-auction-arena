// Playing XI, Impact substitutes, captain and wicketkeeper (README "Playing XI", "Overseas cap";
// ROADMAP P4-03; docs/adr/0043). Owner decisions (19 December 2026): captain and keeper are labels
// that do not change the simulation, and any XI player may keep; an owner who misses the deadline
// gets their last valid lineup of the season, else the AI's.
import type { Role } from './bots';

export const XI_SIZE = 11;
export const MAX_SUBSTITUTES = 5;
export const MAX_OVERSEAS_IN_XI = 4;
/** The engine needs at least this many bowlers in an XI (any player can bowl). */
export const MIN_XI_BOWLERS = 5;

export interface LineupPlayer {
  playerId: number;
  role: Role;
  isOverseas: boolean;
  /** Current ratings in this league (0 to 99). */
  bat: number;
  bowl: number;
  /** Price paid, in lakh: the tie-break between equal ratings. */
  lastPrice: number;
}

export interface Lineup {
  /** The XI in batting order. */
  battingOrder: number[];
  /** Up to 5 named Impact substitutes. */
  substitutes: number[];
  captainId: number;
  keeperId: number;
}

export type LineupError =
  | 'LINEUP_SIZE'
  | 'TOO_MANY_SUBSTITUTES'
  | 'DUPLICATE_PLAYER'
  | 'NOT_IN_SQUAD'
  | 'TOO_MANY_OVERSEAS'
  | 'CAPTAIN_NOT_IN_XI'
  | 'KEEPER_NOT_IN_XI';

const bowls = (role: Role) => role === 'AR' || role === 'PACE' || role === 'SPIN';

/** What is wrong with a lineup for this squad; empty when it can be played. */
export function lineupErrors(squad: readonly LineupPlayer[], l: Lineup): LineupError[] {
  const errors: LineupError[] = [];
  const byId = new Map(squad.map((p) => [p.playerId, p]));
  if (l.battingOrder.length !== XI_SIZE) errors.push('LINEUP_SIZE');
  if (l.substitutes.length > MAX_SUBSTITUTES) errors.push('TOO_MANY_SUBSTITUTES');
  const all = [...l.battingOrder, ...l.substitutes];
  if (new Set(all).size !== all.length) errors.push('DUPLICATE_PLAYER');
  if (all.some((id) => !byId.has(id))) errors.push('NOT_IN_SQUAD');
  if (l.battingOrder.filter((id) => byId.get(id)?.isOverseas).length > MAX_OVERSEAS_IN_XI)
    errors.push('TOO_MANY_OVERSEAS');
  if (!l.battingOrder.includes(l.captainId)) errors.push('CAPTAIN_NOT_IN_XI');
  if (!l.battingOrder.includes(l.keeperId)) errors.push('KEEPER_NOT_IN_XI');
  return errors;
}

/** Higher first; equal ratings: the higher price paid, then the lower player id. */
const by =
  (value: (p: LineupPlayer) => number) =>
  (a: LineupPlayer, b: LineupPlayer): number =>
    value(b) - value(a) || b.lastPrice - a.lastPrice || a.playerId - b.playerId;

/**
 * Whether a squad can field a legal XI: 11 players with at most 4 overseas among them. A squad
 * left below 18 after the auction still plays its season when this holds (decision D1, 20 Dec 2026).
 */
export function canFieldXi(squad: readonly { isOverseas: boolean }[]): boolean {
  const overseas = squad.filter((p) => p.isOverseas).length;
  return squad.length - overseas + Math.min(overseas, MAX_OVERSEAS_IN_XI) >= XI_SIZE;
}

/**
 * The AI's lineup (bots, and owners with no lineup to fall back on): a keeper (the best-batting
 * WK, if any), the 5 best bowlers, then the best batters, with at most 4 overseas; batting order
 * by batting rating; captain the best all-round rating; substitutes: the best remaining bowler and
 * batter, then the best of the rest. Deterministic: no randomness, ties by price then id.
 */
export function aiLineup(squad: readonly LineupPlayer[]): Lineup {
  const xi: LineupPlayer[] = [];
  let overseas = 0;
  const free = (p: LineupPlayer) =>
    !xi.includes(p) && (!p.isOverseas || overseas < MAX_OVERSEAS_IN_XI);
  const take = (p: LineupPlayer | undefined) => {
    if (!p) return;
    xi.push(p);
    if (p.isOverseas) overseas++;
  };
  take([...squad].filter((p) => p.role === 'WK').sort(by((p) => p.bat))[0]);
  for (const p of [...squad].filter((x) => bowls(x.role)).sort(by((x) => x.bowl))) {
    if (xi.filter((x) => bowls(x.role)).length >= MIN_XI_BOWLERS) break;
    if (free(p)) take(p);
  }
  for (const p of [...squad].sort(by((x) => x.bat))) {
    if (xi.length >= XI_SIZE) break;
    if (free(p)) take(p);
  }
  if (xi.length < XI_SIZE) throw new RangeError('the squad cannot field a legal XI');
  const order = [...xi].sort(by((p) => p.bat));
  const keeper = xi.find((p) => p.role === 'WK') ?? order[0];
  const captain = [...xi].sort(by((p) => p.bat + p.bowl))[0];
  const rest = squad.filter((p) => !xi.includes(p));
  const subs: LineupPlayer[] = [];
  const add = (p: LineupPlayer | undefined) => {
    if (p && !subs.includes(p) && subs.length < MAX_SUBSTITUTES) subs.push(p);
  };
  add(rest.filter((p) => bowls(p.role)).sort(by((p) => p.bowl))[0]);
  add([...rest].sort(by((p) => p.bat))[0]);
  for (const p of [...rest].sort(by((x) => Math.max(x.bat, x.bowl)))) add(p);
  return {
    battingOrder: order.map((p) => p.playerId),
    substitutes: subs.map((p) => p.playerId),
    captainId: (captain as LineupPlayer).playerId,
    keeperId: (keeper as LineupPlayer).playerId,
  };
}

/**
 * The players who may bowl, for the engine's team sheet: every bowler by role in the XI and among
 * the substitutes. An XI with fewer than 5 such bowlers is made up to 5 from its other players,
 * best bowling rating first (anyone may bowl in cricket).
 */
export function lineupBowlers(squad: readonly LineupPlayer[], l: Lineup): number[] {
  const byId = new Map(squad.map((p) => [p.playerId, p]));
  const named = [...l.battingOrder, ...l.substitutes].flatMap((id) => byId.get(id) ?? []);
  const bowlers = named.filter((p) => bowls(p.role));
  const inXi = bowlers.filter((p) => l.battingOrder.includes(p.playerId)).length;
  const extra = l.battingOrder
    .flatMap((id) => byId.get(id) ?? [])
    .filter((p) => !bowls(p.role))
    .sort(by((p) => p.bowl))
    .slice(0, Math.max(0, MIN_XI_BOWLERS - inXi));
  return [...bowlers, ...extra].map((p) => p.playerId);
}
