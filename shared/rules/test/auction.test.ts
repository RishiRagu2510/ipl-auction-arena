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
    name: c[col('player_name')] as string,
  };
});

describe('auctionOrder', () => {
  it('keeps every player once, sets in ascending order, each set together', () => {
    const order = auctionOrder(pool, 42);
    expect(order).toHaveLength(pool.length);
    expect(new Set(order.map((p) => p.playerId)).size).toBe(pool.length);
    const sets = order.map((p) => p.auctionSet);
    expect(sets).toEqual([...sets].sort((a, b) => a - b));
    expect(new Set(sets).size).toBe(new Set(pool.map((p) => p.auctionSet)).size);
  });

  it('is the same for the same seed whatever the input order, and differs by seed', () => {
    const a = auctionOrder(pool, 2027).map((p) => p.playerId);
    expect(auctionOrder([...pool].reverse(), 2027).map((p) => p.playerId)).toEqual(a);
    expect(auctionOrder(pool, 2028).map((p) => p.playerId)).not.toEqual(a);
  });

  it('actually draws within a set (not file order) for the real pool', () => {
    const byFile = [...pool].sort((x, y) => x.auctionSet - y.auctionSet).map((p) => p.playerId);
    expect(auctionOrder(pool, 7).map((p) => p.playerId)).not.toEqual(byFile);
  });

  it('property: for any seed, the order is a permutation grouped by ascending set', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), (seed) => {
        const order = auctionOrder(pool, seed);
        const sets = order.map((p) => p.auctionSet);
        return (
          order.length === pool.length &&
          sets.every((s, i) => i === 0 || (sets[i - 1] as number) <= s)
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
