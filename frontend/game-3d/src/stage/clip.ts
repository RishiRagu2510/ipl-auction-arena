// Playing recorded movements (docs/adr/0089): a frame at any moment, put somewhere on the ground, and one
// movement melting into the next. A frame is 16 points of the body, x y z in metres.
import { Quaternion, Vector3 } from 'three';
import { CLIP_DATA } from './clips';

export const POINT = {
  hips: 0,
  hipL: 1,
  hipR: 2,
  kneeL: 3,
  kneeR: 4,
  ankleL: 5,
  ankleR: 6,
  toeL: 7,
  toeR: 8,
  neck: 9,
  shoulderL: 10,
  shoulderR: 11,
  elbowL: 12,
  elbowR: 13,
  wristL: 14,
  wristR: 15,
} as const;
export const SIZE = 48;
export type Frame = Float32Array;
export type ClipName = keyof typeof CLIP_DATA;

export const point = (f: Frame, i: number, out = new Vector3()) =>
  out.set(f[i * 3] ?? 0, f[i * 3 + 1] ?? 0, f[i * 3 + 2] ?? 0);
export const setPoint = (f: Frame, i: number, v: Vector3) => {
  f[i * 3] = v.x;
  f[i * 3 + 1] = v.y;
  f[i * 3 + 2] = v.z;
};

export class Clip {
  readonly fps: number;
  /** Seconds. */
  readonly length: number;
  /** The moment that matters: bat on ball, the release, the catch. */
  readonly key: number;
  /** Metres one round covers, for the run. */
  readonly stride: number;
  private readonly data: Int16Array;
  private readonly frames: number;

  constructor(name: ClipName) {
    const c = CLIP_DATA[name];
    const raw = atob(c.data);
    const bytes = Uint8Array.from(raw, (x) => x.charCodeAt(0));
    this.data = new Int16Array(bytes.buffer);
    this.frames = c.frames;
    this.fps = c.fps;
    this.key = c.key;
    this.stride = c.stride;
    this.length = (c.frames - 1) / c.fps;
  }

  /** The body `s` seconds in; held at both ends, or round and round. */
  at(s: number, round = false): Frame {
    const last = this.frames - 1;
    let f = s * this.fps;
    f = round ? ((f % last) + last) % last : Math.min(last, Math.max(0, f));
    const i = Math.min(last - 1, Math.floor(f));
    const t = f - i;
    const out = new Float32Array(SIZE);
    for (let k = 0; k < SIZE; k++) {
      const a = this.data[i * SIZE + k] ?? 0;
      out[k] = (a + ((this.data[(i + 1) * SIZE + k] ?? 0) - a) * t) / 1000;
    }
    return out;
  }
  /** To and fro, slowing at the turns: for standing and waiting. */
  sway(s: number): Frame {
    return this.at(((1 - Math.cos((s / this.length) * Math.PI)) / 2) * this.length);
  }
}

/** Moves a frame: turned about its origin, then carried. */
export function place(f: Frame, x: number, y: number, z: number, yaw = 0): Frame {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  for (let i = 0; i < SIZE; i += 3) {
    const [px, pz] = [f[i] ?? 0, f[i + 2] ?? 0];
    f[i] = px * c + pz * s + x;
    f[i + 1] = (f[i + 1] ?? 0) + y;
    f[i + 2] = pz * c - px * s + z;
  }
  return f;
}

/** Puts the hips over the spot, whatever the recording's own wandering. */
export function centre(f: Frame): Frame {
  const [x, z] = [f[0] ?? 0, f[2] ?? 0];
  return place(f, -x, 0, -z);
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** One movement melts into the next: the body keeps going from how it was. */
export class Melt {
  private state = '';
  private readonly last = new Float32Array(SIZE);
  private readonly from = new Float32Array(SIZE);
  private readonly jump = [0, 0, 0];
  private began = 0;
  private fade = 0;
  private fresh = true;

  /** Forget how he stood: the next frame is a cut. */
  cut() {
    this.fresh = true;
  }

  /** `now` and `fade` in seconds; `fade` counts when `state` is new. */
  step(state: string, f: Frame, now: number, fade: number): Frame {
    if (this.fresh) {
      this.fresh = false;
      this.fade = 0;
    } else if (state !== this.state) {
      this.from.set(this.last);
      for (const k of [0, 1, 2]) this.jump[k] = (this.last[k] ?? 0) - (f[k] ?? 0);
      this.began = now;
      this.fade = fade;
    }
    this.state = state;
    const t = this.fade > 0 ? (now - this.began) / this.fade : 1;
    if (t < 1) {
      const w = ease(Math.max(0, t));
      const hips = [0, 1, 2].map((k) => f[k] ?? 0);
      for (let i = SIZE - 1; i >= 0; i--) {
        const k = i % 3;
        const own = (f[i] ?? 0) - (hips[k] ?? 0);
        const was = (this.from[i] ?? 0) - (this.from[k] ?? 0);
        f[i] = (hips[k] ?? 0) + (this.jump[k] ?? 0) * (1 - w) + was + (own - was) * w;
      }
    }
    this.last.set(f);
    return f;
  }
}

/** The bat between two movements: it goes on from where it was, as the body does. */
export class BatMelt {
  private state = '';
  private began = 0;
  private fade = 0;
  private readonly last = { grip: new Vector3(), dir: new Vector3(0, -1, 0) };
  private readonly from = { grip: new Vector3(), dir: new Vector3(0, -1, 0) };
  private fresh = true;
  cut() {
    this.fresh = true;
  }
  step<B extends { grip: Vector3; dir: Vector3 }>(
    state: string,
    bat: B,
    now: number,
    fade: number,
  ) {
    if (this.fresh) {
      this.fresh = false;
      this.fade = 0;
    } else if (state !== this.state) {
      this.from.grip.copy(this.last.grip);
      this.from.dir.copy(this.last.dir);
      this.began = now;
      this.fade = fade;
    }
    this.state = state;
    const t = this.fade > 0 ? (now - this.began) / this.fade : 1;
    const out = { ...bat, grip: bat.grip.clone(), dir: bat.dir.clone() };
    if (t < 1) {
      const w = ease(Math.max(0, t));
      out.grip.lerpVectors(this.from.grip, bat.grip, w);
      const q = new Quaternion().setFromUnitVectors(this.from.dir, bat.dir);
      out.dir.copy(this.from.dir).applyQuaternion(new Quaternion().slerp(q, w));
    }
    this.last.grip.copy(out.grip);
    this.last.dir.copy(out.dir);
    return out;
  }
}

/**
 * Directions at moments, on a smooth way through them: it does not slow down at each, so that a bat flows
 * from the lift through the ball into the finish.
 */
export function aimAt(
  keys: readonly (readonly [number, number, number, number])[],
  t: number,
  out = new Vector3(),
): Vector3 {
  const last = keys.length - 1;
  const at = (i: number) => {
    const k = keys[Math.min(last, Math.max(0, i))] as (typeof keys)[number];
    return { t: k[0], v: new Vector3(k[1], k[2], k[3]).normalize() };
  };
  const next = keys.findIndex((k) => k[0] > t);
  if (next === 0) return out.copy(at(0).v);
  if (next < 0) return out.copy(at(last).v);
  const [a, b] = [at(next - 1), at(next)];
  const [before, after] = [at(next - 2), at(next + 1)];
  const long = b.t - a.t;
  const u = (t - a.t) / long;
  // At rest at both ends of it; between, at the pace from the one before to the one after.
  const pace = (p: typeof a, q: typeof a, rests: boolean) =>
    rests
      ? new Vector3()
      : q.v
          .clone()
          .sub(p.v)
          .multiplyScalar(long / (q.t - p.t));
  const [from, to] = [pace(before, b, next === 1), pace(a, after, next === last)];
  const [u2, u3] = [u * u, u * u * u];
  return out
    .copy(a.v)
    .multiplyScalar(2 * u3 - 3 * u2 + 1)
    .addScaledVector(from, u3 - 2 * u2 + u)
    .addScaledVector(b.v, 3 * u2 - 2 * u3)
    .addScaledVector(to, u3 - u2)
    .normalize();
}
