import { readFileSync } from 'node:fs';
import { simulateMatch } from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import {
  drawXIs,
  overBall,
  oversText,
  parsePlayers,
  parseTeams,
  realSummary,
  summarize,
  XI_SHAPE,
} from '../src/lib';

const read = (p: string) => readFileSync(new URL(`../../../data/${p}`, import.meta.url), 'utf8');
const POOL = parsePlayers(read('input/players.csv'));
const TEAMS = parseTeams(read('input/teams.csv'));
const RATES = JSON.parse(read('out/base-rates.json'));
const ROLES = JSON.parse(read('out/role-ratings-v1.json')).roles;

describe('data files', () => {
  it('reads the 295 real players and the 10 real teams', () => {
    expect(POOL).toHaveLength(295);
    expect(TEAMS.map((t) => t.code)).toEqual([
      'CSK',
      'DC',
      'GT',
      'KKR',
      'LSG',
      'MI',
      'PBKS',
      'RR',
      'RCB',
      'SRH',
    ]);
    expect(POOL.find((p) => p.playerId === 283)).toMatchObject({
      name: 'Mayank Agarwal',
      role: 'BAT',
      isOverseas: false,
    });
  });
});

describe('drawXIs', () => {
  it('draws two different legal XIs, the same way for the same seed', () => {
    for (const seed of [1, 2, 3, 42, 2027]) {
      const [h, a] = drawXIs(POOL, 1, 6, seed, ROLES);
      for (const xi of [h, a]) {
        expect(xi.players).toHaveLength(11);
        for (const [role, n] of XI_SHAPE)
          expect(xi.players.filter((p) => p.role === role)).toHaveLength(n);
        expect(xi.players.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(4);
        expect(xi.sheet.bowlers.length).toBeGreaterThanOrEqual(5);
        for (const [i, p] of xi.players.entries())
          expect(xi.sheet.battingOrder[i]).toMatchObject(ROLES[p.role]);
      }
      const ids = new Set(h.players.map((p) => p.playerId));
      expect(a.players.some((p) => ids.has(p.playerId))).toBe(false);
      expect(drawXIs(POOL, 1, 6, seed, ROLES)).toEqual([h, a]);
    }
  });

  it('gives XIs the simulator accepts', () => {
    const [h, a] = drawXIs(POOL, 1, 6, 7, ROLES);
    expect(() =>
      simulateMatch({ seed: 1, home: h.sheet, away: a.sheet, rates: RATES }),
    ).not.toThrow();
  });
});

describe('summaries', () => {
  it('sums up simulated matches the same way as the real figures', () => {
    const [h, a] = drawXIs(POOL, 1, 6, 7, ROLES);
    const ms = Array.from({ length: 200 }, (_, i) =>
      simulateMatch({ seed: i, home: h.sheet, away: a.sheet, rates: RATES }),
    );
    const sim = summarize(ms);
    const real = realSummary(RATES);
    expect(sim.matches).toBe(200);
    expect(
      Math.abs(sim.firstInningsRuns - real.firstInningsRuns) / real.firstInningsRuns,
    ).toBeLessThan(0.08);
    expect(real.firstInningsRuns).toBeCloseTo(189.7, 1);
  });

  it('writes overs as a scorer does', () => {
    expect(oversText(118)).toBe('19.4');
    expect(oversText(120)).toBe('20.0');
    expect(overBall(12, 3)).toBe('12.3');
  });
});
