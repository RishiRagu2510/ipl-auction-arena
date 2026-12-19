// The spike page's pure helpers (P6-01): the frame-rate report, the timing meter, the aim radar
// and the pitch map.
import { describe, expect, it } from 'vitest';
import { FrameStats } from '../src/fps';
import { aimFromPointer, meterPosition, meterZones, pickFromMap } from '../src/hud-math';

describe('the frame-rate report', () => {
  it('60 fps with a few slow frames: average, worst 1% and frames over 20 ms', () => {
    const s = new FrameStats();
    for (let i = 0; i < 990; i++) s.add(16.7);
    for (let i = 0; i < 10; i++) s.add(40);
    const r = s.report();
    expect(r.frames).toBe(1000);
    expect(r.avgFps).toBeCloseTo(1000 / ((990 * 16.7 + 400) / 1000), 1);
    expect(r.worst1PctFps).toBeCloseTo(25, 1);
    expect(r.over20ms).toBe(10);
    expect(r.seconds).toBeCloseTo(16.933, 2);
  });
  it('an empty report says so', () => {
    expect(new FrameStats().report()).toMatchObject({ frames: 0, avgFps: 0 });
  });
});

describe('the timing meter', () => {
  const release = 10_000;
  const contact = 10_500;
  it('runs from the release (0) to 250 ms after contact (1); contact sits at 2/3', () => {
    expect(meterPosition(release, release, contact)).toBe(0);
    expect(meterPosition(contact, release, contact)).toBeCloseTo(500 / 750, 6);
    expect(meterPosition(contact + 250, release, contact)).toBe(1);
    expect(meterPosition(release - 100, release, contact)).toBe(0);
    expect(meterPosition(contact + 900, release, contact)).toBe(1);
  });
  it('the PERFECT and GOOD zones are drawn around contact', () => {
    const z = meterZones(release, contact, { perfectMs: 40, goodMs: 100 });
    expect(z.perfect[0]).toBeCloseTo(460 / 750, 6);
    expect(z.perfect[1]).toBeCloseTo(540 / 750, 6);
    expect(z.good[0]).toBeCloseTo(400 / 750, 6);
    expect(z.good[1]).toBeCloseTo(600 / 750, 6);
  });
});

describe('the aim radar', () => {
  it('0 straight back past the bowler (up), 90 to the off side (right), whole degrees', () => {
    expect(aimFromPointer(0, -1)).toBe(0);
    expect(aimFromPointer(1, 0)).toBe(90);
    expect(aimFromPointer(0, 1)).toBe(180);
    expect(aimFromPointer(-1, 0)).toBe(270);
    expect(aimFromPointer(1, -1)).toBe(45);
  });
});

describe('the pitch map', () => {
  it('a tap becomes a whole-number line and length within the limits', () => {
    // The map shows 12 m of pitch (top: the batter's stumps) and 2.4 m across.
    expect(pickFromMap(0.5, 0, 1, 1)).toEqual({ lineCm: 0, lengthM: 0 });
    expect(pickFromMap(0.5, 0.5, 1, 1)).toEqual({ lineCm: 0, lengthM: 6 });
    expect(pickFromMap(1, 1, 1, 1)).toEqual({ lineCm: 120, lengthM: 12 });
    expect(pickFromMap(-1, 2, 1, 1)).toEqual({ lineCm: -120, lengthM: 12 });
    // A pointer event without coordinates (seen in tests) is the middle, never NaN.
    expect(pickFromMap(Number.NaN, Number.NaN, 1, 1)).toEqual({ lineCm: 0, lengthM: 6 });
  });
});
