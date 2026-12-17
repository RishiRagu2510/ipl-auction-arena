// Lot order for an auction (ROADMAP P1-07; docs/adr/0020). Sets go in the file's auction_set
// order; within a set the players are drawn in a random order from the season's seed (owner
// decision), so the order can be reproduced and checked later.
import { seededRandom } from './random';

export interface PoolPlayer {
  playerId: number;
  auctionSet: number;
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
    const set = bySet.get(p.auctionSet) ?? [];
    set.push(p);
    bySet.set(p.auctionSet, set);
  }
  return [...bySet.keys()].sort((a, b) => a - b).flatMap((s) => rng.shuffle(bySet.get(s) as T[]));
}
