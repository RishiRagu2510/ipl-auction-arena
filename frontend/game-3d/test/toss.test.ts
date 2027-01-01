// The coin of the toss (docs/adr/0112): thrown, down on the spot, and the right side up.
import { describe, expect, it } from 'vitest';
import { POINT, point } from '../src/stage/clip';
import { captainMove, coinAt, TOSS, TOSS_AT, tossUmpireMove } from '../src/stage/toss';

describe('the toss', () => {
  it('goes up, comes down, and lies still with the side that was called for', () => {
    expect(coinAt(0.6, 'HEADS').y).toBeGreaterThan(3);
    for (const [face, half] of [
      ['HEADS', 0],
      ['TAILS', 1],
    ] as const) {
      const end = coinAt(99, face);
      expect(end.y).toBeCloseTo(0, 2);
      expect(end.way).toBe(1);
      // Whole turns, and half of one more for tails.
      expect((end.turn / Math.PI) % 2).toBeCloseTo(half, 5);
      expect(coinAt(TOSS.still, face).turn).toBeCloseTo(end.turn, 5);
    }
    for (let s = 0; s < 3; s += 0.02) expect(coinAt(s, 'TAILS').y).toBeGreaterThanOrEqual(0);
  });
  it('the umpire points to the winner, and the captains stand on their own sides', () => {
    for (const side of [-1, 1] as const) {
      const f = tossUmpireMove(3, side, TOSS.shows + 1);
      const hand = point(f, side === 1 ? POINT.wristL : POINT.wristR);
      expect(hand.x * side).toBeGreaterThan(0.5);
      const c = captainMove(3, side, true, null);
      expect((c[0] ?? 0) * side).toBeCloseTo(TOSS_AT.apart, 1);
    }
  });
});
