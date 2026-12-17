// Table draw and fixtures (README "Tournament", ROADMAP P0-04). Teams are the real franchises.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  drawTables,
  type Fixture,
  seededRandom,
  tableFixtures,
  tournamentFixtures,
} from '../src/index';
import { idOf, TEAM_IDS } from './real-teams';

const seedArb = fc.integer({ min: 0, max: 2 ** 32 - 1 });

describe('seededRandom', () => {
  it('gives the same sequence for the same seed and stays in range', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const xs = Array.from({ length: 50 }, () => a.nextInt(10));
    expect(Array.from({ length: 50 }, () => b.nextInt(10))).toEqual(xs);
    expect(xs.every((x) => Number.isInteger(x) && x >= 0 && x < 10)).toBe(true);
  });

  it('matches the mulberry32 reference sequence for seed 42 (the same vector is tested in sim-engine)', () => {
    const r = seededRandom(42);
    expect([
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
    ]).toEqual([2581720956, 1925393290, 3661312704, 2876485805, 750819978]);
  });

  it('shuffles into a permutation', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        expect([...seededRandom(seed).shuffle(TEAM_IDS)].sort((x, y) => x - y)).toEqual([
          ...TEAM_IDS,
        ]);
      }),
    );
  });
});

describe('drawTables', () => {
  it('puts the 10 real franchises into two tables of 5, the same way for the same seed', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const { A, B } = drawTables(TEAM_IDS, seed);
        expect(A).toHaveLength(5);
        expect(B).toHaveLength(5);
        expect([...A, ...B].sort((x, y) => x - y)).toEqual([...TEAM_IDS]);
        expect(drawTables(TEAM_IDS, seed)).toEqual({ A, B });
      }),
    );
  });

  it('keeps the previous champion and runner-up in different tables', () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.shuffledSubarray([...TEAM_IDS], { minLength: 2, maxLength: 2 }),
        (seed, [c, r]) => {
          const { A } = drawTables(TEAM_IDS, seed, {
            champion: c as number,
            runnerUp: r as number,
          });
          expect(A.includes(c as number)).not.toBe(A.includes(r as number));
        },
      ),
    );
  });

  it('refuses anything but 10 different franchises', () => {
    expect(() => drawTables(TEAM_IDS.slice(0, 9), 1)).toThrow(RangeError);
    expect(() => drawTables([...TEAM_IDS.slice(0, 9), idOf('CSK')], 1)).toThrow(RangeError);
  });
});

const pairKey = (f: Fixture) => [f.home, f.away].sort((x, y) => x - y).join('-');

function checkTable(fixtures: Fixture[], teams: readonly number[], meetings: 1 | 2) {
  const perTeam = 4 * meetings;
  for (const t of teams) {
    const mine = fixtures.filter((f) => f.home === t || f.away === t);
    expect(mine).toHaveLength(perTeam);
    expect(mine.filter((f) => f.home === t)).toHaveLength(perTeam / 2);
  }
  const pairs = new Map<string, Fixture[]>();
  for (const f of fixtures) pairs.set(pairKey(f), [...(pairs.get(pairKey(f)) ?? []), f]);
  expect(pairs.size).toBe(10);
  for (const legs of pairs.values()) {
    expect(legs).toHaveLength(meetings);
    if (meetings === 2) expect(legs[0]?.home).toBe(legs[1]?.away);
  }
}

describe('tableFixtures (5 teams: 5 rounds, one rest per round, 2 home and 2 away)', () => {
  it('plays every pair once, 4 matches and 2 home games per team, one match per team per round', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const { A } = drawTables(TEAM_IDS, seed);
        const fixtures = tableFixtures(A, 'A');
        expect(fixtures).toHaveLength(10);
        checkTable(fixtures, A, 1);
        for (let round = 1; round <= 5; round++) {
          const playing = fixtures
            .filter((f) => f.round === round)
            .flatMap((f) => [f.home, f.away]);
          expect(playing).toHaveLength(4); // 2 matches, 1 team rests
          expect(new Set(playing).size).toBe(4);
        }
      }),
    );
  });

  it('with group_meetings 2, plays each pair twice with home and away swapped', () => {
    const { B } = drawTables(TEAM_IDS, 7);
    const fixtures = tableFixtures(B, 'B', 2);
    expect(fixtures).toHaveLength(20);
    checkTable(fixtures, B, 2);
  });
});

describe('tournamentFixtures', () => {
  it('has 20 league matches, never across tables, at most one per team per matchday', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const tables = drawTables(TEAM_IDS, seed);
        const fixtures = tournamentFixtures(tables);
        expect(fixtures).toHaveLength(20);
        for (const f of fixtures) {
          const own = tables[f.table];
          expect(own.includes(f.home) && own.includes(f.away)).toBe(true);
        }
        const days = new Set(fixtures.map((f) => f.matchday));
        expect(days.size).toBe(5);
        for (const d of days) {
          const playing = fixtures.filter((f) => f.matchday === d).flatMap((f) => [f.home, f.away]);
          expect(new Set(playing).size).toBe(playing.length);
        }
      }),
    );
  });

  it('has 40 league matches with group_meetings 2', () => {
    expect(tournamentFixtures(drawTables(TEAM_IDS, 3), 2)).toHaveLength(40);
  });
});
