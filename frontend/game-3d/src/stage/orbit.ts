// The 360 degree replay and the player's own look around (docs/adr/0093). Pure: times in milliseconds,
// places in metres.
import type { Vector3 } from 'three';

/** A replay: up to a moment slowly, that moment almost still while the camera goes round, and on. */
export interface Replay {
  /** When it is shown, on the real clock. */
  begins: number;
  /** The moment worth seeing. */
  moment: number;
  pivot: 'batter' | 'stumps' | 'man' | 'keeper' | 'bowler' | 'crease' | 'foot';
}
const BEFORE = 260;
const SLOW = 0.45;
const STILL = 0.03;
const HOLD_MS = 1800;
const PART_MS = BEFORE / SLOW;
export const REPLAY_MS = 2 * PART_MS + HOLD_MS;

/** The match's time that the replay shows at a real time, and how far round it is, 0 to 1; null: not on. */
export function replayAt(r: Replay, real: number): { time: number; round: number } | null {
  const u = real - r.begins;
  if (u < 0 || u >= REPLAY_MS) return null;
  const k = Math.min(1, Math.max(0, (u - PART_MS * 0.5) / (REPLAY_MS - PART_MS)));
  const round = k * k * (3 - 2 * k);
  if (u < PART_MS) return { time: r.moment - BEFORE + u * SLOW, round };
  const held = Math.min(HOLD_MS, u - PART_MS);
  const rest = Math.max(0, u - PART_MS - HOLD_MS);
  return { time: r.moment + held * STILL + rest * SLOW, round };
}

/** The player's own turn of the camera: dragged, zoomed, and given back. */
export class LookAround {
  private yaw = 0;
  private pitch = 0;
  private near = 1;
  private readonly want = { yaw: 0, pitch: 0, near: 1 };

  turn(yaw: number, pitch: number) {
    this.want.yaw += yaw;
    this.want.pitch = Math.min(1.25, Math.max(-0.5, this.want.pitch + pitch));
  }
  zoom(by: number) {
    this.want.near = Math.min(2.2, Math.max(0.45, this.want.near * by));
  }
  /** Back to the game's own camera, by the shorter way round. */
  reset() {
    const turns = Math.PI * 2 * Math.round(this.yaw / (Math.PI * 2));
    this.yaw -= turns;
    Object.assign(this.want, { yaw: 0, pitch: 0, near: 1 });
  }
  /** Moves the camera about `pivot`; `eye` and `look` are changed in place. `dt` in seconds. */
  apply(eye: Vector3, look: Vector3, pivot: Vector3, dt: number) {
    const f = 1 - Math.exp(-dt * 12);
    this.yaw += (this.want.yaw - this.yaw) * f;
    this.pitch += (this.want.pitch - this.pitch) * f;
    this.near += (this.want.near - this.near) * f;
    const much = Math.abs(this.yaw) + Math.abs(this.pitch) + Math.abs(this.near - 1);
    if (much < 0.002) return;
    // From the game's own picture to one with the player in its middle.
    const w = Math.min(1, much * 2.5);
    const arm = eye.clone().sub(pivot);
    const far = arm.length() * this.near;
    const up = Math.asin(Math.max(-1, Math.min(1, arm.y / Math.max(0.01, arm.length()))));
    const high = Math.min(1.35, Math.max(-0.2, up + this.pitch));
    const round = Math.atan2(arm.x, arm.z) + this.yaw;
    eye.set(
      pivot.x + Math.sin(round) * Math.cos(high) * far,
      // Never under the grass.
      Math.max(0.3, pivot.y + Math.sin(high) * far),
      pivot.z + Math.cos(round) * Math.cos(high) * far,
    );
    look.lerp(pivot, w);
  }
}
