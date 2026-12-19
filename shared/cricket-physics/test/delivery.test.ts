// A delivery's flight and the ball path the clients animate (P6-01).
import { describe, expect, it } from 'vitest';
import { ballPath, CONTACT_Z, flightMs, pickProblem, resolveBall } from '../src/index';

const good = { lineCm: 0, lengthM: 6, paceKph: 140, movementCm: 0 };
describe('a delivery', () => {
  it('refuses a pick outside the pitch map', () => {
    expect(pickProblem(good)).toBeNull();
    expect(pickProblem({ ...good, lengthM: 13 })).toMatch(/length/);
    expect(pickProblem({ ...good, paceKph: 170 })).toMatch(/pace/);
    expect(pickProblem({ ...good, lineCm: 300 })).toMatch(/line/);
    expect(pickProblem({ ...good, paceKph: 140.5 })).toMatch(/whole/);
  });
  it('faster balls arrive sooner; a 140 km/h ball takes about half a second', () => {
    const t = flightMs(good);
    expect(Number.isInteger(t)).toBe(true);
    expect(t).toBeGreaterThan(400);
    expect(t).toBeLessThan(560);
    expect(flightMs({ ...good, paceKph: 120 })).toBeGreaterThan(t);
    // A spinner at 85 km/h: about three quarters of a second.
    expect(flightMs({ ...good, paceKph: 85 })).toBeGreaterThan(700);
  });
  it('the path starts at the release, touches the ground at the length, and ends at the batter', () => {
    const p = ballPath(good);
    expect(p).toHaveLength(60);
    const first = p[0] as [number, number, number];
    const last = p.at(-1) as [number, number, number];
    expect(first[2]).toBe(0);
    expect(first[1]).toBeCloseTo(2.2, 3);
    expect(last[2]).toBeCloseTo(CONTACT_Z, 2);
    // It bounces: the lowest point is on the ground, near the pitch point.
    const low = p.reduce((a, b) => (b[1] < a[1] ? b : a));
    expect(low[1]).toBeLessThan(0.1);
    expect(Math.abs(low[2] - (18.9 - good.lengthM))).toBeLessThan(0.6);
    for (const q of p) expect(q[1]).toBeGreaterThanOrEqual(0);
  });
  it('is the same on every run', () => {
    expect(ballPath(good)).toEqual(ballPath({ ...good }));
    const ball = { pick: good, judgement: 'PERFECT' as const, shot: 'DRIVE' as const, aimDeg: 30 };
    expect(resolveBall(ball, 7)).toEqual(resolveBall(ball, 7));
  });
  it('a ball left alone on the stumps can bowl him; a perfect shot scores more than a late one', () => {
    let bowled = 0;
    let perfect = 0;
    let late = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      if (resolveBall({ pick: good, judgement: 'MISSED', shot: 'DEFEND', aimDeg: 0 }, seed).out)
        bowled++;
      perfect += resolveBall(
        { pick: good, judgement: 'PERFECT', shot: 'DRIVE', aimDeg: 20 },
        seed,
      ).runs;
      late += resolveBall({ pick: good, judgement: 'LATE', shot: 'DRIVE', aimDeg: 20 }, seed).runs;
    }
    expect(bowled).toBeGreaterThan(500);
    expect(perfect).toBeGreaterThan(late * 2);
    // Wide of off stump and left alone: never bowled.
    expect(
      resolveBall(
        { pick: { ...good, lineCm: 60 }, judgement: 'MISSED', shot: 'DEFEND', aimDeg: 0 },
        3,
      ).out,
    ).toBe(false);
  });
});
