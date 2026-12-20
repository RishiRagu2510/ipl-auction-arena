// Lot order for an auction (ROADMAP P1-07; docs/adr/0020). Sets go in the file's auction_set
// order; within a set the players are drawn in a random order from the season's seed (owner
// decision), so the order can be reproduced and checked later.
import { seededRandom } from './random';

export interface PoolPlayer {
  playerId: number;
  auctionSet: number;
  /** The set's code from the data file (BA1, UAL2, …); a code starting with U is an uncapped set. */
  setCode?: string;
}

/**
 * Where a set comes in the auction (owner decision, 20 December 2026): every capped set first, in
 * set-number order, then every uncapped set, in set-number order. Without a code: by number.
 */
function setRank(p: PoolPlayer): number {
  return (p.setCode?.startsWith('U') ? 1_000_000 : 0) + p.auctionSet;
}

export function auctionOrder<T extends PoolPlayer>(players: readonly T[], seed: number): T[] {
  const rng = seededRandom(seed);
  const ids = new Set<number>();
  for (const p of players) {
    if (ids.has(p.playerId)) throw new RangeError(`player ${p.playerId} is in the pool twice`);
    ids.add(p.playerId);
    if (!Number.isInteger(p.auctionSet) || p.auctionSet < 1)
      throw new RangeError(`player ${p.playerId} has no auction set`);
  }
  // A fixed starting order (by id) so the draw depends only on the seed, not on input order.
  const bySet = new Map<number, T[]>();
  for (const p of [...players].sort((a, b) => a.playerId - b.playerId)) {
    const rank = setRank(p);
    const set = bySet.get(rank) ?? [];
    set.push(p);
    bySet.set(rank, set);
  }
  return [...bySet.keys()].sort((a, b) => a - b).flatMap((s) => rng.shuffle(bySet.get(s) as T[]));
}

/** A catalog player as the pool sees him. inFirstPool: the owner's 2027 list (in_2027_pool). */
export interface CatalogEntry extends PoolPlayer {
  isActive: boolean;
  hidden: boolean;
  isReserve: boolean;
  inFirstPool: boolean;
}

/**
 * The players a season's auction offers (README "Who is in a mini-auction pool"; ROADMAP P2-05;
 * owner decisions 19 Dec 2026, docs/adr/0034). Season 1: the 2027 pool. Later seasons: every
 * active, visible catalog player who is not under contract in the league, so released players,
 * earlier unsold players and new entrants added by the admin import; never a reserve-list player
 * (reserves only complete short squads). Retired (inactive) and hidden players are never offered.
 */
export function seasonPool<T extends CatalogEntry>(
  catalog: readonly T[],
  underContract: ReadonlySet<number>,
  seasonNo: number,
): T[] {
  return catalog.filter(
    (p) =>
      p.isActive &&
      !p.hidden &&
      !p.isReserve &&
      !underContract.has(p.playerId) &&
      (seasonNo > 1 || p.inFirstPool),
  );
}
