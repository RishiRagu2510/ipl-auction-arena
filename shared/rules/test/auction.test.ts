// Lot order (P1-07): the real 2027 pool from players.csv, drawn within each set from a seed.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { auctionOrder } from '../src/auction';

const rows = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n');
const head = (rows[0] as string).split(',');
const col = (name: string) => head.indexOf(name);
const pool = rows.slice(1).map((line) => {
  const c = line.split(',');
  return {
    playerId: Number(c[col('player_id')]),
    auctionSet: Number(c[col('auction_set')]),
    setCode: c[col('set_code')] as string,
    name: c[col('player_name')] as string,
  };
});

describe('auctionOrder', () => {
  /** The owner's set order (20 December 2026): capped sets by number, then uncapped by number. */
  const setRank = (p: { auctionSet: number; setCode?: string }) =>
    (p.setCode?.startsWith('U') ? 1000 : 0) + p.auctionSet;

  it('keeps every player once, each set together: capped sets by number, then uncapped', () => {
    const order = auctionOrder(pool, 42);
    expect(order).toHaveLength(pool.length);
    expect(new Set(order.map((p) => p.playerId)).size).toBe(pool.length);
    const ranks = order.map(setRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(new Set(pool.map((p) => p.auctionSet)).size);
  });

  it('the real 2027 list: all 13 capped sets come before the first uncapped set', () => {
    const sets: number[] = [];
    for (const p of auctionOrder(pool, 9))
      if (sets.at(-1) !== p.auctionSet) sets.push(p.auctionSet);
    expect(sets.slice(0, 13)).toEqual([1, 2, 3, 4, 5, 11, 12, 18, 19, 25, 26, 30, 40]);
    expect(sets.slice(13, 16)).toEqual([6, 7, 8]);
    expect(sets.at(-1)).toBe(39);
  });

  it('a pool without set codes (older callers): by set number only', () => {
    const bare = pool.map(({ playerId, auctionSet }) => ({ playerId, auctionSet }));
    const sets = auctionOrder(bare, 42).map((p) => p.auctionSet);
    expect(sets).toEqual([...sets].sort((a, b) => a - b));
  });

  it('is the same for the same seed whatever the input order, and differs by seed', () => {
    const a = auctionOrder(pool, 2027).map((p) => p.playerId);
    expect(auctionOrder([...pool].reverse(), 2027).map((p) => p.playerId)).toEqual(a);
    expect(auctionOrder(pool, 2028).map((p) => p.playerId)).not.toEqual(a);
  });

  it('actually draws within a set (not file order) for the real pool', () => {
    const byFile = [...pool].sort((x, y) => setRank(x) - setRank(y)).map((p) => p.playerId);
    expect(auctionOrder(pool, 7).map((p) => p.playerId)).not.toEqual(byFile);
  });

  it('property: for any seed, the order is a permutation grouped by set, capped sets first', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), (seed) => {
        const order = auctionOrder(pool, seed);
        const ranks = order.map(setRank);
        return (
          order.length === pool.length &&
          ranks.every((r, i) => i === 0 || (ranks[i - 1] as number) <= r)
        );
      }),
      { numRuns: 200 },
    );
  });

  it('refuses a player listed twice', () => {
    const first = pool[0] as (typeof pool)[number];
    expect(() => auctionOrder([first, { ...first }], 1)).toThrow(/twice/);
  });
});
