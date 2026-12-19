// The calibration table (P5-04; docs/adr/0052), from the real base rates.
import { describe, expect, it } from 'vitest';
import { APPROVED_MODEL, calibrationTable, NEUTRAL_MODEL } from '../src/index';
import { RATES } from './real-data';

describe('the calibration table', () => {
  const t = calibrationTable(RATES);
  it('has every rating 0 to 99 and is the same on every run', () => {
    expect(t.map((r) => r.rating)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    expect(calibrationTable(RATES, APPROVED_MODEL)).toEqual(t);
  });
  it('a better batter scores faster and is out less; a better bowler concedes less and takes more', () => {
    for (let r = 1; r < 100; r++) {
      const a = t[r - 1];
      const b = t[r];
      if (!a || !b) throw new Error('row missing');
      expect(b.batRuns).toBeGreaterThanOrEqual(a.batRuns);
      expect(b.batOut).toBeLessThanOrEqual(a.batOut);
      expect(b.bowlRuns).toBeLessThanOrEqual(a.bowlRuns);
      expect(b.bowlWicket).toBeGreaterThanOrEqual(a.bowlWicket);
    }
    expect((t[99]?.batRuns ?? 0) / (t[0]?.batRuns ?? 1)).toBeGreaterThan(1.3);
  });
  it('at 50 against 50 batting and bowling are the same ball', () => {
    const mid = t[50];
    expect(mid?.batRuns).toBeCloseTo(mid?.bowlRuns ?? 0, 12);
    // A run out is not the bowler's: credited wickets are fewer than dismissals.
    expect(mid?.bowlWicket).toBeLessThan(mid?.batOut ?? 0);
    // A T20 fair ball: about 1.2 to 1.5 runs off the bat, a dismissal every 15 to 30 balls.
    expect(mid?.batRuns).toBeGreaterThan(1.1);
    expect(mid?.batRuns).toBeLessThan(1.6);
    expect(1 / (mid?.batOut ?? 1)).toBeGreaterThan(15);
    expect(1 / (mid?.batOut ?? 1)).toBeLessThan(30);
  });
  it('with the neutral model every rating plays the same', () => {
    const n = calibrationTable(RATES, NEUTRAL_MODEL);
    for (const r of n) expect(r.batRuns).toBe(n[50]?.batRuns);
  });
});

describe('the rules test fixture', () => {
  it('equals the table from the real base rates', async () => {
    const { readFileSync } = await import('node:fs');
    const fixture = JSON.parse(
      readFileSync(new URL('../../rules/test/fixtures/calibration.json', import.meta.url), 'utf8'),
    );
    expect(fixture).toEqual(JSON.parse(JSON.stringify(calibrationTable(RATES))));
  });
});
