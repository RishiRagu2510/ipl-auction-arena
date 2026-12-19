// P4-02 calibration bands (owner's direction; docs/adr/0042), on seeds the search never saw.
import { GAME_SITUATION, type OverCall, simulateMatch, simulateUntil } from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import { calibrate, drawSides } from '../src/calibration';
import { loadData } from '../src/data';

describe('game situation against the real 2023-2026 IPL totals', () => {
  it('first innings all out 6-10%, second 12-18%, first-innings runs and wickets within 4%', () => {
    const r = calibrate(loadData(), GAME_SITUATION, 3000, 2_000_000);
    expect(r.first.allOutPct).toBeGreaterThanOrEqual(6);
    expect(r.first.allOutPct).toBeLessThanOrEqual(10);
    expect(r.second.allOutPct).toBeGreaterThanOrEqual(12);
    expect(r.second.allOutPct).toBeLessThanOrEqual(18);
    expect(Math.abs(r.first.runs / r.real.first.runs - 1)).toBeLessThan(0.04);
    expect(Math.abs(r.first.wickets / r.real.first.wickets - 1)).toBeLessThan(0.04);
    // Nearly every side uses its Impact Player (AI cover always has a useful swap).
    expect(r.impactUsedPct).toBeGreaterThan(90);
  }, 60_000);
});

describe('called batting intent (P4-05; docs/adr/0045)', () => {
  it('attack scores faster and loses more wickets, defend the opposite; no button wins by itself', () => {
    const data = loadData();
    const N = 600;
    const run = (mode: 'NONE' | 'ATTACK' | 'DEFEND') => {
      let runs = 0;
      let balls = 0;
      let wickets = 0;
      let wins = 0;
      for (let i = 0; i < N; i++) {
        const seed = 3_000_000 + i;
        const [home, away] = drawSides(data, seed);
        const s = simulateUntil({ seed, home, away, rates: data.rates }, { innings: 1, over: 0 });
        if (!('paused' in s)) throw new Error('no window');
        const me = s.paused.batting;
        const calls: OverCall[] =
          mode === 'NONE'
            ? []
            : Array.from({ length: 20 }, (_, over) => ({
                innings: 1,
                over,
                franchiseId: me,
                intent: mode,
              }));
        const m = simulateMatch({ seed, home, away, rates: data.rates, calls });
        runs += m.innings[0].runs;
        balls += m.innings[0].legalBalls;
        wickets += m.innings[0].wickets;
        if (m.result.kind !== 'NO_RESULT' && m.result.winner === me) wins++;
      }
      return { rpo: (6 * runs) / balls, wickets: wickets / N, win: (100 * wins) / N };
    };
    const [none, attack, defend] = [run('NONE'), run('ATTACK'), run('DEFEND')];
    expect(attack.rpo).toBeGreaterThan(none.rpo + 0.15);
    expect(attack.wickets).toBeGreaterThan(none.wickets + 1);
    expect(defend.rpo).toBeLessThan(none.rpo - 0.2);
    expect(defend.wickets).toBeLessThan(none.wickets - 1.5);
    // Pressing ATTACK every over is no free win (the skill is in when to press it).
    expect(Math.abs(attack.win - none.win)).toBeLessThan(6);
    expect(defend.win).toBeLessThan(none.win);
  }, 120_000);
});
