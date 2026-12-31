// The players' movements (docs/adr/0089): the bat meets the ball, the hand lets it go, feet do not slide,
// catches are made, and nobody jumps between two moments.
import { ballPath, pickOf } from '@arena/cricket-physics';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { bodyMesh } from '../src/stage/body';
import { type Frame, Melt, POINT, point } from '../src/stage/clip';
import { Cricketer } from '../src/stage/figure';
import {
  batterMove,
  bowlerMove,
  CLAP_S,
  dived,
  type Errand,
  fielderMove,
  fiveMove,
  gloves,
  hands,
  holding,
  keeperMove,
  palm,
  RELEASE,
  raiseMove,
  read,
  runnerMove,
  SPIN_RELEASE,
  sadMove,
  umpireMove,
} from '../src/stage/moves';

// The shirt's print needs a canvas; here it stays blank.
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => null }) } });
const kit = { shirt: '#fff', trim: '#000', trousers: '#fff', skin: '#a86', number: '1' };
const BALL = { release: 2, press: 2.6, arrive: 2.75 };
const furthest = (a: Frame, b: Frame) => {
  let most = 0;
  for (let i = 0; i < 16; i++) most = Math.max(most, point(a, i).distanceTo(point(b, i)));
  return most;
};

describe('the players', () => {
  it('the bat goes through the ball, to either side, high or low, and past it on a miss', () => {
    for (const way of ['LEFT', 'RIGHT'] as const)
      for (const hits of [true, false])
        for (const ball of [new Vector3(0.35, 0.75, 17.4), new Vector3(-0.1, 0.45, 17.4)]) {
          const shot = { pressed: 2.6, contact: 2.75, way, how: 'BIG' as const, ball, hits };
          const { bat } = batterMove(2.75, BALL, shot);
          if (!bat) throw new Error('no bat');
          const along = ball.clone().sub(bat.grip).dot(bat.dir);
          const off = bat.grip.clone().addScaledVector(bat.dir, along).distanceTo(ball);
          if (hits) expect(off).toBeLessThan(0.05);
          else expect(off).toBeGreaterThan(0.05);
        }
  });

  it('a push along the ground meets the ball with a straight bat, either way', () => {
    for (const way of ['LEFT', 'RIGHT'] as const) {
      const ball = new Vector3(way === 'LEFT' ? -0.2 : 0.35, 0.6, 17.4);
      const shot = { pressed: 2.6, contact: 2.75, way, how: 'GROUND' as const, ball, hits: true };
      const { bat, state } = batterMove(2.75, BALL, shot);
      if (!bat) throw new Error('no bat');
      expect(state).toBe('push');
      const along = ball.clone().sub(bat.grip).dot(bat.dir);
      expect(bat.grip.clone().addScaledVector(bat.dir, along).distanceTo(ball)).toBeLessThan(0.05);
      expect(bat.dir.y).toBeLessThan(-0.7);
      expect(Math.abs(bat.dir.z)).toBeLessThan(0.45);
    }
  });

  it('they run to the other end and cross on the way; twice for two', () => {
    const at = (who: 'striker' | 'partner', s: number, runs: number) => {
      const f = runnerMove(who, 5, s, runs)?.frame;
      return f ? point(f, POINT.hips) : null;
    };
    expect(at('striker', 1, 0)).toBeNull();
    expect(at('striker', 0.2, 1)).toBeNull();
    expect(at('striker', 1, 1)?.z).toBeGreaterThan(at('partner', 1, 1)?.z ?? 99);
    expect(at('striker', 2.8, 1)?.z).toBeLessThan(at('partner', 2.8, 1)?.z ?? -99);
    expect(at('striker', 3.6, 1)?.z).toBeLessThan(0.6);
    expect(at('striker', 7, 2)?.z).toBeGreaterThan(17);
  });

  it('the umpire: both arms up for a six, one for out, level for a wide', () => {
    const wrists = (s: 'SIX' | 'OUT' | 'WIDE') => {
      const { frame } = umpireMove(0, s, 1);
      return [point(frame, POINT.wristL), point(frame, POINT.wristR)] as const;
    };
    for (const w of wrists('SIX')) expect(w.y).toBeGreaterThan(1.85);
    const [left, right] = wrists('OUT');
    expect(right.y).toBeGreaterThan(1.75);
    expect(left.y).toBeLessThan(1.2);
    const [a, b] = wrists('WIDE');
    expect(a.x - b.x).toBeGreaterThan(1.3);
  });

  it('there is a shot for every ball, and each one meets it', () => {
    const lengths = { SHORT: 0.24, GOOD: -0.08, FULL: -0.3 } as const;
    const played = new Set<string>();
    const misses: string[] = [];
    for (const [length, z] of Object.entries(lengths) as ['SHORT' | 'GOOD' | 'FULL', number][])
      for (const way of ['LEFT', 'RIGHT'] as const)
        for (const how of ['BIG', 'GROUND', 'BEHIND'] as const) {
          const ball = new Vector3(
            way === 'LEFT' ? -0.27 : 0.38,
            length === 'SHORT' ? 1 : 0.5,
            17.4,
          );
          const see = { length, x: way === 'LEFT' ? -0.2 : 0.2, z };
          const shot = { pressed: 2.6, contact: 2.75, way, how, ball, hits: true };
          const { bat, state, frame } = batterMove(2.75, { ...BALL, see }, shot);
          if (!bat) throw new Error('no bat');
          played.add(state);
          const along = ball.clone().sub(bat.grip).dot(bat.dir);
          expect(bat.grip.clone().addScaledVector(bat.dir, along).distanceTo(ball)).toBeLessThan(
            0.05,
          );
          // His arms are long enough for it.
          for (const [k, down] of [
            ['shoulderL', 0],
            ['shoulderR', 0.105],
          ] as const) {
            const hand = bat.grip.clone().addScaledVector(bat.dir, down);
            const far = point(frame, POINT[k]).distanceTo(hand);
            if (far > 0.6) misses.push(`${state} ${length} ${way} ${k} ${far.toFixed(2)}`);
          }
          expect(along).toBeGreaterThan(0.45);
          expect(along).toBeLessThan(0.75);
        }
    expect(misses).toEqual([]);
    expect([...played].sort()).toEqual([
      'cut',
      'drive',
      'glide',
      'loft',
      'pull',
      'punch',
      'push',
      'reverse',
      'scoop',
      'sweep',
    ]);
  });

  it('he reads the ball from its path: back to a short one, forward to a full one', () => {
    const see = (length: 'SHORT' | 'GOOD' | 'FULL', line?: 'LEFT' | 'RIGHT') =>
      read(ballPath(pickOf({ kind: 'FAST', length, ...(line ? { line } : {}) })));
    for (const l of ['SHORT', 'GOOD', 'FULL'] as const) expect(see(l).length).toBe(l);
    expect(see('SHORT').z).toBeGreaterThan(0);
    expect(see('FULL').z).toBeLessThan(0);
    expect(see('GOOD', 'RIGHT').x).toBeGreaterThan(see('GOOD', 'LEFT').x);
  });

  it('a spinner strolls in from close by, and lets go from his own hand', () => {
    const z = (t: number, spin: boolean) => bowlerMove(5, t, 2.3, null, null, spin).frame[2] ?? 0;
    expect(z(-2.2, true)).toBeGreaterThan(z(-2.2, false) + 4);
    const hand = palm(bowlerMove(5, 0, 2.3, null, null, true).frame, 'R');
    expect(hand.distanceTo(SPIN_RELEASE)).toBeLessThan(0.02);
  });

  it('the keeper has his gloves where the ball comes, high, low and wide', () => {
    const home = { x: 0.35, z: 25.9 };
    for (const [x, y] of [
      [0.2, 0.6],
      [-0.6, 0.9],
      [1.2, 1.1],
    ] as const) {
      const take = { at: 3, x, y };
      const { frame } = keeperMove(3, home, 2, take, null);
      const between = palm(frame, 'L').add(palm(frame, 'R')).multiplyScalar(0.5);
      expect(between.distanceTo(gloves(home, take))).toBeLessThan(0.09);
      expect(point(frame, POINT.hips).y).toBeGreaterThan(0.45);
    }
  });

  it('the ball leaves the bowling hand, high, at the release', () => {
    expect(palm(bowlerMove(2, 0, 2.3, null).frame, 'R').distanceTo(RELEASE)).toBeLessThan(0.02);
    expect(RELEASE.y).toBeGreaterThan(1.8);
  });

  it('no one jumps: run-up, delivery and follow-through; stance, lift and every shot', () => {
    const step = 1 / 120;
    const [bowler, last] = [new Melt(), { f: null as Frame | null }];
    for (let t = -2.6; t < 2.5; t += step) {
      const m = bowlerMove(t + 5, t, 2.3, null);
      const f = Float32Array.from(bowler.step(m.state, m.frame, t + 5, m.fade));
      // The bowling hand is the fastest thing there is: about 15 metres a second.
      if (last.f) expect(furthest(f, last.f)).toBeLessThan(0.24);
      last.f = f;
    }
    for (const way of ['LEFT', 'RIGHT'] as const) {
      const batter = new Melt();
      last.f = null;
      const ball = new Vector3(0.2, 0.7, 17.4);
      const shot = { pressed: 2.6, contact: 2.75, way, how: 'BIG' as const, ball, hits: true };
      for (let t = 0; t < 5; t += step) {
        const m = batterMove(t, t > 1 ? BALL : null, t >= 2.6 ? shot : null);
        const f = Float32Array.from(batter.step(m.state, m.frame, t, m.fade));
        if (last.f) expect(furthest(f, last.f)).toBeLessThan(0.24);
        last.f = f;
      }
    }
  });

  it('a running foot stays where it lands', () => {
    const slides: number[] = [];
    let before: Frame | null = null;
    for (let t = -1.8; t < -0.75; t += 0.01) {
      const { frame } = bowlerMove(0, t, 2.3, null);
      if (before)
        for (const i of [POINT.ankleL, POINT.ankleR]) {
          const [a, b] = [point(before, i), point(frame, i)];
          if (Math.max(a.y, b.y) < 0.11) slides.push(Math.abs(b.z - a.z) / 0.01);
        }
      before = frame;
    }
    slides.sort((a, b) => a - b);
    expect(slides.length).toBeGreaterThan(5);
    // Metres a second, while he himself does more than four.
    expect(slides[Math.floor(slides.length / 2)]).toBeLessThan(1.8);
  });

  it('a fielder gets there, and the ball comes into his hands', () => {
    for (const kind of ['CATCH', 'GATHER'] as const) {
      const job: Errand = {
        kind,
        from: { x: 20, z: 5 },
        to: { x: 24, z: 9 },
        start: 1,
        arrive: 2.6,
      };
      const yaw = -1.2;
      const m = fielderMove(2.6, { home: job.from, no: 1 }, yaw, job, null);
      expect(m.state).toBe(kind === 'CATCH' ? 'catch' : 'pickup');
      const between = palm(m.frame, 'L').add(palm(m.frame, 'R')).multiplyScalar(0.5);
      expect(between.distanceTo(hands(kind, 24, 9, yaw))).toBeLessThan(0.05);
      if (kind === 'GATHER') expect(between.y).toBeLessThan(0.16);
      else expect(between.y).toBeGreaterThan(1.1);
    }
  });

  it('a caught ball stays in a hand while he celebrates', () => {
    for (let out = 0; out < 4; out += 0.1) {
      const { frame } = keeperMove(5, { x: 0, z: 20 }, 3, { at: 4, x: 0, y: 1 }, out);
      const ball = holding(frame);
      const near = Math.min(...(['L', 'R'] as const).map((k) => palm(frame, k).distanceTo(ball)));
      expect(near).toBeLessThan(0.16);
    }
  });

  it('a dive starts where his run ends, has the ball on time, and he gets up from it', () => {
    const job: Errand = {
      kind: 'CATCH',
      from: { x: -20, z: 5 },
      to: { x: -23, z: 9 },
      start: 1,
      arrive: 2.4,
      dive: true,
    };
    const man = { home: job.from, no: 1 };
    const at = fielderMove(2.4, man, 0, job, null);
    expect(at.state).toBe('dive');
    expect(holding(at.frame).distanceTo(dived(job))).toBeLessThan(0.02);
    expect(dived(job).y).toBeLessThan(1);
    const melt = new Melt();
    let last: Frame | null = null;
    for (let t = 0.9; t < 5; t += 1 / 120) {
      const m = fielderMove(t, man, 0, job, null);
      const f = Float32Array.from(melt.step(m.state, m.frame, t, m.fade));
      if (last) expect(furthest(f, last)).toBeLessThan(0.2);
      last = f;
    }
    expect(point(last as Frame, POINT.neck).y).toBeGreaterThan(1.1);
  });

  it('two right hands meet in the high five', () => {
    const [a, b] = [fiveMove('A', CLAP_S).frame, fiveMove('B', CLAP_S).frame];
    expect(palm(a, 'R').distanceTo(palm(b, 'R'))).toBeLessThan(0.22);
    expect(palm(a, 'R').y).toBeGreaterThan(1.5);
    expect(point(a, POINT.hips).distanceTo(point(b, POINT.hips))).toBeGreaterThan(0.4);
  });

  it('out, he walks away; after a six the bat goes up', () => {
    const walk = (s: number) => point(sadMove(5, s).frame, POINT.hips);
    expect(walk(3).distanceTo(walk(0.3))).toBeGreaterThan(2);
    const { bat } = raiseMove(5, 1);
    expect(bat?.dir.y).toBeGreaterThan(0.9);
    expect(bat?.grip.y).toBeGreaterThan(1.7);
  });

  it('every frame can be drawn', () => {
    const man = new Cricketer({ ...kit, batter: true }, bodyMesh('far'));
    for (let t = 0; t < 5; t += 0.05) {
      const m = batterMove(t, BALL, null);
      man.pose(m.frame, new Vector3(0, 1, 0), m.bat);
      man.pose(bowlerMove(t, t - 2, 2.3, null).frame, new Vector3(0, 1, 18));
      man.group.traverse((o) => {
        for (const n of [...o.position.toArray(), ...o.quaternion.toArray()])
          expect(Number.isFinite(n)).toBe(true);
      });
    }
  });

  it('the body: every face is whole, every point fully on the bones, the kit where the paint expects it', () => {
    for (const g of [
      bodyMesh('near', 'bat'),
      bodyMesh('far', 'bare', 2, true),
      bodyMesh('far', 'keeper', 3),
    ]) {
      const count = g.getAttribute('position').count;
      for (const i of g.index?.array ?? []) expect(i).toBeLessThan(count);
      const [w, part, rest] = [
        g.getAttribute('skinWeight'),
        g.getAttribute('part'),
        g.getAttribute('rest'),
      ];
      for (let i = 0; i < count; i++) {
        expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 5);
        // The eyes are in the head and the shoes on the ground.
        if (part.getX(i) === 4) expect(rest.getY(i)).toBeGreaterThan(1.65);
        if (part.getX(i) === 3) expect(rest.getY(i)).toBeLessThan(0.16);
      }
    }
  });

  it('the fielders walk in with the bowler and are in their places, low, as he lets go', () => {
    const man = { home: { x: 20, z: 5 }, no: 1 };
    const yaw = -1.2;
    const at = (now: number) => fielderMove(now, man, yaw, null, null, 10);
    const far = (now: number) => {
      const h = point(at(now).frame, POINT.hips);
      return Math.hypot(h.x - 20, h.z - 5);
    };
    expect(at(7).state).toBe('stand');
    expect(far(7)).toBeGreaterThan(2.3);
    expect(at(9).state).toBe('walkin');
    expect(at(10).state).toBe('ready');
    expect(far(10)).toBeLessThan(0.05);
  });

  it('a fast bowler comes from a long way back, quickly, and leaps at the end', () => {
    const hips = (t: number) => point(bowlerMove(5, t, 3, null).frame, POINT.hips);
    expect(hips(-3).z).toBeLessThan(-13);
    expect((hips(-0.8).z - hips(-0.9).z) / 0.1).toBeGreaterThan(5);
    expect(hips(-0.62).y).toBeGreaterThan(hips(-0.85).y + 0.08);
  });

  it('four men: the same points, each a little different', () => {
    const [a, ...others] = [0, 1, 2, 3].map((look) =>
      bodyMesh('far', 'bare', look).getAttribute('position'),
    );
    for (const b of others) {
      expect(b.count).toBe(a?.count);
      let most = 0;
      for (let i = 0; i < b.count; i++)
        most = Math.max(most, Math.abs(b.getX(i) - (a?.getX(i) ?? 0)));
      expect(most).toBeGreaterThan(0.005);
      expect(most).toBeLessThan(0.06);
    }
  });
});
