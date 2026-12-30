// Filling short squads (decision D1 option A; P1-09). Real players from players.csv only; the
// reserve list is the owner's file (docs/data/reserve-players.md), so the reserve step is tested
// with that file once it exists.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RoleRatings } from '../src/bots';
import { type FillPlayer, fillSquads } from '../src/fill';
import { nextBid } from '../src/money';
import { REAL_PLAYERS } from './real-players';

const ROLES: RoleRatings = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
const pool: FillPlayer[] = REAL_PLAYERS.map((p) => ({
  playerId: p.playerId,
  role: p.role as FillPlayer['role'],
  isOverseas: p.isOverseas,
  basePrice: p.basePrice,
}));
const indian = pool.filter((p) => !p.isOverseas);
const overseas = pool.filter((p) => p.isOverseas);

describe('fillSquads', () => {
  it('fills a short squad to 18 from real unsold players, roles it lacks first', () => {
    const squad = indian.filter((p) => p.role === 'BAT').slice(0, 5); // 5 batters, no bowlers
    const unsold = pool.filter((p) => !squad.includes(p));
    const r = fillSquads({
      franchises: [{ franchiseId: 3, purse: 3000, squad }],
      unsold,
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.short).toEqual([]);
    expect(r.fills).toHaveLength(13);
    for (const f of r.fills) {
      const p = pool.find((x) => x.playerId === f.playerId) as FillPlayer;
      expect(f.from).toBe('UNSOLD');
      expect(f.price).toBeGreaterThan(p.basePrice);
    }
    // The first picks are the roles furthest below the bots' targets (BAT target 5 is met).
    const firstRoles = r.fills
      .slice(0, 3)
      .map((f) => pool.find((x) => x.playerId === f.playerId)?.role);
    expect(firstRoles).not.toContain('BAT');
    expect(r.fills.reduce((t, f) => t + f.price, 0)).toBeLessThanOrEqual(3000);
  });

  it('never breaks the overseas limit', () => {
    const squad = overseas.slice(0, 8);
    const r = fillSquads({
      franchises: [{ franchiseId: 1, purse: 5000, squad }],
      unsold: overseas.slice(8).concat(indian),
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.fills.every((f) => !overseas.some((o) => o.playerId === f.playerId))).toBe(true);
  });

  it('keeps ₹30L for every place still missing, and reports a squad it cannot complete without reserves', () => {
    const squad = indian.slice(0, 10);
    const pricey = pool.filter((p) => p.basePrice >= 100 && !squad.includes(p));
    // ₹2.4 Cr left for 8 places: only the ₹30L players can fit... and none are offered.
    const r = fillSquads({
      franchises: [{ franchiseId: 2, purse: 240, squad }],
      unsold: pricey,
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.fills).toEqual([]);
    expect(r.short).toEqual([{ franchiseId: 2, missing: 8 }]);
  });

  it('a squad that can take no one does not stop the others filling (no reserve list)', () => {
    const stuck = indian.slice(0, 10); // shortest, with nothing left to spend
    const other = indian.slice(10, 22);
    const r = fillSquads({
      franchises: [
        { franchiseId: 1, purse: 0, squad: stuck },
        { franchiseId: 2, purse: 2000, squad: other },
      ],
      unsold: pool.slice(150),
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.fills.filter((f) => f.franchiseId === 1)).toHaveLength(0);
    expect(r.fills.filter((f) => f.franchiseId === 2)).toHaveLength(6);
    expect(r.short).toEqual([{ franchiseId: 1, missing: 8 }]);
  });

  it('the shortest squad picks first; nobody gets a player twice; full squads are left alone', () => {
    const a = indian.slice(0, 17);
    const b = indian.slice(17, 27);
    const full = indian.slice(27, 47);
    const unsold = pool.slice(150);
    const r = fillSquads({
      franchises: [
        { franchiseId: 1, purse: 2000, squad: a },
        { franchiseId: 2, purse: 2000, squad: b },
        { franchiseId: 3, purse: 2000, squad: full },
      ],
      unsold,
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.fills[0]?.franchiseId).toBe(2);
    expect(r.fills.filter((f) => f.franchiseId === 2)).toHaveLength(8);
    expect(r.fills.filter((f) => f.franchiseId === 1)).toHaveLength(1);
    expect(r.fills.filter((f) => f.franchiseId === 3)).toHaveLength(0);
    expect(new Set(r.fills.map((f) => f.playerId)).size).toBe(r.fills.length);
  });

  it('property: every fill is legal (overseas, purse, no repeats) and deterministic', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 17 }), { minLength: 1, maxLength: 10 }),
        fc.integer({ min: 0, max: 2 ** 31 }),
        (sizes, seed) => {
          const shuffled = [...pool].sort(
            (x, y) =>
              ((x.playerId * 2654435761 + seed) % 1000) - ((y.playerId * 2654435761 + seed) % 1000),
          );
          let at = 0;
          const franchises = sizes.map((n, i) => {
            const squad = shuffled.slice(at, at + n);
            at += n;
            return { franchiseId: i + 1, purse: 30 * 18 + 500, squad };
          });
          const input = {
            franchises,
            unsold: shuffled.slice(at),
            reserves: [],
            roles: ROLES,
            seed,
          };
          const r = fillSquads(input);
          expect(fillSquads(input)).toEqual(r);
          expect(new Set(r.fills.map((f) => f.playerId)).size).toBe(r.fills.length);
          for (const f of franchises) {
            const got = r.fills.filter((x) => x.franchiseId === f.franchiseId);
            const all = [
              ...f.squad,
              ...got.map((g) => pool.find((p) => p.playerId === g.playerId) as FillPlayer),
            ];
            expect(all.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(
              Math.max(8, f.squad.filter((p) => p.isOverseas).length),
            );
            expect(got.reduce((t, g) => t + g.price, 0)).toBeLessThanOrEqual(f.purse);
          }
        },
      ),
      { numRuns: 100 },
    );
    // About 4 s alone; slower when every package's checks run at once (it timed out at 5 s).
  }, 30_000);

  const steps = (base: number, price: number) => {
    let p = base;
    while (p < price) p = nextBid(p);
    return p === price;
  };

  it('after a skip to the tournament (empty squads) nobody goes at base price, and the best cost most', () => {
    const r = fillSquads({
      franchises: Array.from({ length: 10 }, (_, i) => ({
        franchiseId: i + 1,
        purse: 12000,
        squad: [],
      })),
      unsold: pool,
      reserves: [],
      roles: ROLES,
      seed: 42,
    });
    expect(r.short).toEqual([]);
    expect(r.fills).toHaveLength(180);
    const base = (id: number) => pool.find((p) => p.playerId === id)?.basePrice as number;
    for (const f of r.fills) {
      expect(f.price).toBeGreaterThan(base(f.playerId));
      expect(steps(base(f.playerId), f.price)).toBe(true);
    }
    for (let t = 1; t <= 10; t++) {
      const spent = r.fills.filter((f) => f.franchiseId === t).reduce((s, f) => s + f.price, 0);
      expect(spent).toBeLessThanOrEqual(10_800); // a tenth stays for the trade window
    }
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const top = r.fills.filter((f) => base(f.playerId) === 200).map((f) => f.price);
    const low = r.fills.filter((f) => base(f.playerId) === 30).map((f) => f.price);
    expect(mean(top)).toBeGreaterThan(3 * mean(low));
  });

  it('a squad with little money still fills up: prices never cost it a player', () => {
    const squad = indian.slice(0, 10);
    const cheap = pool.filter((p) => p.basePrice === 30 && !squad.includes(p));
    const fill = (purse: number) =>
      fillSquads({
        franchises: [{ franchiseId: 2, purse, squad }],
        unsold: cheap,
        reserves: [],
        roles: ROLES,
        seed: 7,
      });
    expect(cheap.length).toBeGreaterThan(8);
    // Exactly eight base prices: no room for a step. With ₹40 L more, one step (₹5 L) each.
    expect(fill(240).fills.map((f) => f.price)).toEqual(Array(8).fill(30));
    expect(fill(280).fills).toHaveLength(8);
    expect(fill(280).fills.every((f) => f.price >= 35)).toBe(true);
    expect(fill(280).fills.map((f) => f.playerId)).toEqual(fill(240).fills.map((f) => f.playerId));
  });

  it.todo(
    'fills from the reserve list at ₹30L when unsold players run out (needs data/input/reserve_players.csv)',
  );
});
