// Batting with a swipe (docs/adr/0101, 0102, 0103): when it began, which way it went, and which shot that is. Pure;
// tested in test/timed.test.ts.
import {
  BALLS,
  canSweep,
  type Delivery,
  isYorker,
  STRAIGHT,
  type TimedShot,
  type Way,
} from '@arena/cricket-physics';

export interface Touch {
  x: number;
  y: number;
  /** ms */
  t: number;
}
export interface Swipe {
  /** When the finger set off: that is the moment he hits, not when the swipe has been understood. */
  at: number;
  /** Whole degrees round the ground, as the picture shows it: 0 up (to the bowler), 90 right, 180 behind. */
  aim: number;
}
/** So far, in at most so long: a finger that only rests or creeps is no swipe. */
const FAR_PX = 30;
const WITHIN_MS = 170;
/** With a mouse nobody has to press: a flick is far and quick, or looking about would be one. */
export const FLICK = { far: 80, within: 120 } as const;
const STILL_PX = 5;

export function swipeOf(
  touches: readonly Touch[],
  { far, within }: { far: number; within: number } = { far: FAR_PX, within: WITHIN_MS },
): Swipe | null {
  const now = touches.at(-1);
  if (!now) return null;
  const recent = touches.filter((p) => now.t - p.t <= within);
  const from = recent[0] as Touch;
  const [dx, dy] = [now.x - from.x, now.y - from.y];
  if (Math.hypot(dx, dy) < far) return null;
  const rested = recent.filter((p) => Math.hypot(p.x - from.x, p.y - from.y) <= STILL_PX);
  // Down in one place for a while, then off: it began when he last was there.
  let at = from.t;
  for (const [i, p] of rested.entries()) if (recent[i] === p) at = p.t;
  return { at, aim: Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) };
}
/** A finger down and up again in its place, and when it came down. */
export function tapOf(touches: readonly Touch[]): number | null {
  const [a, b] = [touches[0], touches.at(-1)];
  if (!a || !b || b.t - a.t > 260) return null;
  return touches.every((p) => Math.hypot(p.x - a.x, p.y - a.y) < 14) ? a.t : null;
}

/** Up the pitch: the ball is bowled. */
export const isUp = (w: Swipe): boolean => Math.abs(w.aim) <= 55;

export interface Stroke {
  shot: TimedShot;
  way: Way;
  aim: number;
}
/** Which shot sends this ball there. `low`: he wants it along the ground. */
export function strokeOf(aim: number, d: Delivery, low: boolean): Stroke {
  const wide = Math.abs(aim);
  let way: Way = aim < 0 ? 'LEFT' : 'RIGHT';
  // Straight back, or straight behind: which side of him does not matter, the ball decides it.
  if (wide <= STRAIGHT) way = d.line ?? way;
  else if (wide > 162) way = d.length === 'SHORT' ? 'RIGHT' : 'LEFT';
  const across = wide > STRAIGHT && d.line !== undefined && d.line !== way;
  const shot =
    wide > 118
      ? 'BEHIND'
      : wide > 62 && BALLS[d.kind].spin && canSweep(d)
        ? 'SWEEP'
        : low
          ? 'GROUND'
          : across && !d.loose && d.length !== 'SHORT' && !isYorker(d)
            ? 'ACROSS'
            : 'BIG';
  return { shot, way, aim };
}
