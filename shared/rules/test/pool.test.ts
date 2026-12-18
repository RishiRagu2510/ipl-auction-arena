// Who is in a season's auction pool (README "Who is in a mini-auction pool"; ROADMAP P2-05 "done
// when": nobody under contract is ever in the pool). Owner decisions 19 Dec 2026: new entrants
// come from the admin players import; any active, visible catalog player not under contract is in
// later pools; reserve players never are. Real players from players.csv.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type CatalogEntry, seasonPool } from '../src/index';
import { REAL_PLAYERS } from './real-players';

const entry = (i: number, over: Partial<CatalogEntry> = {}): CatalogEntry => {
  const p = REAL_PLAYERS[i % REAL_PLAYERS.length] as (typeof REAL_PLAYERS)[number];
  return {
    playerId: p.playerId,
    auctionSet: 1 + (i % 40),
    isActive: true,
    hidden: false,
    isReserve: false,
    inFirstPool: true,
    ...over,
  };
};
const CATALOG = REAL_PLAYERS.map((_, i) => entry(i));

describe('seasonPool', () => {
  it('season 1: the 2027 pool only, active and visible', () => {
    const catalog = [
      entry(0),
      entry(1, { inFirstPool: false }),
      entry(2, { isActive: false }),
      entry(3, { hidden: true }),
    ];
    expect(seasonPool(catalog, new Set(), 1).map((p) => p.playerId)).toEqual([
      REAL_PLAYERS[0]?.playerId,
    ]);
  });
  it('later seasons: every active, visible, non-reserve player not under contract', () => {
    const catalog = [
      entry(0), // released or unsold earlier
      entry(1, { inFirstPool: false }), // a new entrant from the admin import
      entry(2, { isActive: false }), // retired
      entry(3, { hidden: true }), // hidden by an admin
      entry(4, { isReserve: true, inFirstPool: false }), // reserve list: fills only
      entry(5), // under contract
    ];
    const contracted = new Set([REAL_PLAYERS[5]?.playerId as number]);
    expect(seasonPool(catalog, contracted, 2).map((p) => p.playerId)).toEqual([
      REAL_PLAYERS[0]?.playerId,
      REAL_PLAYERS[1]?.playerId,
    ]);
  });
  it('property: nobody under contract is ever in the pool, and nobody eligible is left out', () => {
    fc.assert(
      fc.property(
        fc.subarray(CATALOG.map((c) => c.playerId)),
        fc.array(fc.record({ active: fc.boolean(), hidden: fc.boolean(), reserve: fc.boolean() }), {
          minLength: CATALOG.length,
          maxLength: CATALOG.length,
        }),
        fc.integer({ min: 1, max: 12 }),
        (under, flags, seasonNo) => {
          const catalog = CATALOG.map((c, i) => {
            const f = flags[i] as (typeof flags)[number];
            return {
              ...c,
              isActive: f.active,
              hidden: f.hidden,
              isReserve: f.reserve,
              inFirstPool: !f.reserve,
            };
          });
          const contracted = new Set(under);
          const pool = seasonPool(catalog, contracted, seasonNo);
          for (const p of pool) {
            expect(contracted.has(p.playerId)).toBe(false);
            expect(p.isActive && !p.hidden && !p.isReserve).toBe(true);
          }
          if (seasonNo > 1)
            expect(pool).toHaveLength(
              catalog.filter(
                (c) => c.isActive && !c.hidden && !c.isReserve && !contracted.has(c.playerId),
              ).length,
            );
          expect(new Set(pool.map((p) => p.playerId)).size).toBe(pool.length);
        },
      ),
    );
  });
});
