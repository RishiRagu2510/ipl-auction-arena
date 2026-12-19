// P4-02 calibration bands (owner's direction; docs/adr/0042), on seeds the search never saw.
import { GAME_SITUATION } from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import { calibrate } from '../src/calibration';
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
