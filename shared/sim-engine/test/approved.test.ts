// The approved role starting values and model (owner, 17 Dec 2026; docs/adr/0010).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPROVED_MODEL, simulateMatch, type TeamSheet } from '../src/index';
import { RATES } from './real-data';

const APPROVED = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
);
type Role = 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
const roles: Record<Role, { bat: number; bowl: number }> = APPROVED.roles;

describe('approved values', () => {
  it('are the ones the owner approved, and the engine default matches the file', () => {
    expect(APPROVED.status).toBe('APPROVED');
    expect(roles).toEqual({
      BAT: { bat: 53, bowl: 13 },
      WK: { bat: 53, bowl: 13 },
      AR: { bat: 51, bowl: 40 },
      PACE: { bat: 34, bowl: 55 },
      SPIN: { bat: 34, bowl: 55 },
    });
    expect(APPROVED.model).toEqual({ ...APPROVED_MODEL });
    expect(APPROVED_MODEL).toEqual({ boundary: 27, wicket: 10, dot: 0 });
  });
});

describe('role-rated XIs with the approved model', () => {
  const shape: Role[] = [
    'BAT',
    'BAT',
    'BAT',
    'WK',
    'BAT',
    'AR',
    'AR',
    'PACE',
    'SPIN',
    'PACE',
    'SPIN',
  ];
  const xi = (franchiseId: number, base: number): TeamSheet => {
    const battingOrder = shape.map((r, i) => ({ playerId: base + i, ...roles[r] }));
    return { franchiseId, battingOrder, bowlers: battingOrder.slice(5).map((p) => p.playerId) };
  };
  const N = 1500;
  const ms = Array.from({ length: N }, (_, seed) =>
    simulateMatch({ seed, home: xi(1, 100), away: xi(2, 200), rates: RATES }),
  );

  it('keep first-innings scores within 5% of the real average', () => {
    const real = RATES.innings_totals.first_innings;
    const sim = ms.reduce((s, m) => s + m.innings[0].runs, 0) / N;
    expect(Math.abs(sim - real.runs / real.innings) / (real.runs / real.innings)).toBeLessThan(
      0.05,
    );
  });

  it('make the top order score faster and last longer than the tail', () => {
    const stats = (from: number, to: number) => {
      let balls = 0;
      let runs = 0;
      let outs = 0;
      for (const m of ms)
        for (const e of m.events) {
          const pos = e.batter % 100;
          if (e.kind !== 'LEGAL' || pos < from || pos > to) continue;
          balls++;
          runs += e.batRuns;
          if (e.wicket?.playerOut === e.batter) outs++;
        }
      return { perBall: runs / balls, ballsPerOut: balls / outs };
    };
    const top = stats(0, 4);
    const tail = stats(7, 10);
    expect(top.perBall).toBeGreaterThan(tail.perBall);
    expect(top.ballsPerOut).toBeGreaterThan(1.4 * tail.ballsPerOut);
  });

  it('let specialists bowl the overs: part-timers (BAT/WK, 13) are never needed', () => {
    for (const m of ms.slice(0, 200))
      for (const e of m.events) expect(e.bowler % 100).toBeGreaterThanOrEqual(5);
  });
});
