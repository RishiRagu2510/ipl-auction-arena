// The third umpire's picture (docs/adr/0106): the ball's own way, and where it would have gone on. Three steps,
// each told as it is shown: where it pitched, where it hit him, and whether it goes on to hit the stumps.
import { CONTACT_Z, STUMPS_Z } from '@arena/cricket-physics';
import {
  CatmullRomCurve3,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';

/** Seconds: it pitches, it hits him, it is at the stumps, and the end of it. */
export const TRACK = { pitched: 1.7, impact: 3, stumps: 4.6, end: 6.6 } as const;

/** 0 to 1 along the ball's way until it hits him, and 0 to 1 on from there; and how many steps are told. */
export function trackAt(s: number, low: number): { flown: number; on: number; told: number } {
  const u = (a: number, b: number) => Math.min(1, Math.max(0, (s - a) / (b - a)));
  const flown =
    s < TRACK.pitched - 0.4
      ? low * u(0.3, TRACK.pitched - 0.4)
      : low + (1 - low) * u(TRACK.pitched + 0.25, TRACK.impact - 0.35);
  return {
    flown,
    on: u(TRACK.impact + 0.4, TRACK.stumps - 0.25),
    told: s < TRACK.pitched ? 0 : s < TRACK.impact ? 1 : s < TRACK.stumps ? 2 : 3,
  };
}

export class Tracking {
  readonly group = new Group();
  private readonly flown: Mesh;
  private readonly on: Mesh;
  private readonly ball: Mesh;
  private readonly bounce: Mesh;
  private readonly hit: Mesh;
  private way: CatmullRomCurve3 | null = null;
  private wayOn: CatmullRomCurve3 | null = null;
  private low = 0.7;
  private static readonly PARTS = 90;

  constructor() {
    const flat = (color: string, opacity: number) =>
      new MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false });
    const solid = (color: string) =>
      new MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.45,
        roughness: 0.35,
      });
    this.flown = new Mesh(undefined, solid('#2f7bff'));
    this.on = new Mesh(undefined, solid('#ff4d3a'));
    this.ball = new Mesh(new SphereGeometry(0.055, 24, 18), solid('#f7f7f4'));
    this.bounce = new Mesh(
      new RingGeometry(0.07, 0.12, 36).rotateX(-Math.PI / 2),
      flat('#ffe27a', 1),
    );
    this.hit = new Mesh(new CircleGeometry(0.1, 30), flat('#ffe27a', 0.95));
    // The width of the stumps, from one end to the other.
    const lane = new Mesh(
      new PlaneGeometry(0.2286 + 0.07, STUMPS_Z + 1.2).rotateX(-Math.PI / 2),
      flat('#4aa8ff', 0.3),
    );
    lane.position.set(0, 0.02, (STUMPS_Z - 1.2) / 2);
    lane.renderOrder = 3;
    this.bounce.renderOrder = 4;
    this.group.add(lane, this.flown, this.on, this.ball, this.bounce, this.hit);
    this.group.visible = false;
    for (const m of [this.flown, this.on]) m.frustumCulled = false;
  }

  /** `path` as the picture shows it; `end`: metres across and up at the stumps. */
  set(path: readonly (readonly [number, number, number])[], end: { x: number; y: number }) {
    const points = path.map(([x, y, z]) => new Vector3(x, Math.max(0.055, y), z));
    const last = points.at(-1) ?? new Vector3(0, 0.6, CONTACT_Z);
    this.way = new CatmullRomCurve3(points);
    const to = new Vector3(end.x, Math.max(0.055, end.y), STUMPS_Z);
    const mid = last.clone().lerp(to, 0.5);
    mid.y += 0.03;
    this.wayOn = new CatmullRomCurve3([last, mid, to]);
    let low = 0;
    for (const [i, p] of points.entries()) if (p.y < (points[low]?.y ?? 9)) low = i;
    this.low = low / Math.max(1, points.length - 1);
    for (const [mesh, way] of [
      [this.flown, this.way],
      [this.on, this.wayOn],
    ] as const) {
      mesh.geometry.dispose();
      mesh.geometry = new TubeGeometry(way, Tracking.PARTS, 0.032, 10);
    }
    const pitched = points[low];
    this.bounce.position.set(pitched?.x ?? 0, 0.03, pitched?.z ?? 12);
    this.hit.position.copy(last);
  }

  /** `s` seconds into it; what has been told so far. */
  show(s: number): number {
    const { flown, on, told } = trackAt(s, this.low);
    this.group.visible = true;
    const part = (mesh: Mesh, k: number) =>
      mesh.geometry.setDrawRange(0, Math.floor(k * Tracking.PARTS) * 10 * 6);
    // The curve's own length, as the tube is cut.
    part(this.flown, flown);
    part(this.on, on);
    const at = on > 0 ? this.wayOn?.getPointAt(on) : this.way?.getPointAt(flown);
    if (at) this.ball.position.copy(at);
    this.bounce.visible = told >= 1;
    this.hit.visible = told >= 2;
    return told;
  }
  /** Where the ball is in it. */
  get at(): Vector3 {
    return this.ball.position;
  }
  hide() {
    this.group.visible = false;
  }
}
