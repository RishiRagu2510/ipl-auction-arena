// How a cricketer holds himself (docs/adr/0094): the recordings are golfers and baseball players, so the
// knees, the lean and the stride are set right on top of them. A knee is 180 degrees when straight.
import { Vector3 } from 'three';
import { REST } from './body';
import { type Frame, POINT, point, setPoint } from './clip';

const DEG = Math.PI / 180;
const THIGH = REST.hipY - REST.kneeY;
const SHIN = REST.kneeY - REST.ankleY;
/** From hip to ankle, with the knee at an angle. */
const leg = (knee: number) =>
  Math.sqrt(THIGH * THIGH + SHIN * SHIN - 2 * THIGH * SHIN * Math.cos(knee * DEG));
const LONGEST = leg(172);
const isFoot = (i: number) => i >= POINT.ankleL && i <= POINT.toeR;

/** Where the figure's own hip joint is for a frame. */
export function hipOf(f: Frame, side: 'L' | 'R'): Vector3 {
  const across = point(f, POINT.hipL).sub(point(f, POINT.hipR)).normalize();
  const hip = point(f, POINT.hips).addScaledVector(across, REST.hipX * (side === 'L' ? 1 : -1));
  hip.y += REST.hipY - REST.hips;
  return hip;
}

/** Everything but the feet goes along; the feet stay on the ground. */
export function carryBody(f: Frame, x: number, y: number, z: number): Frame {
  for (let i = 0; i < 16; i++) {
    if (isFoot(i)) continue;
    f[i * 3] = (f[i * 3] ?? 0) + x;
    f[i * 3 + 1] = (f[i * 3 + 1] ?? 0) + y;
    f[i * 3 + 2] = (f[i * 3 + 2] ?? 0) + z;
  }
  return f;
}

/** The ankle and the toes of one foot together. */
export function moveFoot(f: Frame, side: 'L' | 'R', x: number, y: number, z: number): Frame {
  for (const i of side === 'L' ? [POINT.ankleL, POINT.toeL] : [POINT.ankleR, POINT.toeR])
    setPoint(f, i, point(f, i).add(new Vector3(x, y, z)));
  return f;
}

/** He stands up on a leg, or sinks into it, until its knee has the angle; `w` 0 to 1 for how much of it. */
export function brace(f: Frame, side: 'L' | 'R', knee: number, w = 1): Frame {
  if (w <= 0) return f;
  const hip = hipOf(f, side);
  const ankle = point(f, side === 'L' ? POINT.ankleL : POINT.ankleR);
  const flat = Math.hypot(hip.x - ankle.x, hip.z - ankle.z);
  const high = Math.sqrt(Math.max(0.09, leg(knee) ** 2 - flat * flat));
  return carryBody(f, 0, (ankle.y + high - hip.y) * w, 0);
}

/** A leg is only so long: the heel comes up, and then the foot is drawn along on its toes. */
export function reachable(f: Frame): Frame {
  for (const side of ['L', 'R'] as const) {
    const [a, t] = side === 'L' ? [POINT.ankleL, POINT.toeL] : [POINT.ankleR, POINT.toeR];
    const hip = hipOf(f, side);
    const ankle = point(f, a);
    const toe = point(f, t);
    const long = ankle.distanceTo(hip) - LONGEST;
    if (long <= 0) continue;
    const to = ankle.clone().lerp(hip, long / ankle.distanceTo(hip));
    // The toes give up only what the heel cannot.
    const foot = toe.distanceTo(ankle);
    const drag = toe.clone().sub(to);
    if (drag.length() > foot) {
      drag.setLength(foot);
      toe.set(to.x + drag.x, toe.y, to.z + drag.z);
    }
    setPoint(f, a, to);
    setPoint(f, t, toe);
  }
  return f;
}

/** The trunk, head and arms leant over from the hips: degrees towards +x and towards +z. */
export function lean(f: Frame, x: number, z: number): Frame {
  const hips = point(f, POINT.hips);
  const [ax, az] = [new Vector3(0, 0, 1), new Vector3(1, 0, 0)];
  for (let i = POINT.neck; i <= POINT.wristR; i++) {
    const p = point(f, i).sub(hips);
    p.applyAxisAngle(ax, -x * DEG).applyAxisAngle(az, z * DEG);
    setPoint(f, i, p.add(hips));
  }
  return f;
}
