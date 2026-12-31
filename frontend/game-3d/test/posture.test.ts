// Cricketers' own body positions (docs/adr/0094). The ranges are the published averages with room for the
// spread between players; each is measured on the figure as it is drawn. A straight joint is 180 degrees.
import { ballPath, pickOf } from '@arena/cricket-physics';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { bodyMesh } from '../src/stage/body';
import { type Frame, Melt, POINT, point } from '../src/stage/clip';
import { Cricketer } from '../src/stage/figure';
import {
  type Bat,
  batterMove,
  bowlerMove,
  fielderMove,
  keeperMove,
  palm,
  read,
} from '../src/stage/moves';

// The shirt's print needs a canvas; here it stays blank.
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => null }) } });
const kit = { shirt: '#fff', trim: '#000', trousers: '#fff', skin: '#a86', number: '1' };
const DEG = 180 / Math.PI;
const shape = bodyMesh('far');
shape.computeBoundingBox();
const TALL = shape.boundingBox?.max.y ?? 0;
const batter = new Cricketer({ ...kit, batter: true }, shape);
const other = new Cricketer(kit, shape);

const at = (man: Cricketer, bone: string) => {
  const b = man.group.getObjectByName(bone);
  if (!b) throw new Error(bone);
  return b.position.clone();
};
const angle = (a: Vector3, b: Vector3, c: Vector3) =>
  a.clone().sub(b).angleTo(c.clone().sub(b)) * DEG;
const knee = (man: Cricketer, s: 'L' | 'R') =>
  angle(at(man, `thigh${s}`), at(man, `shin${s}`), at(man, `foot${s}`));
const spine = (f: Frame) => point(f, POINT.neck).sub(point(f, POINT.hips)).normalize();
const between = (n: number, low: number, high: number) => {
  expect(n).toBeGreaterThan(low);
  expect(n).toBeLessThan(high);
};

/** The batter at contact, for a ball as it is really bowled. */
function hit(
  kind: 'FAST' | 'SPIN',
  length: 'SHORT' | 'GOOD' | 'FULL',
  way: 'LEFT' | 'RIGHT',
  how: 'BIG' | 'GROUND',
) {
  const path = ballPath(pickOf({ kind, length, line: way }));
  const [x, y, z] = path.at(-1) ?? [0, 0, 0];
  const ball = new Vector3(x, y, z);
  const shot = { pressed: 2.6, contact: 2.75, way, how, ball, hits: true };
  const times = { release: 2, press: 2.6, arrive: 2.75, see: read(path) };
  const melt = new Melt();
  let m = batterMove(1, times, null);
  let f = m.frame;
  for (let t = 1; t < 2.7501; t += 1 / 240) {
    m = batterMove(t, times, t >= 2.6 ? shot : null);
    f = Float32Array.from(melt.step(m.state, m.frame, t, m.fade));
  }
  const bat = m.bat as Bat;
  batter.pose(f, ball, bat);
  return {
    state: m.state,
    front: at(batter, 'footL'),
    back: at(batter, 'footR'),
    head: at(batter, 'head'),
    knee: knee(batter, 'L'),
    arm: angle(at(batter, 'upperL'), at(batter, 'foreL'), bat.grip),
    slope: Math.asin(-bat.dir.y) * DEG,
    spine: spine(f),
  };
}

describe('body positions', () => {
  const waits = batterMove(0.5, null, null);
  batter.pose(waits.frame, new Vector3(0, 1.8, 0), waits.bat);
  const stance = { front: at(batter, 'footL'), back: at(batter, 'footR') };

  it('the batter waits with his feet about 46 cm apart, at the crease', () => {
    between(stance.front.distanceTo(stance.back), 0.38, 0.54);
    between(stance.front.z, 17.5, 17.8);
  });

  it('he drives off a long stride, head over the ball, the bat nearly upright', () => {
    for (const kind of ['FAST', 'SPIN'] as const)
      for (const length of ['GOOD', 'FULL'] as const) {
        const d = hit(kind, length, 'RIGHT', 'BIG');
        expect(d.state).toBe(length === 'GOOD' ? 'drive' : 'loft');
        between(stance.front.z - d.front.z, 0.35, 0.68);
        between(d.knee, 128, 162);
        between(d.slope, 60, 85);
        // Forward over the front leg, never back like a golfer.
        expect(d.spine.z).toBeLessThan(-0.1);
        between(d.head.z - d.front.z, 0, 0.3);
      }
  });

  it('a pull is played with the front arm long, off a back foot that stays back', () => {
    for (const kind of ['FAST', 'SPIN'] as const) {
      const p = hit(kind, 'SHORT', 'LEFT', 'BIG');
      expect(p.state).toBe('pull');
      expect(p.arm).toBeGreaterThan(130);
      between(p.knee, 135, 165);
      expect(p.back.z).toBeGreaterThan(stance.back.z);
    }
  });

  it('a push: the front knee bent only a little, the bat sloping over the ball', () => {
    for (const length of ['GOOD', 'FULL'] as const) {
      const p = hit('FAST', length, 'LEFT', 'GROUND');
      between(p.knee, 142, 168);
      between(p.slope, 54, 80);
    }
  });

  it('the fast bowler: a long last stride, a firm front leg, the ball let go from high up', () => {
    const lands = bowlerMove(0, -0.35, 2.3, null).frame;
    const f = bowlerMove(0, 0, 2.3, null).frame;
    other.pose(f, new Vector3(0, 1, 18));
    between(knee(other, 'L'), 150, 178);
    // Where the back foot came down, to where the front one did.
    between((at(other, 'footL').z - point(lands, POINT.ankleR).z) / TALL, 0.71, 0.86);
    // The ball's middle is a little beyond the palm.
    between((palm(f, 'R').y + 0.04) / TALL, 1.08, 1.17);
    // Over to his left, away from the bowling arm.
    expect(spine(f).x).toBeGreaterThan(0.35);
  });

  it('the spinner turns more than the fast bowler does, from more side on', () => {
    const turn = (spin: boolean, t: number) => {
      const f = bowlerMove(0, spin ? t / 0.78 : t, 2.3, null, null, spin).frame;
      const d = point(f, POINT.shoulderL).sub(point(f, POINT.shoulderR));
      return Math.atan2(d.x, d.z) * DEG;
    };
    expect(turn(true, -0.3)).toBeLessThan(turn(false, -0.3) - 8);
    expect(turn(true, 0)).toBeGreaterThan(turn(false, 0) + 8);
  });

  it('the keeper steps across: a foot on the ground does not slide', () => {
    const home = { x: 0.35, z: 25.9 };
    const take = { at: 3, x: -0.7, y: 1 };
    let last: Frame | null = null;
    for (let t = 2.3; t < 3; t += 0.01) {
      const { frame } = keeperMove(t, home, 2, take, null);
      if (last) {
        for (const i of [POINT.ankleL, POINT.ankleR]) {
          const [was, is] = [point(last, i), point(frame, i)];
          if (Math.max(was.y, is.y) < 0.155) expect(Math.abs(is.x - was.x)).toBeLessThan(0.02);
        }
      }
      last = frame;
    }
    other.pose(last as Frame, new Vector3(0, 1, 10));
    expect(knee(other, 'L')).toBeGreaterThan(120);
  });

  it('a fielder throws over a firm front leg, his arm out', () => {
    const home = { x: 20, z: 5 };
    const job = { kind: 'GATHER' as const, from: home, to: { x: 24, z: 9 }, start: 1, arrive: 2.6 };
    const { frame, state } = fielderMove(3.5, { home, no: 1 }, -1.2, { ...job, back: 3.5 }, null);
    expect(state).toBe('throw');
    other.pose(frame, new Vector3(0, 1, 0));
    expect(knee(other, 'L')).toBeGreaterThan(145);
    const [s, e, w] = [POINT.shoulderR, POINT.elbowR, POINT.wristR].map((i) => point(frame, i));
    expect(angle(s as Vector3, e as Vector3, w as Vector3)).toBeGreaterThan(120);
  });
});
