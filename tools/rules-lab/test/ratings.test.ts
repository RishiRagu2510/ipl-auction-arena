// The rules lab's ratings mode (P5-04; docs/adr/0052): real pool, real base rates, the approved
// update between seasons.
import { RATING_RULES } from '@arena/rules';
import { calibrationTable } from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import { loadData } from '../src/data';
import { runLeague } from '../src/league';

const data = loadData();
const opt = { table: calibrationTable(data.rates), rules: RATING_RULES };

describe('bot leagues with the rating update', () => {
  const run = runLeague(data, 42, 3, undefined, opt);
  it('updates every player who played, within the limits, the same on every run', () => {
    for (const s of run) {
      // Ten XIs of 11 (the lab picks one XI per season).
      expect(s.ratings?.length).toBe(110);
      for (const r of s.ratings ?? []) {
        for (const k of ['bat', 'bowl'] as const) {
          expect(Math.abs(r.after[k])).toBeLessThanOrEqual(15);
          expect(Math.abs(r.after[k] - r.before[k])).toBeLessThanOrEqual(5 + 3); // step plus pull
        }
        if (r.ballsFaced < 30) expect(r.after.bat).toBe(r.before.bat);
        if (r.ballsBowled < 24) expect(r.after.bowl).toBe(r.before.bowl);
      }
    }
    expect(runLeague(data, 42, 3, undefined, opt)).toEqual(run);
  });
  it('season 1 is played at the starting values; a season is played with the last update', () => {
    expect(run[0]?.ratings?.every((r) => r.before.bat === 0 && r.before.bowl === 0)).toBe(true);
    const after1 = new Map((run[0]?.ratings ?? []).map((r) => [r.playerId, r.after]));
    for (const r of run[1]?.ratings ?? []) {
      const was = after1.get(r.playerId);
      if (was) expect(r.before).toEqual(was);
    }
  });
  it('without the option nothing changes from the plain rules lab', () => {
    const plain = runLeague(data, 42, 2);
    expect(plain[0]?.ratings).toBeUndefined();
    expect(plain[0]?.champion).toBe(run[0]?.champion);
  });
});
