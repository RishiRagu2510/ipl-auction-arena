// A delivery's flight (ROADMAP P6-01; docs/adr/0054): the bowler's pick on the pitch map, the time
// from release to the batter, and a compact ball path (60 points) the server sends so both clients
// animate the same ball without identical floating-point maths. Only + - * / are used, so any
// JavaScript engine gives the same numbers. Metres and milliseconds; z runs down the pitch from the
// release (0) to the batter, y is height, x is across (positive toward the off side of a
// right-hander).

export interface Pick {
  /** Where the ball crosses the batter's stumps, cm from middle stump (positive: off side). */
  lineCm: number;
  /** Where it pitches, metres in front of the batter's stumps (0: a yorker at the crease). */
  lengthM: number;
  /** Release speed, km/h (spin about 75 to 95, pace 120 to 155). */
  paceKph: number;
  /** Sideways movement off the pitch (seam or spin), cm, positive toward the off side. */
  movementCm: number;
  /** Swing in the air, cm, positive toward the off side: it curves, and goes on a little after the bounce. */
  swingCm?: number;
  /** Bowled with the left arm: from the other side of the stumps. */
  left?: boolean;
}

export const PICK_LIMITS = Object.freeze({
  lineCm: [-120, 120],
  lengthM: [0, 12],
  paceKph: [70, 160],
  movementCm: [-40, 40],
} as const);

/** Release to the batter's stumps (pitch 20.12 m, released about 1.2 m ahead of the bowler's). */
export const STUMPS_Z = 18.9;
/** Where bat meets ball: 1.5 m in front of the stumps. */
export const CONTACT_Z = 17.4;
/** The timing match's gold line: the ball is here when the swing must begin, as a swing takes its time. */
export const PRESS_Z = 15;
const RELEASE_Y = 2.2;
const RELEASE_X = -0.3;
const fromX = (left?: boolean) => (left ? -RELEASE_X : RELEASE_X);
const G = 9.81;
/** Speed kept after the bounce, and the bounce's vertical restitution. */
const AFTER_BOUNCE = 0.88;
const RESTITUTION = 0.55;
export const PATH_POINTS = 60;

export function pickProblem(p: Pick): string | null {
  for (const key of ['lineCm', 'lengthM', 'paceKph', 'movementCm'] as const) {
    const v = p[key];
    if (!Number.isFinite(v)) return `${key} is missing`;
    if (!Number.isInteger(v)) return `${key} must be a whole number`;
    const [lo, hi] = PICK_LIMITS[key];
    if (v < lo || v > hi) {
      const name = { lineCm: 'line', lengthM: 'length', paceKph: 'pace', movementCm: 'movement' }[
        key
      ];
      return `${name} must be between ${lo} and ${hi}`;
    }
  }
  return null;
}

/** How much of the swing is still to come after the bounce: it goes on in the direction it had. */
const swingOn = (zb: number) => Math.max(0, CONTACT_Z - zb) / zb;
const sideways = (p: Omit<Pick, 'lineCm'>) => {
  const zb = bounceZ({ ...p, lineCm: 0 });
  return zb === null ? 0 : p.movementCm + (p.swingCm ?? 0) * swingOn(zb);
};
/** The line that brings a ball to `cm` across as it reaches the bat, whatever it does on its way. */
export function lineTo(cm: number, p: Omit<Pick, 'lineCm'>): number {
  return Math.round(
    ((cm - sideways(p) - fromX(p.left) * 100) * STUMPS_Z) / CONTACT_Z + fromX(p.left) * 100,
  );
}
/** The line of a ball that pitches `cm` across. */
export function lineThrough(cm: number, lengthM: number, left?: boolean): number {
  const from = fromX(left) * 100;
  return Math.round(((cm - from) * STUMPS_Z) / (STUMPS_Z - lengthM) + from);
}
/** How far across it is as it reaches the bat, cm. */
export function atBat(p: Pick): number {
  const from = fromX(p.left) * 100;
  const on = ((p.lineCm - from) * CONTACT_Z) / STUMPS_Z + from;
  return on + sideways(p);
}

const speed = (p: Pick) => p.paceKph / 3.6;
/** Where the ball pitches (z), or null for a full toss that reaches the bat first. */
const bounceZ = (p: Pick) => {
  const z = STUMPS_Z - p.lengthM;
  return z < CONTACT_Z ? z : null;
};

/** Seconds from release to the bounce and from the bounce to the bat. */
function legs(p: Pick) {
  const v = speed(p);
  const zb = bounceZ(p);
  if (zb === null) return { before: CONTACT_Z / v, after: 0, zb: CONTACT_Z };
  return { before: zb / v, after: (CONTACT_Z - zb) / (v * AFTER_BOUNCE), zb };
}

/** Milliseconds from release to contact (a whole number). */
export function flightMs(p: Pick): number {
  const l = legs(p);
  return Math.round(1000 * (l.before + l.after));
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** The ball at 60 equal steps from release to contact: [x, y, z] in metres, to the millimetre. */
export function ballPath(p: Pick): Array<[number, number, number]> {
  const { before, after, zb } = legs(p);
  const total = before + after;
  const v = speed(p);
  const full = after === 0;
  // Before the bounce: a throw that lands exactly at the pitch point (or reaches the bat at 0.9 m).
  const landY = full ? 0.9 : 0;
  const vy0 = (landY - RELEASE_Y + (G / 2) * before * before) / before;
  const vyBounce = vy0 - G * before;
  const vy1 = -vyBounce * RESTITUTION;
  const lineX = p.lineCm / 100;
  // Lateral: straight toward the line at the stumps, then the movement off the pitch.
  const from = fromX(p.left);
  const slope = (lineX - from) / STUMPS_Z;
  const xAt = (z: number) => from + slope * z;
  const swing = (p.swingCm ?? 0) / 100;
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < PATH_POINTS; i++) {
    const t = (total * i) / (PATH_POINTS - 1);
    if (t <= before) {
      const z = v * t;
      const u = z / zb;
      out.push([
        r3(xAt(z) + swing * (u * u - u)),
        r3(Math.max(0, RELEASE_Y + vy0 * t - (G / 2) * t * t)),
        r3(z),
      ]);
    } else {
      const s = t - before;
      const z = zb + v * AFTER_BOUNCE * s;
      const share = (z - zb) / (CONTACT_Z - zb);
      const x = xAt(z) + (p.movementCm / 100 + swing * swingOn(zb)) * share;
      out.push([r3(x), r3(Math.max(0, vy1 * s - (G / 2) * s * s)), r3(z)]);
    }
  }
  return out;
}

/** Where a ball that nothing stops goes past the stumps, or hits them: cm across and up. */
export function atStumps(p: Pick): { x: number; y: number } {
  const { before, after, zb } = legs(p);
  const v = speed(p) * (after ? AFTER_BOUNCE : 1);
  const on = (STUMPS_Z - CONTACT_Z) / v;
  // As it goes past the bat: how high, and how fast up or down.
  const landY = after ? 0 : 0.9;
  const vy0 = (landY - RELEASE_Y + (G / 2) * before * before) / before;
  const up = after ? -(vy0 - G * before) * RESTITUTION - G * after : vy0 - G * before;
  const y = after ? -(vy0 - G * before) * RESTITUTION * after - (G / 2) * after * after : 0.9;
  const line = p.lineCm - fromX(p.left) * 100;
  const turn = after ? (p.movementCm + (p.swingCm ?? 0) * swingOn(zb)) / (CONTACT_Z - zb) : 0;
  return {
    x: Math.round(atBat(p) + (line / STUMPS_Z + turn) * (STUMPS_Z - CONTACT_Z)),
    y: Math.round(100 * Math.max(0, y + up * on - (G / 2) * on * on)),
  };
}

/** When the ball reaches the gold line, ms after the release, for a path that takes `ms` to the bat. */
export function pressMs(path: readonly (readonly [number, number, number])[], ms: number): number {
  const i = path.findIndex((p) => p[2] >= PRESS_Z);
  const [a, b] = [path[i - 1], path[i]];
  if (!a || !b) return ms;
  return ((i - 1 + (PRESS_Z - a[2]) / (b[2] - a[2])) / (path.length - 1)) * ms;
}
