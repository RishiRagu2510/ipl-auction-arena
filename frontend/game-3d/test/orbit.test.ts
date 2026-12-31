// The 360 degree replay and the player's own look around (docs/adr/0093).
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { LookAround, REPLAY_MS, type Replay, replayAt } from '../src/stage/orbit';

describe('the replay', () => {
  const r: Replay = { begins: 10_000, moment: 7000, pivot: 'batter' };
  it('goes once round, slowly, almost still at the moment itself, and only when it is on', () => {
    expect(replayAt(r, 9999)).toBeNull();
    expect(replayAt(r, 10_001 + REPLAY_MS)).toBeNull();
    let last = replayAt(r, 10_000);
    expect(last?.time).toBeLessThan(7000);
    expect(last?.round).toBe(0);
    let held = 0;
    for (let t = 10_010; t < 10_000 + REPLAY_MS; t += 10) {
      const now = replayAt(r, t);
      if (!now || !last) throw new Error('it broke off');
      const step = now.time - last.time;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(5);
      expect(now.round).toBeGreaterThanOrEqual(last.round);
      if (step < 0.5) held += 10;
      last = now;
    }
    expect(held).toBeGreaterThan(1700);
    expect(last?.time).toBeGreaterThan(7200);
    expect(last?.round).toBeCloseTo(1, 2);
  });
});

describe('looking around', () => {
  const pivot = new Vector3(0, 1, 17);
  const settle = (l: LookAround) => {
    const eye = new Vector3();
    const look = new Vector3();
    for (let i = 0; i < 200; i++) {
      eye.set(0, 2, 21);
      look.set(0, 0, 8);
      l.apply(eye, look, pivot, 0.05);
    }
    return { eye, look };
  };
  it('changes nothing until he turns it, and gives it back', () => {
    const l = new LookAround();
    expect(settle(l).eye.toArray()).toEqual([0, 2, 21]);
    l.turn(2, 0.4);
    expect(settle(l).eye.distanceTo(new Vector3(0, 2, 21))).toBeGreaterThan(3);
    l.reset();
    expect(settle(l).eye.distanceTo(new Vector3(0, 2, 21))).toBeLessThan(0.05);
  });
  it('half a turn is the other side; it never goes under the grass, too near or too far', () => {
    const l = new LookAround();
    l.turn(Math.PI, 0);
    expect(settle(l).eye.z).toBeCloseTo(13, 1);
    expect(settle(l).look.distanceTo(pivot)).toBeLessThan(0.01);
    l.turn(0, -9);
    expect(settle(l).eye.y).toBeGreaterThan(0.29);
    for (let i = 0; i < 50; i++) l.zoom(0.5);
    expect(settle(l).eye.distanceTo(pivot)).toBeGreaterThan(1.5);
    for (let i = 0; i < 50; i++) l.zoom(2);
    expect(settle(l).eye.distanceTo(pivot)).toBeLessThan(10);
  });
});
