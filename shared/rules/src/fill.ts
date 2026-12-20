// Completing squads below the minimum after the auction (decision D1, option A; ROADMAP P1-09;
// docs/adr/0022). Real unsold players first, at their base price; then the owner's reserve list of
// real uncapped Indian players at the reserve price. Pure and deterministic.
import { DEFAULT_BOT_SETTINGS, type Role, type RoleRatings, roleRating } from './bots';
import { AUCTION_DEFAULTS } from './money';

export interface FillPlayer {
  playerId: number;
  role: Role;
  isOverseas: boolean;
  basePrice: number;
}

export interface FillFranchise {
  franchiseId: number;
  purse: number;
  squad: readonly FillPlayer[];
}

export interface FillInput {
  franchises: readonly FillFranchise[];
  /** Real players still unsold after the auction (and its accelerated round). */
  unsold: readonly FillPlayer[];
  /** The owner's reserve list (all Indian, uncapped); each costs `reservePrice`. */
  reserves: readonly FillPlayer[];
  roles: RoleRatings;
  /** League ratings by player id where they differ from the role's starting values (from season 2). */
  ratings?: ReadonlyMap<number, { bat: number; bowl: number }>;
  minSquad?: number;
  maxSquad?: number;
  maxOverseas?: number;
  reservePrice?: number;
}

export interface Fill {
  franchiseId: number;
  playerId: number;
  price: number;
  from: 'UNSOLD' | 'RESERVE';
}

export interface FillResult {
  fills: Fill[];
  /** Franchises still short: no one left that they may take (no reserve list, or it ran out). */
  short: { franchiseId: number; missing: number }[];
}

/**
 * Turns go to the shortest squad first (then the lower franchise id), one player per turn, until
 * every squad has the minimum. On its turn a franchise takes, from the unsold players it may have
 * (overseas limit, and a price that leaves the reserve price for each place still missing), the
 * one in the role it lacks most against the bots' role targets (owner decision), then the higher
 * rating, then the higher base price, then the lower player id; if none, the same choice from the
 * reserve list.
 */
export function fillSquads(input: FillInput): FillResult {
  const minSquad = input.minSquad ?? AUCTION_DEFAULTS.minSquad;
  const maxSquad = input.maxSquad ?? AUCTION_DEFAULTS.maxSquad;
  const maxOverseas = input.maxOverseas ?? AUCTION_DEFAULTS.maxOverseas;
  const reservePrice = input.reservePrice ?? AUCTION_DEFAULTS.minBasePrice;
  const targets = DEFAULT_BOT_SETTINGS.targets;
  const rating = (p: FillPlayer) =>
    roleRating({ role: p.role, ...(input.ratings?.get(p.playerId) ?? input.roles[p.role]) });

  const teams = input.franchises.map((f) => ({
    id: f.franchiseId,
    purse: f.purse,
    squad: [...f.squad],
  }));
  const taken = new Set<number>(teams.flatMap((t) => t.squad.map((p) => p.playerId)));
  const fills: Fill[] = [];

  const choose = (
    team: (typeof teams)[number],
    pool: readonly FillPlayer[],
    priceOf: (p: FillPlayer) => number,
  ) => {
    const overseas = team.squad.filter((p) => p.isOverseas).length;
    const stillMissingAfter = Math.max(0, minSquad - (team.squad.length + 1));
    const need = (r: Role) => targets[r] - team.squad.filter((p) => p.role === r).length;
    const ok = pool.filter(
      (p) =>
        !taken.has(p.playerId) &&
        (!p.isOverseas || overseas < maxOverseas) &&
        priceOf(p) <= team.purse - reservePrice * stillMissingAfter,
    );
    ok.sort(
      (a, b) =>
        need(b.role) - need(a.role) ||
        rating(b) - rating(a) ||
        b.basePrice - a.basePrice ||
        a.playerId - b.playerId,
    );
    return ok[0];
  };

  // A squad that can take no one (nothing it may afford, no reserve list) sits out; the others go on.
  const stuck = new Set<number>();
  for (;;) {
    const short = teams.filter(
      (t) => t.squad.length < minSquad && t.squad.length < maxSquad && !stuck.has(t.id),
    );
    if (short.length === 0) break;
    short.sort((a, b) => a.squad.length - b.squad.length || a.id - b.id);
    const team = short[0] as (typeof teams)[number];
    let pick = choose(team, input.unsold, (p) => p.basePrice);
    let from: Fill['from'] = 'UNSOLD';
    if (!pick) {
      pick = choose(team, input.reserves, () => reservePrice);
      from = 'RESERVE';
    }
    if (!pick) {
      stuck.add(team.id); // reported below
      continue;
    }
    const price = from === 'UNSOLD' ? pick.basePrice : reservePrice;
    taken.add(pick.playerId);
    team.squad.push(pick);
    team.purse -= price;
    fills.push({ franchiseId: team.id, playerId: pick.playerId, price, from });
  }
  return {
    fills,
    short: teams
      .filter((t) => t.squad.length < minSquad)
      .map((t) => ({ franchiseId: t.id, missing: minSquad - t.squad.length })),
  };
}
