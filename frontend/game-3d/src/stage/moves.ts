// How everyone moves (docs/adr/0089): which recording plays when, and what is laid over it: the hands on the
// bat, the bat on the ball, the bowler's straight arm. Times in seconds, places in metres.
import { STUMPS_Z, type TimedShot } from '@arena/cricket-physics';
import { Quaternion, Vector3 } from 'three';
import {
  aimAt,
  Clip,
  type ClipName,
  centre,
  type Frame,
  POINT,
  place,
  point,
  setPoint,
} from './clip';
import { brace, carryBody, lean, moveFoot, reachable } from './posture';

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clips = new Map<ClipName, Clip>();
export function clip(name: ClipName): Clip {
  let c = clips.get(name);
  if (!c) {
    c = new Clip(name);
    clips.set(name, c);
  }
  return c;
}

/** What to draw now: `state` changes when another movement begins, and `fade` is how long it melts in. */
export interface Move {
  state: string;
  fade: number;
  frame: Frame;
  bat?: Bat;
}
export interface Bat {
  grip: Vector3;
  dir: Vector3;
  /** Carried in the right hand alone. */
  one?: boolean;
  /** A left-hander's: the hands the other way round. */
  left?: boolean;
}

/** From the wrist to the middle of a closed hand. */
export const PALM = 0.045;
export function palm(f: Frame, side: 'L' | 'R', out = new Vector3()): Vector3 {
  const [e, w] = side === 'L' ? [POINT.elbowL, POINT.wristL] : [POINT.elbowR, POINT.wristR];
  const wrist = point(f, w, out);
  const d = wrist.clone().sub(point(f, e)).normalize();
  return out.addScaledVector(d, PALM);
}

/** Where a ball he has caught is: between his hands, or in the right one once they part. */
export function holding(f: Frame): Vector3 {
  const [l, r] = [palm(f, 'L'), palm(f, 'R')];
  const apart = clamp((l.distanceTo(r) - 0.2) / 0.2);
  return l.lerp(r, 0.5 + 0.5 * apart);
}

// ---- The batter -------------------------------------------------------------------------------------------

/** Where his hips are as he waits: his front foot just behind the crease. */
const DRIVE_AT = new Vector3(-0.5, 0, 17.85);
const PULL_AT = new Vector3(-0.52, 0, 17.84);
/** His front foot as he waits. */
const FRONT_Z = DRIVE_AT.z - 0.12;
const BACK_Z = DRIVE_AT.z + 0.3;

const COVER_AT = new Vector3(-0.45, 0, 17.85);

/** Which way the bat points, from the hands to its toe, by the clips' own seconds. */
const PUSH_AT = new Vector3(-0.42, 0, 17.95);
/** Down from the lift and through straight, the face held to the ball. */
const PUSH_BAT = [
  [0, 0, 0.75, 0.66],
  [0.12, 0.06, -0.2, 0.98],
  [0.24, 0.1, -0.93, 0.34],
  [0.35, 0.12, -0.98, 0.02],
  [0.47, 0.1, -0.86, -0.5],
  [0.7, 0.1, -0.88, -0.45],
  [0.93, 0.1, -0.95, 0.2],
] as const;
const STANCE_BAT = [[0, 0.1, -0.95, 0.24]] as const;
const LIFT_BAT = [
  [0, 0.1, -0.95, 0.24],
  [0.25, 0.12, -0.5, 0.85],
  [0.5, 0.05, 0.45, 0.9],
  [0.93, -0.08, 0.93, 0.36],
] as const;
const DRIVE_BAT = [
  [0, -0.08, 0.93, 0.4],
  [0.1, 0.02, 0.6, 0.8],
  [0.18, 0.1, -0.1, 0.98],
  [0.25, 0.22, -0.72, 0.62],
  [0.3, 0.3, -0.88, -0.1],
  [0.36, 0.22, -0.5, -0.84],
  [0.46, 0.1, 0.3, -0.94],
  [0.6, -0.12, 0.9, -0.4],
  [0.8, -0.35, 0.62, 0.7],
  [1.03, -0.35, 0.3, 0.88],
] as const;
/** The cover drive: down straight past the pad, on through the line, and up high with the front elbow. */
const COVER_BAT = [
  [0, -0.1, 0.92, 0.42],
  [0.08, 0, 0.55, 0.85],
  [0.15, 0.08, -0.35, 0.93],
  [0.222, 0.1, -0.97, 0.06],
  [0.28, 0.14, -0.76, -0.62],
  [0.36, 0.22, -0.12, -0.96],
  [0.48, 0.16, 0.6, -0.78],
  [0.64, 0, 0.93, -0.34],
  [0.85, -0.08, 0.97, 0.18],
] as const;
const PULL_BAT = [
  [0, -0.1, 0.85, 0.5],
  [0.1, 0.1, 0.35, 0.93],
  [0.17, 0.55, -0.1, 0.82],
  [0.233, 0.95, -0.25, -0.1],
  [0.29, 0.3, 0.05, -0.95],
  [0.36, -0.6, 0.18, -0.78],
  [0.48, -0.85, 0.32, 0.4],
  [0.75, -0.35, 0.3, 0.88],
  [1.06, -0.3, -0.1, 0.94],
] as const;

/** Low to the ground, swung flat round to the leg side. */
const SWEEP_BAT = [
  [0, -0.05, 0.75, 0.66],
  [0.14, 0.5, 0.2, 0.84],
  [0.26, 0.92, -0.25, 0.3],
  [0.35, 0.75, -0.3, -0.6],
  [0.45, 0.05, -0.12, -0.99],
  [0.56, -0.75, 0.1, -0.65],
  [0.72, -0.85, 0.4, 0.35],
  [0.93, -0.5, 0.35, 0.8],
] as const;

/** Low in front, its face to the sky, then up and over the shoulder. */
const SCOOP_BAT = [
  [0, 0, 0.75, 0.66],
  [0.12, 0.1, -0.1, 0.99],
  [0.22, 0.12, -0.9, 0.4],
  [0.3, 0.05, -0.62, -0.78],
  [0.35, 0, -0.22, -0.97],
  [0.43, -0.12, 0.55, -0.83],
  [0.54, -0.22, 0.97, -0.05],
  [0.72, -0.3, 0.62, 0.72],
  [0.93, -0.3, 0.5, 0.8],
] as const;
/** Up under a short ball, the face open, and on over the slips. */
const UPPER_BAT = [
  [0, -0.1, 0.85, 0.5],
  [0.1, 0.25, 0.5, 0.83],
  [0.17, 0.75, 0.05, 0.66],
  [0.233, 0.97, -0.1, 0.2],
  [0.3, 0.8, 0.45, 0.35],
  [0.4, 0.45, 0.85, 0.25],
  [0.6, 0.1, 0.9, 0.45],
  [1.06, 0, 0.7, 0.7],
] as const;
/** Down straight, and the wrists turn it round to the leg side. */
const FLICK_BAT = [
  [0, 0, 0.75, 0.66],
  [0.12, 0.08, -0.15, 0.98],
  [0.24, 0.15, -0.92, 0.36],
  [0.35, 0.12, -0.96, -0.12],
  [0.45, -0.3, -0.62, -0.72],
  [0.57, -0.8, -0.05, -0.6],
  [0.75, -0.75, 0.55, 0.1],
  [0.93, -0.45, 0.6, 0.66],
] as const;
/** The sweep the other way: from the leg side round to the off. */
const REVERSE_BAT = [
  [0, 0, 0.75, 0.66],
  [0.09, -0.6, 0.45, 0.66],
  [0.18, -0.93, -0.05, 0.36],
  [0.27, -0.62, -0.28, -0.73],
  [0.35, 0.35, -0.3, -0.88],
  [0.45, 0.97, -0.12, -0.2],
  [0.57, 0.8, 0.2, 0.55],
  [0.73, 0.3, 0.6, 0.74],
  [0.93, 0.05, 0.75, 0.66],
] as const;

export type Length = 'SHORT' | 'GOOD' | 'FULL';
/** What the batter sees of a ball: how far up it pitches, and where to put his feet for it. */
export interface Read {
  length: Length;
  /** From his stance, metres. */
  x: number;
  z: number;
}
export function read(path: readonly (readonly [number, number, number])[]): Read {
  let low = path[0] ?? [0, 0, 0];
  for (const p of path) if (p[1] < low[1]) low = p;
  const far = STUMPS_Z - low[2];
  const length = far > 7.5 ? 'SHORT' : far < 4.5 ? 'FULL' : 'GOOD';
  const wide = (path.at(-1)?.[0] ?? 0) - 0.08;
  return {
    length,
    x: Math.max(-0.2, Math.min(0.4, wide * 0.95)),
    z: STRIDE[length],
  };
}
/** His step to a ball by its length: back to a short one, and how far the front foot goes to the others. */
const STRIDE = { SHORT: 0.14, GOOD: -0.4, FULL: -0.58 } as const;
/** How much of the step the hips go along. */
const ALONG = 0.7;
const STILL: Read = { length: 'GOOD', x: 0, z: 0 };

export type ShotKind =
  | 'drive'
  | 'loft'
  | 'cut'
  | 'pull'
  | 'sweep'
  | 'push'
  | 'punch'
  | 'scoop'
  | 'glide'
  | 'reverse'
  | 'upper'
  | 'inside'
  | 'flick'
  | 'block';
/** The shot for the ball: across the line to a short one, straight to a full one. */
export const shotFor = (
  way: 'LEFT' | 'RIGHT',
  how: TimedShot,
  length: Length,
  /** Where to, degrees from straight, if he has said so: straight ones are driven, square ones cut. */
  aim?: number,
): ShotKind => {
  if (aim !== undefined && length !== 'SHORT') {
    const wide = Math.abs(aim);
    if (how === 'BIG' && way === 'LEFT' && wide < 42) return length === 'FULL' ? 'loft' : 'drive';
    if (how === 'BIG' && way === 'RIGHT' && wide > 60) return 'cut';
    if (how === 'GROUND' && wide > 55) return way === 'LEFT' ? 'flick' : 'cut';
  }
  // Behind: over the shoulder, or run down late, or swept the other way.
  if (how === 'BEHIND')
    return way === 'LEFT'
      ? 'scoop'
      : ({ SHORT: 'upper', GOOD: 'glide', FULL: 'reverse' } as const)[length];
  if (how === 'BLOCK') return 'block';
  if (how === 'SWEEP') return way === 'LEFT' ? 'sweep' : 'reverse';
  if (how === 'ACROSS') return way === 'LEFT' ? 'flick' : 'inside';
  if (how === 'GROUND') return length === 'SHORT' ? 'punch' : 'push';
  if (way === 'RIGHT') return ({ SHORT: 'cut', GOOD: 'drive', FULL: 'loft' } as const)[length];
  return length === 'FULL' ? 'sweep' : 'pull';
};

/** His step to the ball. Back, both feet go; forward, the front foot strides out and the back one stays. */
function step(f: Frame, x: number, z: number, u: number): Frame {
  if (x === 0 && z === 0) return f;
  const back = z > 0;
  const size = Math.hypot(x, z);
  const foot = (side: 'L' | 'R', v: number, far: number) => {
    const k = ease(clamp(v));
    const up = Math.sin(Math.PI * clamp(v)) * Math.min(0.1, size * 0.35);
    moveFoot(f, side, x * k, up, far * k);
  };
  foot(back ? 'R' : 'L', back ? u / 0.55 : u / 0.8, z);
  foot(back ? 'L' : 'R', (u - 0.45) / 0.55, back ? z : 0);
  const k = ease(clamp(u));
  carryBody(f, x * k, 0, z * k * (back ? 1 : ALONG));
  // He goes down into the stride, not up on a stiff leg.
  if (!back) brace(f, 'L', 143, k);
  return reachable(f);
}

/** Down at the knees, the feet where they are. */
function crouch(f: Frame, down: number): Frame {
  for (let i = 0; i < 16; i++)
    if (i < POINT.ankleL || i > POINT.toeR) f[i * 3 + 1] = (f[i * 3 + 1] ?? 0) - down;
  return f;
}
/** The chest turned on the hips. */
function twist(f: Frame, yaw: number): Frame {
  const [hx, hz] = [f[0] ?? 0, f[2] ?? 0];
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  for (let i = POINT.neck; i <= POINT.wristR; i++) {
    const [x, z] = [(f[i * 3] ?? 0) - hx, (f[i * 3 + 2] ?? 0) - hz];
    f[i * 3] = hx + x * c + z * s;
    f[i * 3 + 2] = hz + z * c - x * s;
  }
  return f;
}

export interface Shot {
  /** Seconds, on the same clock as `now`. */
  pressed: number;
  /** When bat meets ball; without a hit, when it would have. */
  contact: number;
  way: 'LEFT' | 'RIGHT';
  /** LEAVE: he lets it go by. */
  how: TimedShot | 'LEAVE';
  aim?: number | undefined;
  /** Where the ball is met; null: he misses, and only swings there. */
  ball: Vector3;
  hits: boolean;
  /** Two recordings of each big shot. */
  second?: boolean;
}

const SHOTS: Record<
  ShotKind,
  {
    clip: 'drive' | 'drive2' | 'pull' | 'push' | 'cover';
    bat: readonly (readonly [number, number, number, number])[];
    home: Vector3;
    /** The whole body turned: for a cut, the front shoulder to the off side. */
    yaw?: number;
    down?: number;
    twist?: number;
    /** Seconds of the recording after the contact, for a shot that is checked. */
    stop?: number;
    /** The front knee as he meets the ball, degrees. */
    knee?: number;
    /** The trunk leant over to the off side and towards the ball, degrees, on top of the recording's. */
    over?: readonly [number, number];
    /** The chest opened to the bowler, so that the bottom hand gets there. */
    open?: number;
    /** The bat's own way turned round, towards the off side (negative). */
    turn?: number;
    /** Hands to the ball: across, up and back from it, metres. */
    grip?: readonly [number, number, number];
  }
> = {
  drive: {
    clip: 'cover',
    bat: COVER_BAT,
    home: COVER_AT,
    knee: 132,
    over: [0, -3],
    grip: [-0.07, 0.58, -0.03],
  },
  loft: {
    clip: 'cover',
    bat: COVER_BAT,
    home: COVER_AT,
    knee: 132,
    grip: [-0.08, 0.56, 0.02],
  },
  cut: { clip: 'pull', bat: PULL_BAT, home: new Vector3(-0.5, 0, 17.62), yaw: -0.8, knee: 150 },
  pull: {
    clip: 'pull',
    bat: PULL_BAT,
    home: PULL_AT,
    knee: 149,
    over: [0, -8],
    open: 0.55,
    grip: [-0.52, 0.14, -0.1],
  },
  sweep: {
    clip: 'push',
    bat: SWEEP_BAT,
    home: new Vector3(-0.42, 0, 18.05),
    down: 0.27,
    twist: 0.95,
  },
  // The same drive, checked.
  push: {
    clip: 'cover',
    bat: COVER_BAT,
    home: COVER_AT,
    knee: 158,
    stop: 0.11,
    grip: [-0.11, 0.58, -0.07],
  },
  punch: {
    clip: 'drive',
    bat: DRIVE_BAT,
    home: new Vector3(-0.5, 0, 17.87),
    stop: 0.13,
    knee: 158,
    over: [6, -15],
    open: 0.6,
    grip: [-0.16, 0.44, 0.04],
  },
  scoop: { clip: 'push', bat: SCOOP_BAT, home: new Vector3(-0.34, 0, 18.08), down: 0.27 },
  reverse: {
    clip: 'push',
    bat: REVERSE_BAT,
    home: new Vector3(-0.4, 0, 18),
    down: 0.27,
    twist: -0.45,
  },
  // Leaning back under it.
  upper: {
    clip: 'pull',
    bat: UPPER_BAT,
    home: new Vector3(-0.5, 0, 17.62),
    yaw: -0.8,
    knee: 156,
    over: [0, 9],
  },
  // He has stepped away to the leg side, and hits through the off side.
  inside: {
    clip: 'cover',
    bat: COVER_BAT,
    home: new Vector3(-0.56, 0, 17.8),
    knee: 132,
    grip: [-0.1, 0.56, -0.02],
    turn: -0.42,
  },
  flick: { clip: 'push', bat: FLICK_BAT, home: PUSH_AT, knee: 150, twist: 0.4 },
  // Soft hands: the bat stops with the ball.
  block: {
    clip: 'cover',
    bat: COVER_BAT,
    home: COVER_AT,
    knee: 146,
    stop: 0.05,
    grip: [-0.05, 0.57, -0.12],
  },
  // Later than a cut: the ball is beside him, and the bat comes down on it.
  glide: {
    clip: 'pull',
    bat: PULL_BAT,
    home: new Vector3(-0.5, 0, 17.55),
    knee: 150,
    yaw: -1.3,
    stop: 0.17,
  },
};

/** The same off the back foot, for a short ball. */
const BACK: Partial<Record<ShotKind, (typeof SHOTS)[ShotKind]>> = {
  block: { clip: 'push', bat: PUSH_BAT, home: PUSH_AT, stop: 0.05, knee: 150 },
  inside: {
    clip: 'drive2',
    bat: DRIVE_BAT,
    home: new Vector3(-0.5, 0, 17.87),
    knee: 147,
    over: [6, -14],
    open: 0.62,
    grip: [-0.18, 0.54, 0.05],
    turn: -0.42,
  },
};

/** Bends him after the bat from the hips, his legs as they are, until both hands can hold it. */
function leanTo(f: Frame, bat: Bat): Frame {
  for (let n = 0; n < 8; n++)
    for (const [k, down] of [
      [POINT.shoulderL, 0],
      [POINT.shoulderR, 0.105],
    ] as const) {
      const hips = point(f, POINT.hips);
      const arm = point(f, k).sub(hips);
      const d = bat.grip.clone().addScaledVector(bat.dir, down).sub(hips).sub(arm);
      const short = d.length() - 0.565;
      if (short <= 0) continue;
      d.setLength(short);
      // The last of it he goes along with, a little down at the knees.
      if (n > 5) {
        carryBody(f, d.x, d.y, d.z);
        continue;
      }
      const axis = new Vector3().crossVectors(arm, d);
      const across = axis.length() / arm.length();
      if (across < 1e-4) continue;
      axis.normalize();
      const spine = point(f, POINT.neck).sub(hips).normalize();
      // No one bends further over than 50 degrees for a shot.
      const room = clamp((spine.y - 0.64) / 0.2);
      const angle = Math.min(0.35, across / arm.length()) * room;
      for (let i = POINT.neck; i <= POINT.wristR; i++)
        setPoint(f, i, point(f, i).sub(hips).applyAxisAngle(axis, angle).add(hips));
    }
  return f;
}

/** How long he stays in the finish of his shot before he stands up and watches. */
const HOLD_S = 1.5;
/** Seconds the pace of the downswing takes to die away after the ball. */
const EASE_S = 0.13;

/** The shot is over: up out of it, the bat in one hand, he turns and watches the ball go. */
function watch(now: number, shot: Shot, see: Read): Move {
  const s = shot.way === 'LEFT' ? -1 : 1;
  const heading = shot.hits ? Math.atan2(0.75 * s, -0.7) : Math.PI - 0.3;
  const frame = place(
    centre(clip('stand').sway(now * 0.5)),
    DRIVE_AT.x + see.x,
    0,
    DRIVE_AT.z + see.z * ALONG,
    heading,
  );
  return { state: 'watch', fade: 0.7, frame, bat: carry(frame, heading, false) };
}

/** Left alone: across to cover his stumps, the hands high, the bat out of the way until it is past. */
function leave(now: number, shot: Shot, see: Read): Move {
  const lift = clip('lift');
  const up = ease(clamp((now - shot.pressed) / Math.max(0.12, shot.contact - shot.pressed - 0.03)));
  const down = ease(clamp((now - shot.contact - 0.7) / 0.7));
  const k = up * (1 - down);
  const at = lift.length * (0.55 + 0.45 * k - 0.4 * down);
  const frame = ready(place(lift.at(at), DRIVE_AT.x, 0, DRIVE_AT.z));
  moveFoot(frame, 'R', 0.12 * k, 0, 0.04 * k);
  moveFoot(frame, 'L', 0.14 * k, 0, -0.16 * k);
  carryBody(frame, 0.11 * k, 0, -0.05 * k);
  if (see.length === 'SHORT') crouch(frame, 0.12 * k);
  lean(frame, 5 * k, -6 * k);
  const grip = palm(frame, 'L').add(new Vector3(-0.04 * k, 0.2 * k, 0.06 * k));
  const dir = aimAt(LIFT_BAT, at)
    .lerp(new Vector3(-0.3, 0.72, 0.62), k)
    .normalize();
  leanTo(frame, { grip, dir });
  reachable(frame);
  return { state: 'leave', fade: 0.16, frame, bat: { grip, dir } };
}

/** On towards the end, slower and slower: nothing stops dead. */
const settle = (on: number, end: number) => end * (1 - Math.exp(-on / end - (on / end) ** 3));
const UP = new Vector3(0, 1, 0);

/** The swing as recorded and set right, without the last bit of steering to the ball. */
function swing(now: number, shot: Shot & { how: TimedShot }, see: Read) {
  const kind = shotFor(shot.way, shot.how, see.length, shot.aim);
  const how = (see.length === 'SHORT' && BACK[kind]) || SHOTS[kind];
  const name = shot.second && kind === 'pull' ? 'pull2' : how.clip;
  const c = clip(name);
  const into = (now - shot.pressed) / Math.max(0.05, shot.contact - shot.pressed);
  // Through the ball at the pace it came down with, which then dies away: no brake at the ball.
  const s = Math.max(0, now - shot.contact);
  const pace = Math.min(2.1, c.key / Math.max(0.05, shot.contact - shot.pressed));
  const on = 0.92 * s + (pace - 0.92) * EASE_S * (1 - Math.exp(-s / EASE_S));
  // From the top of the lift down to the ball in the time there is, then on at its own pace.
  const at = into < 1 ? c.key * into : c.key + settle(on, how.stop ?? c.length - c.key);
  const frame = place(c.at(at), 0, 0, 0, how.yaw ?? 0);
  // For a shot behind he lets it come on to him.
  const forward = shot.how === 'BEHIND' ? 0 : see.z;
  const strides = how.clip === 'cover' && forward < 0;
  place(frame, how.home.x + see.x, 0, how.home.z + forward * (strides || forward > 0 ? 1 : 0.62));
  if (strides) {
    // The front foot out to the ball, the back one where he stood, the weight between them.
    const [l, b] = [point(frame, POINT.ankleL).z, point(frame, POINT.ankleR).z];
    moveFoot(frame, 'L', 0, 0, FRONT_Z + forward - l);
    moveFoot(frame, 'R', 0, 0, BACK_Z - b);
    carryBody(frame, 0, 0, -forward * (1 - ALONG));
  }
  // Set for the ball, and up out of it as the bat goes through.
  const after = ease(clamp((on - 0.12) / 0.4));
  if (how.open) twist(frame, how.open * ease(clamp(into)));
  if (how.over) lean(frame, how.over[0] * (1 - 0.6 * after), how.over[1] * (1 - 0.6 * after));
  if (how.knee) brace(frame, 'L', how.knee, 1 - 0.5 * after);
  reachable(frame);
  // The second recordings have their own pace: the bat's way goes by the first one's.
  const first = clip(name === 'drive2' ? 'drive' : name === 'pull2' ? 'pull' : name);
  const dir = aimAt(how.bat, at < c.key ? (at / c.key) * first.key : first.key + at - c.key);
  if (how.yaw || how.turn) dir.applyAxisAngle(UP, (how.yaw ?? 0) + (how.turn ?? 0));
  // Low for a low ball; for a high one he stays up.
  const high = clamp((shot.ball.y - 0.4) / 0.4);
  if (how.down) crouch(frame, how.down * (1 - 0.75 * high) * ease(clamp(into * 1.1)));
  if (kind === 'scoop') {
    lean(frame, 0, 22 * high);
    carryBody(frame, 0, 0, 0.12 * high);
  }
  if (how.twist) twist(frame, how.twist * ease(clamp((at - 0.2) / 0.4)));
  const grip = palm(frame, 'L');
  // No bat was in the recording: between his hands.
  if (how.clip === 'cover') {
    grip.add(palm(frame, 'R')).multiplyScalar(0.5);
    // The arms go out after the ball, and fold a little as the bat comes up.
    const out = ease(clamp(on / 0.14)) * (1 - 0.45 * ease(clamp((on - 0.22) / 0.4)));
    grip.add(new Vector3(0.1, 0.07, -0.2).multiplyScalar(out));
  }
  const near = clamp(into);
  if (how.grip) {
    // The hands come down over the ball, and go on from there by the recording.
    const [gx, gy, gz] = how.grip;
    // A pull at a low ball: the bat hangs down to it.
    const hang = kind === 'pull' ? 0.28 * clamp((0.95 - shot.ball.y) / 0.42) : 0;
    const to = shot.ball.clone().add(new Vector3(gx + hang * 0.35, gy + hang, gz));
    // A full one he meets low on the bat, not on his knees; a push the more so.
    if (how.clip === 'cover' && see.length === 'FULL') to.y += shot.how === 'BIG' ? 0.07 : 0.13;
    to.y = Math.min(1.3, to.y);
    grip.lerp(to, ease(near) * (1 - ease(clamp(on / 0.16))));
  }
  if (how.clip === 'push') {
    // For a bunt the hands were apart: here they are together, over the front knee.
    grip.add(palm(frame, 'R')).multiplyScalar(0.5);
    const done = ease(clamp(on / 0.3));
    if (kind === 'scoop') {
      grip.x = mix(grip.x, shot.ball.x - 0.12, 0.8 * near) - 0.05 * done;
      grip.y = mix(grip.y, shot.ball.y + 0.16, near) + 0.72 * done;
      grip.z = mix(grip.z, shot.ball.z + 0.56, 0.9 * near) + 0.02 * done;
    } else if (kind === 'reverse') {
      grip.x = mix(grip.x, shot.ball.x - 0.32, 0.8 * near) + 0.22 * done;
      grip.y = mix(grip.y, shot.ball.y + 0.2, near) + 0.4 * done;
      grip.z = mix(grip.z, shot.ball.z + 0.42, 0.8 * near);
    } else if (kind === 'flick') {
      grip.x = mix(grip.x, shot.ball.x - 0.1, 0.7 * near) - 0.2 * done;
      grip.z = mix(grip.z, shot.ball.z - 0.02, 0.85 * near);
      grip.y = Math.max(grip.y, shot.ball.y + 0.5) + 0.12 * done;
    } else if (kind === 'sweep') {
      grip.x = mix(grip.x, shot.ball.x - 0.5, 0.7 * near) - 0.18 * done;
      grip.y = mix(grip.y, shot.ball.y + 0.2, near) + 0.42 * done;
      grip.z = mix(grip.z, shot.ball.z + 0.2, 0.7 * near) + 0.15 * done;
    } else {
      grip.x = mix(grip.x, shot.ball.x - 0.08, 0.6 * near);
      // Over the ball, a little ahead of it: the bat straight, its face down.
      grip.z = mix(grip.z, shot.ball.z - 0.1, 0.85 * near);
      grip.y = Math.max(grip.y, shot.ball.y + 0.5);
    }
  }
  return { kind, clip: how.clip, frame, grip, dir };
}

function play(now: number, shot: Shot, see: Read): Move {
  if (now > shot.contact + HOLD_S) return watch(now, shot, see);
  const { how } = shot;
  if (how === 'LEAVE') return leave(now, shot, see);
  const { kind, clip: of, frame, grip, dir } = swing(now, { ...shot, how }, see);
  // Steered so that the middle of the blade is at the ball at that very moment (past it, when he misses). It
  // is the whole way that is moved over: the bat keeps its own pace through the ball.
  const w = Math.exp(-(((now - shot.contact) / 0.075) ** 2));
  if (w > 0.002) {
    const then = swing(shot.contact, { ...shot, how }, see);
    const to = shot.ball.clone();
    // Beaten: over the ball, or with a straight bat past its edge.
    if (!shot.hits && of === 'cover') to.x -= 0.14;
    else if (!shot.hits) to.y += 0.17;
    const line = to.clone().sub(then.grip);
    const reach = Math.min(0.68, Math.max(0.5, line.length()));
    line.normalize();
    grip.addScaledVector(to.addScaledVector(line, -reach).sub(then.grip), w);
    const turn = new Quaternion().setFromUnitVectors(then.dir, line);
    dir.applyQuaternion(new Quaternion().slerp(turn, w)).normalize();
  }
  leanTo(frame, { grip, dir });
  reachable(frame);
  // Blended in before the ball is there, or the bat would be late for it.
  const fade = Math.min(of === 'push' ? 0.12 : 0.08, (shot.contact - shot.pressed) * 0.7);
  return { state: kind, fade, frame, bat: { grip, dir } };
}

/** Ready for the ball: knees soft, weight on the balls of his feet, head over his toes. */
function ready(f: Frame): Frame {
  crouch(f, 0.045);
  return lean(f, 5, 0);
}

/** `now`, and when the bowler lets go and the ball is to be hit; null between balls. */
export function batterMove(
  now: number,
  ball: { release: number; press: number; arrive: number; see?: Read } | null,
  shot: Shot | null,
): Move {
  const see = ball?.see ?? STILL;
  if (shot && now >= shot.pressed) return play(now, shot, see);
  const lift = clip('lift');
  if (ball && now > ball.release - 0.3) {
    const up = clamp((now - ball.release + 0.3) / (ball.press - 0.05 - ball.release + 0.3));
    // Left alone: the bat comes down again behind the ball.
    const down = clamp((now - ball.arrive - 0.35) / 0.7);
    const at = lift.length * (ease(up) - 0.85 * ease(down));
    const frame = ready(place(lift.at(at), DRIVE_AT.x, 0, DRIVE_AT.z));
    // Back and across as the ball is let go: the back foot, then the front one.
    const go = (now - ball.release + 0.28) / 0.34;
    const across = clamp((now - ball.arrive - 0.7) / 0.5);
    if (go > 0 && across < 1) {
      const w = 1 - ease(across);
      const [r, l] = [clamp(go / 0.6), clamp((go - 0.4) / 0.6)];
      moveFoot(
        frame,
        'R',
        0.09 * ease(r) * w,
        0.045 * Math.sin(Math.PI * r) * w,
        0.07 * ease(r) * w,
      );
      moveFoot(frame, 'L', 0.06 * ease(l) * w, 0.035 * Math.sin(Math.PI * l) * w, 0);
      carryBody(frame, 0.07 * ease(clamp(go)) * w, 0, 0.03 * ease(clamp(go)) * w);
    }
    // He reads it out of the hand, and his feet are there as the ball reaches the line.
    const flight = ball.press - ball.release;
    const back = clamp((now - ball.arrive - 0.7) / 0.5);
    step(
      frame,
      see.x,
      see.z,
      back ? 1 - back : (now - ball.release - flight * 0.25) / (flight * 0.72),
    );
    return {
      state: 'lift',
      fade: 0.25,
      frame,
      bat: { grip: palm(frame, 'L'), dir: aimAt(LIFT_BAT, at) },
    };
  }
  const frame = ready(place(clip('stance').sway(now * 0.55), DRIVE_AT.x, 0, DRIVE_AT.z));
  const dir = aimAt(STANCE_BAT, 0);
  // He taps the bat now and then.
  const tap = Math.max(0, Math.sin(now * 5.2)) ** 3 * (Math.sin(now * 0.9) > 0.1 ? 1 : 0);
  dir.z += tap * 0.16;
  return {
    state: 'stance',
    fade: 0.45,
    frame,
    bat: { grip: palm(frame, 'L'), dir: dir.normalize() },
  };
}

/** A bat carried in the right hand: down when standing, along when running. */
function carry(frame: Frame, heading: number, running: boolean): Bat {
  const grip = palm(frame, 'R');
  const dir = running
    ? new Vector3(Math.sin(heading) * 0.8, -0.25, Math.cos(heading) * 0.8)
    : new Vector3(Math.sin(heading) * 0.32, -0.94, Math.cos(heading) * 0.32);
  return { grip, dir: dir.normalize(), one: true };
}

/** Between the wickets: where each begins and ends, beside the pitch. */
const ENDS = {
  striker: { from: { x: -0.5, z: 17.7 }, to: { x: -1.75, z: 0.2 } },
  partner: { from: { x: 1.35, z: -0.55 }, to: { x: 1.45, z: 17.6 } },
} as const;
const ENDS_LEFT = {
  striker: { from: ENDS.striker.from, to: { x: 1.75, z: 0.2 } },
  partner: { from: { x: -1.35, z: -0.55 }, to: { x: -1.45, z: 17.6 } },
} as const;
/** Seconds for one length, and for the turn. */
export const LENGTH_S = 2.75;
const TURN_S = 0.35;

/** Runs of 1 or 2; `since` seconds after the hit. Null: he is not running (yet). */
export function runnerMove(
  who: 'striker' | 'partner',
  now: number,
  since: number | null,
  runs: number,
  /** A left-arm bowler, or one from around the wicket, comes past on the other side: they keep away from him. */
  left = false,
): Move | null {
  const { from, to } = (left ? ENDS_LEFT : ENDS)[who];
  const go = since === null ? -1 : since - (who === 'striker' ? 0.42 : 0.25);
  if (runs < 1 || runs > 2 || go < 0) {
    if (who === 'striker') return null;
    // The partner waits in his ground, and backs up a step or two.
    const frame = place(centre(clip('stand').sway(now * 0.5)), from.x, 0, from.z, 0.1);
    return { state: 'stand', fade: 0.4, frame, bat: carry(frame, 0.1, false) };
  }
  const lap = Math.min(runs - 1, Math.floor(go / (LENGTH_S + TURN_S)));
  const u = go - lap * (LENGTH_S + TURN_S);
  const [a, b] = lap === 0 ? [from, to] : [to, { x: from.x * 1.6, z: from.z }];
  const heading = Math.atan2(b.x - a.x, b.z - a.z);
  const p = clamp(u / LENGTH_S);
  const share = ease(p) * 0.4 + p * 0.6;
  const [x, z] = [mix(a.x, b.x, share), mix(a.z, b.z, share)];
  if (p >= 1 && lap === runs - 1) {
    const frame = place(centre(clip('stand').sway(now * 0.5)), x, 0, z, heading);
    return { state: `home${lap}`, fade: 0.4, frame, bat: carry(frame, heading, false) };
  }
  const run = clip('run');
  // At full stretch: longer strides than the recording's.
  const round = (Math.hypot(b.x - a.x, b.z - a.z) * share) / (run.stride * 1.45);
  const frame = place(run.at(round * run.length, true), x, 0, z, heading);
  return { state: `run${lap}`, fade: 0.28, frame, bat: carry(frame, heading, true) };
}

// ---- What it means to them --------------------------------------------------------------------------------

/** Out: a look at the ground, and the long walk; `s` seconds since he knew. */
export function sadMove(
  now: number,
  s: number,
  see: Read = STILL,
  /** Where it was, if not at the crease. */
  at?: { x: number; z: number },
): Move {
  const c = clip('sad');
  const [x, z] = at ? [at.x, at.z] : [DRIVE_AT.x + see.x, DRIVE_AT.z + see.z * ALONG];
  const heading = 1.75;
  const far = Math.max(0, s - 0.5) * 1.05;
  const frame =
    s < 0.5
      ? place(centre(clip('stand').sway(now * 0.4)), x, 0, z, heading)
      : place(
          c.at(c.key + (far / c.stride) * c.length, true),
          x + Math.sin(heading) * far,
          0,
          z + Math.cos(heading) * far,
          heading,
        );
  return {
    state: s < 0.5 ? 'stunned' : 'sad',
    fade: 0.45,
    frame,
    bat: carry(frame, heading, false),
  };
}

/** To the pavilion and out of it (docs/adr/0106), on its own ground: x across, z out towards the middle. */
export const DECK = { high: 1.4, from: 0.2, foot: 2.6 } as const;
export const deckAt = (z: number) =>
  DECK.high * (1 - clamp((z - DECK.from) / (DECK.foot - DECK.from)));
/** When the new man starts out, and how long all of it takes: with one to come, and without. */
export const CHANGE = { next: 2.3, whole: 7.2, last: 4.2 } as const;
/** The man who is out goes up the steps, head down; the next one comes down them. `s`: seconds since the cut. */
export function changeMove(
  who: 'GONE' | 'NEXT',
  now: number,
  s: number,
): { move: Move; x: number; z: number } {
  const goes = who === 'GONE';
  const on = goes ? s : Math.max(0, s - CHANGE.next);
  const [pace, x] = goes ? [1.32, 0.62] : [1.72, -0.62];
  const z = goes ? Math.max(-3, 5.2 - pace * s) : -1.3 + pace * on;
  const heading = goes ? Math.PI : 0;
  const c = clip(goes ? 'sad' : 'walk');
  const moving = goes ? z > -3 : on > 0;
  const frame = moving
    ? centre(c.at(c.key + ((goes ? pace * s : pace * on) / (c.stride * 1.08)) * c.length, true))
    : centre(clip('stand').sway(now * 0.5));
  place(frame, x, deckAt(z), z, heading);
  // Up a stair the feet come a little higher.
  const bat = carry(frame, heading, false);
  if (!goes && moving) bat.dir.set(0.12, -0.9 + 0.25 * Math.sin(on * 5), 0.42).normalize();
  return { move: { state: `${who}${moving}`, fade: 0.3, frame, bat }, x, z };
}
/** In his chair, watching: forward or back in it, and clapping when there is something to clap. */
export function sitMove(now: number, no: number, claps: boolean): Frame {
  const f = new Float32Array(48);
  const k = Math.sin(now * 0.35 + no * 2.1);
  const over = [0.34, 0.05, 0.42, 0.16, 0.28][no % 5] ?? 0.2;
  const tilt = over + 0.05 * k;
  const put = (i: number, x: number, y: number, z: number) => setPoint(f, i, new Vector3(x, y, z));
  const up = (l: number, x: number, ahead = 0) =>
    [x, 0.53 + l * Math.cos(tilt), l * Math.sin(tilt) + ahead] as const;
  put(POINT.hips, 0, 0.53, 0);
  put(POINT.neck, ...up(0.6, 0));
  const wide = 0.12 + 0.05 * ((no * 7) % 3);
  for (const [s, hip, knee, ankle, toe, shoulder, elbow, wrist] of [
    [
      1,
      POINT.hipL,
      POINT.kneeL,
      POINT.ankleL,
      POINT.toeL,
      POINT.shoulderL,
      POINT.elbowL,
      POINT.wristL,
    ],
    [
      -1,
      POINT.hipR,
      POINT.kneeR,
      POINT.ankleR,
      POINT.toeR,
      POINT.shoulderR,
      POINT.elbowR,
      POINT.wristR,
    ],
  ] as const) {
    put(hip, 0.095 * s, 0.53, 0);
    put(knee, wide * s, 0.54, 0.43);
    const out = no % 2 ? 0.42 : 0.5;
    put(ankle, wide * s, 0.09, out);
    put(toe, (wide + 0.03) * s, 0.06, out + 0.15);
    put(shoulder, ...up(0.47, 0.185 * s));
    if (claps) {
      const beat = 0.03 + 0.07 * Math.abs(Math.sin(now * 7.5 + no));
      put(elbow, 0.25 * s, 0.84, 0.22 + tilt * 0.4);
      put(wrist, beat * s, 0.98, 0.4 + tilt * 0.4);
    } else {
      put(elbow, 0.23 * s, 0.78, 0.18 + tilt * 0.45);
      put(wrist, (wide - 0.05) * s, 0.62, 0.36);
    }
  }
  return f;
}

/** "How's that?": both arms up to the umpire, down in the knees; `s` seconds since the ball hit the pads. */
export function appealMove(now: number, s: number, x: number, z: number, no = 0): Move {
  const yaw = Math.atan2(UMPIRE.x - x, UMPIRE.z - z);
  const frame = centre(clip('ready').sway(now * 0.8 + no));
  const w = ease(clamp((s - no * 0.06) / 0.3));
  crouch(frame, 0.08 + 0.05 * Math.sin(now * 6 + no));
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const wave = 0.08 * Math.sin(now * 8 + no);
  arm(frame, 'L', w, v(0.42, 0.75, 0.55 + wave), v(0.18, 1, 0.25));
  arm(frame, 'R', w, v(-0.42, 0.75, 0.55 - wave), v(-0.18, 1, 0.25));
  return { state: 'appeal', fade: 0.22, frame: place(frame, x, 0, z, yaw) };
}

/** A six: the bat raised to the stands, `s` seconds since he began. */
export function raiseMove(now: number, s: number): Move {
  const frame = centre(clip('stand').sway(now * 0.5));
  const w = ease(clamp((s - 0.1) / 0.45));
  const wave = Math.sin(s * 5) * 0.12;
  arm(frame, 'R', w, new Vector3(-0.45, 0.9, 0.3), new Vector3(-0.15 + wave, 1, 0.15));
  // Round to one side of the ground and on to the other.
  const yaw = 2.2 + 0.5 * ease(clamp(s / 1.6));
  place(frame, DRIVE_AT.x, 0, DRIVE_AT.z, yaw);
  const down = carry(frame, yaw, false);
  const up = new Vector3(Math.sin(yaw) * 0.25 + wave, 1, Math.cos(yaw) * 0.25).normalize();
  down.dir.lerp(up, w).normalize();
  return { state: 'raise', fade: 0.4, frame, bat: down };
}

/** Where they come together after a wicket, and when the hands meet: seconds after the picture cuts there. */
export const JOY = { x: 0, z: 2.6 };
export const CLAP_S = 0.9;
/** The high five: the bowler and a team-mate, recorded together. */
export function fiveMove(who: 'A' | 'B', s: number): Move {
  const c = clip(who === 'A' ? 'fiveA' : 'fiveB');
  const frame = place(c.at(c.key + s - CLAP_S), JOY.x, 0, JOY.z, -Math.PI / 2);
  return { state: 'five', fade: 0.3, frame };
}
/** The others round them, clapping and jumping. */
export function roundMove(s: number, no: number): Move {
  const c = clip('cheer');
  const spot = [
    { x: -1.7, z: 4.3 },
    { x: 1.5, z: 4.6 },
    { x: 0.1, z: 5.3 },
  ][no % 3] ?? { x: 0, z: 5 };
  const yaw = Math.atan2(JOY.x - spot.x, JOY.z - spot.z);
  const at = (s * 1.05 + no * 1.3) % (c.length - 0.1);
  return {
    state: 'round',
    fade: 0.3,
    frame: place(centre(c.at(at)), spot.x, 0.6 * leap(s + no * 0.2), spot.z, yaw),
  };
}

// ---- The umpire -------------------------------------------------------------------------------------------

export const UMPIRE = { x: 1.05, z: -4.6 };
export type Signal = 'FOUR' | 'SIX' | 'OUT' | 'WIDE' | 'NO_BALL' | 'NOT_OUT';
/** An arm held out: straight, or with the forearm its own way. */
export function arm(f: Frame, side: 'L' | 'R', w: number, upper: Vector3, fore = upper) {
  const [s, e, h] =
    side === 'L'
      ? [POINT.shoulderL, POINT.elbowL, POINT.wristL]
      : [POINT.shoulderR, POINT.elbowR, POINT.wristR];
  const shoulder = point(f, s);
  const turn = (from: number, to: number, want: Vector3) =>
    point(f, to).sub(point(f, from)).normalize().lerp(want.clone().normalize(), w).normalize();
  const foreDir = turn(e, h, fore);
  const elbow = shoulder.clone().addScaledVector(turn(s, e, upper), 0.29);
  setPoint(f, e, elbow);
  setPoint(f, h, elbow.addScaledVector(foreDir, 0.26));
}
/** `s` seconds since he began to signal. */
export function umpireMove(now: number, signal: Signal | null, s: number): Move {
  const frame = place(centre(clip('stand').sway(now * 0.4)), UMPIRE.x, 0, UMPIRE.z);
  // Not out: he only shakes his head.
  if (!signal || s <= 0 || signal === 'NOT_OUT') return { state: 'stand', fade: 0.3, frame };
  const w = ease(clamp(s / 0.4));
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  if (signal === 'SIX') {
    arm(frame, 'L', w, v(0.24, 1, 0.12), v(0.04, 1, 0.05));
    arm(frame, 'R', w, v(-0.24, 1, 0.12), v(-0.04, 1, 0.05));
  } else if (signal === 'OUT') arm(frame, 'R', w, v(-0.3, 0.75, 0.6), v(0, 1, 0.12));
  else if (signal === 'WIDE') {
    arm(frame, 'L', w, v(1, 0.02, 0.05));
    arm(frame, 'R', w, v(-1, 0.02, 0.05));
  } else if (signal === 'NO_BALL') arm(frame, 'R', w, v(-1, 0.04, 0.05));
  else {
    // To and fro in front of the chest.
    const k = Math.sin(s * 6.5);
    arm(frame, 'R', w, v(-0.35 + 0.35 * k, -0.25, 0.8), v(0.15 + 0.85 * k, 0.05, 0.6));
  }
  return { state: signal, fade: 0.2, frame };
}

// ---- The bowler -------------------------------------------------------------------------------------------

export const BOWLER_X = -0.62;
/** So far to the other side when he comes from around the wicket. */
export const ROUND_X = 1.28;
/** The delivery begins this long before the ball leaves his hand: as he leaps into it. */
const BOUND = clip('over').key;
/** Metres a second as he comes to the crease: a fast bowler's. */
const RUN_SPEED = 5.9;
/** Where the hips are at the release, so that the front foot lands on the crease. */
const RELEASE_Z = -0.42;
/** So far too far he comes for a no-ball: his heel is down beyond the crease too. */
export const OVERSTEP = 0.3;
/** His front foot is down this long before the ball goes, seconds. */
export const PLANTED = 0.08;
const bowlRoot = (() => {
  const start = clip('over').at(0);
  return { startZ: RELEASE_Z + (start[2] ?? 0), startX: start[0] ?? 0 };
})();
const RUN_FROM = -14.2;
/** A spinner: a few steps, and all of it slower. */
const STROLL_FROM = -7;
const SPIN_PACE = 0.86;

const DEG = Math.PI / 180;
/** The last stride: long, over a front leg that stays firm, the trunk going over it to the left. */
function deliverOver(f: Frame, t: number, how: { knee: number; left: number; on: number }) {
  const w = ease(clamp((t + 0.2) / 0.18)) * (1 - ease(clamp((t - 0.08) / 0.3)));
  lean(f, how.left * w, how.on * w);
  brace(f, 'L', how.knee, ease(clamp((t + 0.2) / 0.12)) * (1 - ease(clamp((t - 0.06) / 0.3))));
  reachable(f);
}
const FAST = { knee: 164, left: 12, on: 6 } as const;
const SPINNER = { knee: 160, left: 5, on: 2 } as const;
/** The bowling arm, straight all the way over: turned about the shoulder, laid over the recording. */
function straightArm(f: Frame, t: number) {
  const w = ease(clamp((t + 0.27) / 0.1)) * (1 - ease(clamp((t - 0.06) / 0.17)));
  if (w <= 0) return;
  // From behind him at the height of the shoulder, faster and faster, to the top.
  const a =
    t < 0 ? mix(-112, 4, clamp((t + 0.24) / 0.24) ** 1.7) * DEG : mix(4, 130, clamp(t / 0.2)) * DEG;
  const s = point(f, POINT.shoulderR);
  const dir = new Vector3(
    -0.1 - 0.12 * Math.sin(Math.abs(a)),
    Math.cos(a),
    Math.sin(a),
  ).normalize();
  for (const [i, l] of [
    [POINT.elbowR, 0.29],
    [POINT.wristR, 0.55],
  ] as const) {
    const p = point(f, i);
    // Swung round, not pulled straight through the body.
    const own = p.clone().sub(s).normalize().lerp(dir, w).normalize();
    setPoint(f, i, s.clone().addScaledVector(own, l));
  }
}

/** The other way round, across the middle of the pitch: left hand for right. */
export function mirror(f: Frame): Frame {
  const out = Float32Array.from(f);
  for (let i = 0; i < 16; i++) {
    const right = i % 2 === (i < POINT.neck ? 0 : 1);
    const from = i === POINT.hips || i === POINT.neck ? i : right ? i - 1 : i + 1;
    out[i * 3] = -(f[from * 3] ?? 0);
    out[i * 3 + 1] = f[from * 3 + 1] ?? 0;
    out[i * 3 + 2] = f[from * 3 + 2] ?? 0;
  }
  return out;
}

/** A left-handed batter: the right-hander's movement in the mirror, bat and all. */
export const leftHanded = (m: Move): Move => ({
  ...m,
  frame: mirror(m.frame),
  ...(m.bat
    ? {
        bat: {
          ...m.bat,
          left: true,
          grip: m.bat.grip.clone().setX(-m.bat.grip.x),
          dir: m.bat.dir.clone().setX(-m.bat.dir.x),
        },
      }
    : {}),
});

/** `t` seconds from the release: negative before it, null while he waits; `runS` the length of the run-up. */
export function bowlerMove(
  now: number,
  t: number | null,
  runS: number,
  out: number | null,
  /** A throw to him: when it comes, and from which way. */
  gets: { at: number; yaw: number } | null = null,
  spin = false,
  left = false,
  /** From around the wicket: past the other side of the stumps. */
  round = false,
): Move {
  if (left) {
    const m = bowlerMove(
      now,
      t,
      runS,
      out,
      gets && { ...gets, yaw: -gets.yaw },
      spin,
      false,
      round,
    );
    return { ...m, frame: mirror(m.frame) };
  }
  if (round) {
    const m = bowlerMove(now, t, runS, out, gets, spin);
    // The same movement beside it, and then off the pitch to his own side.
    const off =
      m.state === 'bowl' || m.state === 'watch'
        ? slows(t ?? 0)
        : m.state === 'cheer'
          ? slows(1.4)
          : m.state === 'catch'
            ? RESTS
            : 0;
    const by = ROUND_X + off * 0.9;
    for (let i = 0; i < m.frame.length; i += 3) m.frame[i] = (m.frame[i] ?? 0) + by;
    return { ...m, state: `${m.state} round` };
  }
  if (spin && t !== null && t > -runS && t < 0.75) return spinMove(t);
  const markZ = spin ? STROLL_FROM : RUN_FROM;
  const run = clip('run');
  const deliver = clip('over');
  if (t === null || t < -runS) {
    const frame = place(centre(clip('wait').sway(now * 0.5)), BOWLER_X, 0, markZ);
    return { state: 'wait', fade: 0.4, frame };
  }
  if (t < -BOUND) {
    // He speeds up to his pace; the feet go by the ground covered, so they never slide.
    const left = -BOUND - t;
    const whole = runS - BOUND;
    const gone = clamp(1 - left / whole);
    const far = bowlRoot.startZ - RUN_FROM;
    const slow = Math.min(1, far / (RUN_SPEED * whole));
    const share = slow >= 1 ? gone : gone ** (1 + (1 - slow));
    const z = RUN_FROM + far * share;
    // The left foot pushes off as the leap begins.
    const round = (z - bowlRoot.startZ) / (run.stride * 1.12) + 0.5;
    // Longer strides the faster he goes.
    const frame = place(
      run.at(run.key + round * run.length, true),
      BOWLER_X + bowlRoot.startX,
      0,
      z,
    );
    return { state: 'run', fade: 0.3, frame };
  }
  if (out !== null && out > 0.15) {
    const { x, z } = after(1.4);
    const frame = place(centre(clip('cheer').at(Math.min(4.5, out - 0.15))), x, leap(out), z);
    return { state: 'cheer', fade: 0.25, frame };
  }
  if (t < 0.52) {
    const frame = deliver.at(deliver.key + t);
    const { x, z } = after(t);
    place(frame, x, 0, z);
    deliverOver(frame, t, FAST);
    straightArm(frame, t);
    return { state: 'bowl', fade: 0.16, frame };
  }
  if (gets && now > gets.at - 0.35) {
    const c = clip('catch');
    const frame = place(
      centre(c.at(c.key + Math.min(0.45, now - gets.at))),
      BASE.x,
      0,
      BASE.z,
      gets.yaw,
    );
    return { state: 'catch', fade: 0.3, frame };
  }
  // He slows down off the pitch and watches.
  const { x, z } = after(t);
  const frame = place(centre(clip('ready').sway(now * 0.5)), x - 0.05, 0, z + 0.45, 0);
  return { state: 'watch', fade: 0.55, frame };
}
/** The spinner's stroll, his turn at the crease and the arm coming over slowly. */
function spinMove(t: number): Move {
  const c = clip('over');
  const begins = -BOUND / SPIN_PACE;
  if (t < begins) {
    const walk = clip('walk');
    const far = bowlRoot.startZ - STROLL_FROM;
    // About 2.5 metres a second; he waits until it is time.
    const whole = 1.5;
    const gone = clamp(1 - (begins - t) / whole);
    const z = STROLL_FROM + far * gone ** 1.35;
    if (gone <= 0)
      return {
        state: 'wait',
        fade: 0.4,
        frame: place(centre(clip('wait').sway(t * 0.5 + 9)), BOWLER_X, 0, STROLL_FROM),
      };
    const round = (z - bowlRoot.startZ) / (walk.stride * 1.12) + 0.5;
    const x = BOWLER_X + bowlRoot.startX;
    return {
      state: 'stroll',
      fade: 0.35,
      frame: place(walk.at(walk.key + round * walk.length, true), x, 0, z),
    };
  }
  const slow = t * SPIN_PACE;
  const frame = c.at(c.key + slow);
  const { x, z } = after(Math.min(slow, 0.1));
  // Half the leap: he has no run to take it from.
  const low = Math.min(frame[POINT.ankleL * 3 + 1] ?? 0, frame[POINT.ankleR * 3 + 1] ?? 0) - 0.1;
  place(frame, x, -0.55 * Math.max(0, low), z + Math.max(0, slow - 0.1) * 0.35);
  // Side on, his shoulder to the batter, and then all the way round on his front foot.
  twist(
    frame,
    -0.3 * ease(clamp((slow + BOUND) / 0.2)) * (1 - ease(clamp((slow + 0.2) / 0.18))) +
      0.35 * ease(clamp((slow + 0.12) / 0.12)) * (1 - ease(clamp((slow - 0.1) / 0.25))),
  );
  deliverOver(frame, slow, SPINNER);
  straightArm(frame, slow);
  return { state: 'spin', fade: 0.18, frame };
}
/** Where he has come to rest by then. */
const BASE = { x: -1.08, z: 0.9 };
/** The bowler's hands as he takes a throw. */
export const thrownTo = (yaw: number, left = false, round = false) => {
  const h = hands('CATCH', baseX(false, round), BASE.z, left ? -yaw : yaw);
  return left ? h.setX(-h.x) : h;
};
export const BOWLER_BASE = BASE;
/** Across: with this arm, from this side of the stumps. */
export const baseX = (left: boolean, round: boolean): number =>
  (left ? -1 : 1) * (BASE.x + (round ? ROUND_X + RESTS * 0.9 : 0));
/** The delivery's place: the pace of the run dies away. */
const RESTS = 0.7;
const slows = (t: number) => (t > 0.1 ? RESTS * (1 - Math.exp(-(t - 0.1) * 1.6)) : 0);
function after(t: number) {
  const on = slows(t);
  return { x: BOWLER_X - on * 0.45, z: RELEASE_Z + on };
}
/** Off the ground for joy, twice. */
const leap = (s: number) => (s < 1.3 ? 0.32 * Math.max(0, Math.sin(s * Math.PI * 1.55)) : 0);

/** Where the ball leaves his hand. */
export const RELEASE = palm(bowlerMove(0, 0, 2, null).frame, 'R');
export const SPIN_RELEASE = palm(bowlerMove(0, 0, 2, null, null, true).frame, 'R');

// ---- The field -------------------------------------------------------------------------------------------

export interface Errand {
  kind: 'CATCH' | 'GATHER' | 'CHASE';
  from: { x: number; z: number };
  to: { x: number; z: number };
  /** When he sets off, and when the ball is his (or gone). */
  start: number;
  arrive: number;
  /** Full length for it, and over and up again. */
  dive?: boolean;
  /** When he lets go of his throw, if he throws. */
  back?: number;
}
/** From having the ball to letting it go again. */
export const THROW_S = 0.95;
const PICK = 2.1;
const CATCH_LEAD = 0.3;
/** Seconds from standing over the ball to having it. */
const PICK_LEAD = 0.42;

/** The pick-up: down at the knees to the grass, feet where they are; the recording's own floor was higher. */
function pickup(s: number): Frame {
  const c = clip('pickup');
  return crouch(centre(c.at(s)), 0.31 * Math.exp(-(((s - c.key) / 0.5) ** 2)));
}

/** Where his hands are when he takes the ball, seen from where he stands and faces. */
export function hands(kind: 'CATCH' | 'GATHER', x: number, z: number, yaw: number): Vector3 {
  const c = clip(kind === 'CATCH' ? 'catch' : 'pickup');
  const f = place(kind === 'CATCH' ? centre(c.at(c.key)) : pickup(c.key), x, 0, z, yaw);
  return palm(f, 'L').add(palm(f, 'R')).multiplyScalar(0.5);
}

/** The dive, the ball his at `arrive`, his hips then at `to`; it goes on into a roll and up. */
function diveAt(job: Errand, now: number): Frame {
  const c = clip('dive');
  const heading = Math.atan2(job.to.x - job.from.x, job.to.z - job.from.z);
  return place(c.at(c.key + now - job.arrive), job.to.x, 0, job.to.z, heading);
}
/** Where the ball is as a dive reaches it. */
export const dived = (job: Errand) => holding(diveAt(job, job.arrive));

export function fielderMove(
  now: number,
  man: { home: { x: number; z: number }; no: number },
  yaw: number,
  errand: Errand | null,
  /** Seconds since a wicket was known; null: none. */
  out: number | null,
  /** When the ball is let go; null between balls. */
  release: number | null = null,
): Move {
  const { home, no } = man;
  let { x, z } = home;
  if (errand && now >= errand.start) {
    const { from, start, arrive, kind } = errand;
    let { to } = errand;
    const flat = clip('dive');
    const up = errand.dive ? arrive + flat.length - flat.key : 0;
    if (errand.dive) {
      if (now > arrive - flat.key && now < up)
        return { state: 'dive', fade: 0.14, frame: diveAt(errand, now) };
      // He runs to where the dive begins; afterwards he is where it ended.
      const f = diveAt(errand, now < arrive ? arrive - flat.key : up);
      to = { x: f[0] ?? 0, z: f[2] ?? 0 };
    }
    const lead = errand.dive
      ? flat.key
      : kind === 'CATCH'
        ? CATCH_LEAD
        : kind === 'GATHER'
          ? PICK_LEAD
          : 0;
    const there = Math.max(start + 0.05, arrive - lead);
    const far = Math.hypot(to.x - from.x, to.z - from.z);
    const heading = Math.atan2(to.x - from.x, to.z - from.z);
    const p = errand.dive && now >= up ? 1 : clamp((now - start) / (there - start));
    // Quick off the mark, a little slower at the end.
    const share = p < 1 ? ease(p) * 0.55 + p * 0.45 : 1;
    x = mix(from.x, to.x, share);
    z = mix(from.z, to.z, share);
    if (p < 1 && far > 0.4) {
      const run = clip('run');
      return {
        state: 'run',
        fade: 0.16,
        frame: place(run.at((far * share * run.length) / run.stride + no, true), x, 0, z, heading),
      };
    }
    if (kind === 'CATCH' && !errand.dive && !(out !== null && out > 0.25)) {
      const c = clip('catch');
      const s = c.key + Math.max(-c.key, now - arrive);
      return { state: 'catch', fade: 0.16, frame: place(centre(c.at(s)), x, 0, z, yaw) };
    }
    if (errand.back !== undefined && now > errand.back - 0.45) {
      // The delivery stride makes a good throw, with the arm as it was recorded.
      const c = clip('bowl');
      // The arm is out straight as the ball goes, and he throws over a firm front leg.
      const t = now - errand.back;
      const frame = centre(c.at(Math.min(c.length, c.key + t + 0.072)));
      brace(frame, 'L', 156, ease(clamp((t + 0.24) / 0.14)) * (1 - ease(clamp((t - 0.08) / 0.3))));
      return { state: 'throw', fade: 0.18, frame: place(reachable(frame), x, 0, z, yaw) };
    }
    if (kind === 'GATHER' && !errand.dive) {
      const c = clip('pickup');
      const s = c.key + (now - arrive) * PICK;
      return { state: 'pickup', fade: 0.2, frame: place(pickup(s), x, 0, z, yaw) };
    }
  }
  if (out !== null && out > 0.25 + (no % 4) * 0.09) {
    const s = out - 0.25 - (no % 4) * 0.09;
    const c = clip('cheer');
    return {
      state: 'cheer',
      fade: 0.25,
      frame: place(centre(c.at(((s + no * 0.37) % (c.length - 0.1)) + 0)), x, leap(s), z, yaw),
    };
  }
  // With the bowler he walks in, and is down and still as the ball is let go.
  const left = release === null ? WALK_S + 1 : release - 0.12 - now;
  if (!errand && left > 0) {
    const share = clamp(left / WALK_S);
    const back = WALK_IN * share;
    const [fx, fz] = [x - Math.sin(yaw) * back, z - Math.cos(yaw) * back];
    if (left < WALK_S) {
      const walk = clip('walk');
      return {
        state: 'walkin',
        fade: 0.4,
        frame: place(
          walk.at((-back / walk.stride + no * 0.37) * walk.length, true),
          fx,
          0,
          fz,
          yaw,
        ),
      };
    }
    return {
      state: 'stand',
      fade: 0.5,
      frame: place(centre(clip('stand').sway(now * 0.4 + no * 1.3)), fx, 0, fz, yaw),
    };
  }
  return {
    state: 'ready',
    fade: 0.3,
    frame: place(centre(clip('ready').sway(now * 0.45 + no * 0.7)), x, 0, z, yaw),
  };
}
/** How far the fielders walk in as the bowler runs up, and for how long. */
export const WALK_IN = 2.6;
const WALK_S = 1.9;

// ---- The wicketkeeper -------------------------------------------------------------------------------------

export interface Take {
  /** When the ball is in his gloves, and how far across and how high. */
  at: number;
  x: number;
  y: number;
}
/** How far in front of his hips he takes it. */
const REACH = 0.44;
/** Both hands to a place, by the shortest way: `w` 0 to 1. */
function reachFor(f: Frame, to: Vector3, w: number) {
  for (const [s, e, h, side] of [
    [POINT.shoulderL, POINT.elbowL, POINT.wristL, 1],
    [POINT.shoulderR, POINT.elbowR, POINT.wristR, -1],
  ] as const) {
    const shoulder = point(f, s);
    const across = point(f, POINT.shoulderL).sub(point(f, POINT.shoulderR)).normalize();
    const goal = to.clone().addScaledVector(across, 0.05 * side);
    // The palm is there; the wrist a little before it.
    goal.addScaledVector(goal.clone().sub(shoulder).normalize(), -PALM);
    const wrist = point(f, h).lerp(goal, w);
    const d = wrist.clone().sub(shoulder);
    const l = Math.min(0.54, Math.max(0.12, d.length()));
    d.normalize();
    const along = (0.29 ** 2 - 0.26 ** 2 + l * l) / (2 * l);
    const bend = point(f, e)
      .sub(shoulder)
      .addScaledVector(across, 0.12 * side);
    bend.y -= 0.1;
    bend.addScaledVector(d, -bend.dot(d)).normalize();
    setPoint(
      f,
      e,
      shoulder
        .clone()
        .addScaledVector(d, along)
        .addScaledVector(bend, Math.sqrt(Math.max(0, 0.29 ** 2 - along * along))),
    );
    setPoint(f, h, shoulder.addScaledVector(d, l));
  }
}
/** Up from his crouch as the ball is bowled, across to it, and the take. */
export function keeperMove(
  now: number,
  home: { x: number; z: number },
  /** When the ball is let go; null between balls. */
  release: number | null,
  take: Take | null,
  out: number | null,
): Move {
  const yaw = Math.PI;
  const up = release === null ? 0 : ease(clamp((now - release + 0.1) / 0.45));
  if (out !== null && out > 0.12) {
    // The appeal, and then the joy: he starts at once.
    const c = clip('cheer');
    const s = Math.min(c.length, out - 0.12);
    const x = take ? take.x : home.x;
    return {
      state: 'cheer',
      fade: 0.2,
      frame: place(centre(c.at(s)), x, leap(s), home.z - Math.min(0.7, s * 0.9), yaw),
    };
  }
  // Low until the ball is let go, then up with it, his hands together in front.
  const u = take ? clamp((now - take.at + 0.55) / 0.42) : 0;
  const x = mix(home.x, take?.x ?? home.x, ease(u));
  const low = take ? Math.max(0, Math.min(0.2, 0.95 - take.y)) : 0;
  const frame = crouch(centre(clip('ready').sway(now * 0.4)), mix(0.3, low, up));
  // Up on his legs for a ball at the waist, down for a low one.
  if (take) brace(frame, 'L', 138, ease(u) * clamp((take.y - 0.65) / 0.3));
  place(frame, x, 0, home.z, yaw);
  if (take) {
    // Across in two steps, the near foot first; nothing slides.
    const far = take.x - home.x;
    // He faces the bowler: his right hand is on the side of +x.
    const [first, second] = far > 0 ? (['R', 'L'] as const) : (['L', 'R'] as const);
    for (const [side, v] of [
      [first, clamp(u / 0.5)],
      [second, clamp((u - 0.5) / 0.5)],
    ] as const)
      moveFoot(
        frame,
        side,
        far * (ease(v) - ease(u)),
        Math.sin(Math.PI * v) * Math.min(0.09, Math.abs(far) * 0.2),
        0,
      );
    reachable(frame);
  }
  const chest = new Vector3(x, (frame[1] ?? 0.8) + 0.05, home.z - 0.34);
  if (take) {
    // To the ball, and then in towards the body with it: he gives.
    const give = ease(clamp((now - take.at) / 0.3));
    chest.lerp(gloves(home, take), ease(u)).lerp(new Vector3(x, 0.98, home.z - 0.3), give);
  }
  reachFor(frame, chest, 0.35 + 0.65 * up);
  const state = take && now > take.at + 0.6 ? 'taken' : 'keep';
  return { state, fade: 0.4, frame };
}
/** Where the ball ends in his gloves. */
export const gloves = (home: { z: number }, take: Take) =>
  new Vector3(take.x, take.y, home.z - REACH);
