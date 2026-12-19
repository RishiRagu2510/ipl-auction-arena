// What happens to the ball once the server has judged the shot (ROADMAP P6-01; docs/adr/0054).
// SPIKE PLACEHOLDER: the chances below only make timing matter in the feasibility test; they are
// not calibrated and are replaced by the match center's resolution (README step 5: shot, aim,
// pitch and ball, with player ratings) before any real 3D match.
import type { Pick } from './delivery';
import type { Judgement } from './timing';

export const SHOTS = ['DEFEND', 'DRIVE', 'PULL', 'CUT', 'SWEEP', 'LOFT'] as const;
export type Shot = (typeof SHOTS)[number];

export interface Ball {
  pick: Pick;
  judgement: Judgement;
  shot: Shot;
  /** Aim on the 360° radar: 0 straight back past the bowler, 90 square on the off side. */
  aimDeg: number;
}
export interface BallResult {
  runs: 0 | 1 | 2 | 3 | 4 | 6;
  out: boolean;
  how: 'BOWLED' | 'CAUGHT' | null;
  /** Where the ball goes (the aim, for the animation). */
  directionDeg: number;
}

/** A small seeded generator (mulberry32): the same seed, the same ball. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs by judgement, in percent (placeholder). */
const RUNS: Record<Exclude<Judgement, 'MISSED'>, Array<[BallResult['runs'], number]>> = {
  PERFECT: [
    [0, 5],
    [1, 15],
    [2, 15],
    [4, 45],
    [6, 20],
  ],
  GOOD: [
    [0, 25],
    [1, 40],
    [2, 20],
    [4, 15],
  ],
  EARLY: [
    [0, 65],
    [1, 30],
    [2, 5],
  ],
  LATE: [
    [0, 65],
    [1, 30],
    [2, 5],
  ],
};
/** Chance of being caught, in percent (placeholder); a lofted shot doubles it. */
const CAUGHT = { PERFECT: 2, GOOD: 4, EARLY: 10, LATE: 10 } as const;

export function resolveBall(b: Ball, seed: number): BallResult {
  const rnd = random(seed);
  const directionDeg = ((Math.round(b.aimDeg) % 360) + 360) % 360;
  if (b.judgement === 'MISSED') {
    // Left alone: bowled only if it would hit the stumps (within 12 cm of middle, after the movement).
    const atStumps = b.pick.lineCm + b.pick.movementCm;
    const onStumps = Math.abs(atStumps) <= 12 && b.pick.lengthM >= 1;
    const out = onStumps && rnd() < 0.6;
    return { runs: 0, out, how: out ? 'BOWLED' : null, directionDeg };
  }
  if (b.shot === 'DEFEND')
    return { runs: rnd() < 0.2 ? 1 : 0, out: false, how: null, directionDeg };
  const caught = CAUGHT[b.judgement] * (b.shot === 'LOFT' ? 2 : 1);
  if (rnd() * 100 < caught) return { runs: 0, out: true, how: 'CAUGHT', directionDeg };
  let x = rnd() * 100;
  for (const [runs, pct] of RUNS[b.judgement]) {
    if (x < pct) return { runs, out: false, how: null, directionDeg };
    x -= pct;
  }
  return { runs: 0, out: false, how: null, directionDeg };
}
