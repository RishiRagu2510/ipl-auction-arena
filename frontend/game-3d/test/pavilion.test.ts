// The pavilion's walk, the appeal and the third umpire's picture (docs/adr/0106).
import { describe, expect, it } from 'vitest';
import { POINT, point } from '../src/stage/clip';
import { appealMove, CHANGE, changeMove, DECK, deckAt, sitMove, UMPIRE } from '../src/stage/moves';
import { TRACK, trackAt } from '../src/stage/tracking';

describe('after a wicket', () => {
  it('he goes up the steps and stays inside; the next one comes down them and out to the middle', () => {
    let [last, out] = [9, -9];
    for (let s = 0; s <= CHANGE.whole; s += 0.05) {
      const gone = changeMove('GONE', s, s);
      const next = changeMove('NEXT', s, s);
      expect(gone.z).toBeLessThanOrEqual(last);
      expect(next.z).toBeGreaterThanOrEqual(out);
      [last, out] = [gone.z, next.z];
      for (const m of [gone, next]) {
        // On the ground they walk on, neither in it nor over it.
        const feet = [POINT.ankleL, POINT.ankleR].map((i) => point(m.move.frame, i).y);
        const low = Math.min(...feet) - deckAt(m.z);
        expect(low).toBeGreaterThan(-0.05);
        expect(low).toBeLessThan(0.32);
      }
      // They pass each other, never through each other.
      expect(Math.hypot(gone.x - next.x, gone.z - next.z)).toBeGreaterThan(1);
    }
    expect(last).toBe(-3);
    expect(out).toBeGreaterThan(DECK.foot + 3);
  });
  it('the others sit: thighs level, feet on the floor, hands on their knees or clapping', () => {
    for (let no = 0; no < 7; no++)
      for (const claps of [false, true]) {
        const f = sitMove(3.3, no, claps);
        const [hip, knee, ankle] = [POINT.hipL, POINT.kneeL, POINT.ankleL].map((i) => point(f, i));
        if (!hip || !knee || !ankle) throw new Error('no leg');
        expect(Math.abs(hip.y - knee.y)).toBeLessThan(0.05);
        expect(ankle.y).toBeCloseTo(0.09);
        const [l, r] = [point(f, POINT.wristL), point(f, POINT.wristR)];
        if (claps) expect(l.distanceTo(r)).toBeLessThan(0.21);
        else expect(l.y).toBeLessThan(0.7);
      }
  });
});

describe('an appeal', () => {
  it('both hands over his head, his chest to the umpire', () => {
    const { frame } = appealMove(5, 1, -0.95, 0.35);
    const head = point(frame, POINT.neck);
    for (const i of [POINT.wristL, POINT.wristR])
      expect(point(frame, i).y).toBeGreaterThan(head.y + 0.1);
    const across = point(frame, POINT.shoulderL).sub(point(frame, POINT.shoulderR)).normalize();
    // His left to his right is square to the way to the umpire.
    const [dx, dz] = [UMPIRE.x - head.x, UMPIRE.z - head.z];
    expect(Math.abs((across.x * dx + across.z * dz) / Math.hypot(dx, dz))).toBeLessThan(0.5);
  });
  it('the tracking: one step after another, the ball never goes back', () => {
    let was = { flown: 0, on: 0, told: 0 };
    for (let s = 0; s <= TRACK.end; s += 0.02) {
      const now = trackAt(s, 0.72);
      for (const k of ['flown', 'on', 'told'] as const)
        expect(now[k]).toBeGreaterThanOrEqual(was[k]);
      // Nothing is told before it can be seen.
      if (now.told >= 1) expect(now.flown).toBeGreaterThanOrEqual(0.72 - 1e-9);
      if (now.told >= 2) expect(now.flown).toBe(1);
      if (now.told >= 3) expect(now.on).toBe(1);
      was = now;
    }
    expect(was).toEqual({ flown: 1, on: 1, told: 3 });
  });
});
