// The timing match's rules (docs/adr/0086).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  atBat,
  BALL_KINDS,
  type BallKind,
  type BowlStyle,
  ballPath,
  canGoBehind,
  canSweep,
  type Delivery,
  FIELDERS,
  fieldFor,
  flightMs,
  isDeep,
  isYorker,
  kindsOf,
  LENGTHS,
  type Level,
  leftArm,
  lengthAt,
  meterOf,
  pickOf,
  pickProblem,
  playTimed,
  pressMs,
  SPOT,
  STAR,
  TIMED,
  type TimedInput,
  type TimedShot,
  type TimedTeams,
  timedCard,
  timingOf,
  type Way,
} from '../src/index';

/** Plays a whole match: `bat` is how late each press is, `bowl` each ball. */
function whole(
  seed: number,
  first: 'YOU' | 'COMPUTER',
  bat: (n: number) => TimedInput,
  bowl: (n: number) => TimedInput,
  level: Level = 'NORMAL',
) {
  const inputs: TimedInput[] = [];
  for (let n = 0; n < 200; n++) {
    const s = playTimed(seed, first, inputs, level);
    if (!s.next) return { s, inputs };
    inputs.push(s.next.batting === 'YOU' ? bat(n) : bowl(n));
  }
  throw new Error('the match did not finish');
}
const hit = (deltaMs: number, shot: TimedShot = 'BIG', way: Way = 'RIGHT'): TimedInput => ({
  bat: { shot, way, deltaMs },
});
const mixed =
  (meter: number) =>
  (n: number): TimedInput => ({
    bowl: {
      kind: BALL_KINDS[(n * 7 + 3) % 4] ?? 'FAST',
      length: LENGTHS[(n * 5) % 3] ?? 'GOOD',
      meter,
    },
  });
const wins = (bat: (n: number) => TimedInput, bowl: (n: number) => TimedInput, level?: Level) => {
  let w = 0;
  for (let seed = 1; seed <= 400; seed++)
    if (whole(seed * 7919, seed % 2 ? 'YOU' : 'COMPUTER', bat, bowl, level).s.result === 'YOU') w++;
  return w / 4;
};

describe('the timing match', () => {
  it('judges a press by how far from the moment it is', () => {
    const { perfectMs, goodMs, reachMs } = TIMED;
    expect(
      [0, -perfectMs, goodMs, -goodMs - 1, goodMs + 1, reachMs + 1].map((ms) => timingOf(ms)),
    ).toEqual(['PERFECT', 'PERFECT', 'GOOD', 'EARLY', 'LATE', 'MISSED']);
    expect([0, 30, -90].map(meterOf)).toEqual(['GREEN', 'YELLOW', 'RED']);
  });

  it('ends after 2 overs or 3 wickets a side, or when the target is passed; replays the same', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { s, inputs } = whole(
        seed,
        seed % 2 ? 'YOU' : 'COMPUTER',
        (n) => hit((n % 7) * 40 - 120),
        mixed((seed % 5) * 20 - 40),
      );
      expect(playTimed(seed, seed % 2 ? 'YOU' : 'COMPUTER', inputs)).toEqual(s);
      expect(s.innings).toHaveLength(2);
      const [a, b] = s.innings as [(typeof s.innings)[0], (typeof s.innings)[0]];
      for (const [i, inn] of s.innings.entries()) {
        const balls = s.log.filter((x) => x.innings === i + 1);
        expect(balls.reduce((t, x) => t + x.runs, 0)).toBe(inn.runs);
        expect(balls.filter((x) => x.out)).toHaveLength(inn.wickets);
        expect(balls.filter((x) => !x.wide)).toHaveLength(inn.balls);
        expect(inn.balls).toBeLessThanOrEqual(12);
        expect(inn.wickets).toBeLessThanOrEqual(3);
      }
      expect(a.balls === 12 || a.wickets === 3).toBe(true);
      expect(s.result).toBe(b.runs > a.runs ? b.batting : b.runs === a.runs ? 'TIE' : a.batting);
    }
  });

  it('good timing beats bad timing, and Easy is easier', () => {
    const sharp = wins((n) => hit(n % 2 ? 20 : -30), mixed(10));
    const slow = wins((n) => hit(n % 2 ? 180 : -170), mixed(10));
    expect(sharp).toBeGreaterThan(80);
    expect(slow).toBeLessThan(35);
    const middling = (n: number) => hit([20, 110, -90, 160][n % 4] ?? 0);
    expect(wins(middling, mixed(30), 'EASY')).toBeGreaterThan(
      wins(middling, mixed(30), 'NORMAL') + 5,
    );
  });

  it('the same ball every time is found out; red on the meter is punished', () => {
    const bat = (n: number) => hit([20, 110, -90][n % 3] ?? 0);
    const same = (): TimedInput => ({ bowl: { kind: 'FAST', length: 'GOOD', meter: 0 } });
    expect(wins(bat, mixed(0))).toBeGreaterThan(wins(bat, same) + 10);
    expect(wins(bat, mixed(0))).toBeGreaterThan(wins(bat, mixed(80)) + 10);
  });

  it('a yorker is hard to lift, and no shot at a short ball is safe', () => {
    let [yorkers, shorts] = [0, 0];
    for (let seed = 1; seed <= 400; seed++) {
      const next = playTimed(seed, 'YOU', []).next?.delivery;
      const ball = (i: TimedInput) => playTimed(seed, 'YOU', [i]).log[0];
      if (next?.kind === 'YORKER') {
        yorkers++;
        expect(ball(hit(100))?.runs).not.toBe(6);
      }
      if (next?.length === 'SHORT') {
        shorts++;
        expect(ball({ bat: null })?.out).toBeNull();
      }
    }
    expect(Math.min(yorkers, shorts)).toBeGreaterThan(30);
  });

  it('a ball to one side is best hit to that side', () => {
    const runs = { with: 0, against: 0, balls: 0 };
    for (let seed = 1; seed <= 600; seed++) {
      const line = playTimed(seed, 'YOU', []).next?.delivery?.line;
      if (!line) continue;
      const ball = (way: Way) => playTimed(seed, 'YOU', [hit(0, 'BIG', way)]).log[0]?.runs ?? 0;
      runs.balls++;
      runs.with += ball(line);
      runs.against += ball(line === 'LEFT' ? 'RIGHT' : 'LEFT');
    }
    expect(runs.balls).toBeGreaterThan(300);
    expect(runs.with).toBeGreaterThan(runs.against * 1.5);
  });

  it('the ball crosses the gold line shortly before the bat', () => {
    for (const kind of BALL_KINDS)
      for (const length of LENGTHS) {
        const pick = pickOf({ kind, length });
        const ms = flightMs(pick);
        const lead = ms - pressMs(ballPath(pick), ms);
        expect(lead).toBeGreaterThan(50);
        expect(lead).toBeLessThan(160);
      }
  });

  it('behind the wicket: a good shot to a fast ball, a poor one to a slower ball or a yorker', () => {
    const got = { right: [0, 0], wrong: [0, 0] };
    for (let seed = 1; seed <= 2500; seed++) {
      const d = playTimed(seed, 'YOU', []).next?.delivery;
      if (!d) continue;
      const way = d.line ?? 'LEFT';
      const into = canGoBehind(d, way) ? got.right : got.wrong;
      into[0] = (into[0] ?? 0) + 1;
      into[1] =
        (into[1] ?? 0) + (playTimed(seed, 'YOU', [hit(0, 'BEHIND', way)]).log[0]?.runs ?? 0);
    }
    const mean = ([n, runs]: number[]) => (runs ?? 0) / (n ?? 1);
    expect(got.right[0]).toBeGreaterThan(500);
    expect(got.wrong[0]).toBeGreaterThan(500);
    expect(mean(got.right)).toBeGreaterThan(3.6);
    expect(mean(got.wrong)).toBeLessThan(2.7);
    expect(canGoBehind({ kind: 'SPIN', length: 'FULL' }, 'RIGHT')).toBe(true);
    expect(canGoBehind({ kind: 'FAST', length: 'FULL' }, 'RIGHT')).toBe(false);
    expect(canGoBehind({ kind: 'FAST', length: 'SHORT' }, 'LEFT')).toBe(false);
  });

  it('every delivery has a real path, the slower ones slower', () => {
    for (const kind of BALL_KINDS)
      for (const length of LENGTHS)
        for (const loose of [false, true])
          expect(pickProblem(pickOf({ kind, length, loose }, -1))).toBeNull();
    const ms = (kind: (typeof BALL_KINDS)[number]) => flightMs(pickOf({ kind, length: 'GOOD' }));
    expect(ms('SLOWER')).toBeGreaterThan(ms('FAST') + 100);
    expect(ms('SPIN')).toBeGreaterThan(ms('SLOWER') + 100);
  });
});

// Real players from the data file (ids and roles).
const all = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','))
  .map((c) => ({
    id: Number(c[0]),
    role: c[5] as 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN',
    star: false,
  }));
const some = (role: string, n: number, from = 0) =>
  all.filter((p) => p.role === role).slice(from, from + n);
const teams: TimedTeams = {
  YOU: { bat: some('BAT', 4), bowl: [...some('PACE', 2), ...some('SPIN', 1)] },
  COMPUTER: { bat: some('BAT', 4, 4), bowl: [...some('SPIN', 1, 1), ...some('PACE', 1, 2)] },
};
const withStar = (side: 'YOU' | 'COMPUTER', what: 'bat' | 'bowl'): TimedTeams => ({
  ...teams,
  [side]: { ...teams[side], [what]: teams[side][what].map((p) => ({ ...p, star: true })) },
});

describe('the timing match with two squads (docs/adr/0098)', () => {
  const play = (seed: number, t: TimedTeams, bat: number) => {
    const inputs: TimedInput[] = [];
    for (;;) {
      const s = playTimed(seed, 'YOU', inputs, 'NORMAL', t);
      if (!s.next) return s;
      inputs.push(
        s.next.batting === 'YOU'
          ? hit(bat, 'GROUND', s.next.delivery?.line ?? 'RIGHT')
          : { bowl: { kind: 'FAST', length: 'GOOD', meter: 0 } },
      );
    }
  };
  it('the strike changes on an odd run and after an over; a wicket brings the next man', () => {
    let [odd, overs, wickets] = [0, 0, 0];
    for (let seed = 1; seed < 60; seed++) {
      const mine = play(seed, teams, 130).log.filter((b) => b.batting === 'YOU');
      expect(mine[0]?.batter).toBe(teams.YOU.bat[0]?.id);
      let fair = 0;
      for (const [i, b] of mine.entries()) {
        fair++;
        const after = mine[i + 1];
        if (!after || b.out) {
          if (after && b.out) {
            wickets++;
            const seen = new Set(mine.slice(0, i + 1).map((x) => x.batter));
            if (fair % 6 && seen.size > 1) expect(after.batter).not.toBe(b.batter);
          }
          continue;
        }
        const change = (b.runs % 2 === 1) !== (fair % 6 === 0);
        expect(after.batter !== b.batter).toBe(change);
        if (b.runs % 2) odd++;
        if (fair % 6 === 0) overs++;
      }
    }
    for (const n of [odd, overs, wickets]) expect(n).toBeGreaterThan(10);
  });
  it('the player names his bowler, never the same two overs running, and he bowls what he can', () => {
    const [pace, , spin] = teams.YOU.bowl;
    const ball = (kind: 'FAST' | 'YORKER', bowler?: number): TimedInput => ({
      bowl: { kind, length: 'GOOD', meter: 0, ...(bowler ? { bowler } : {}) },
    });
    const start = playTimed(5, 'COMPUTER', [], 'NORMAL', teams);
    expect([start.next?.bowler, start.next?.mayBowl]).toEqual([
      null,
      teams.YOU.bowl.map((p) => p.id),
    ]);
    const one = playTimed(5, 'COMPUTER', [ball('YORKER', spin?.id)], 'NORMAL', teams);
    expect(one.log[0]).toMatchObject({ bowler: spin?.id });
    expect(one.log[0]?.delivery.kind).toBe('SPIN'); // no yorkers from him
    expect(one.next?.bowler).toBe(spin?.id); // for the whole over
    const inputs = Array.from({ length: 7 }, () => ball('FAST', pace?.id));
    for (let n = 1; n <= 7; n++) {
      const s = playTimed(5, 'COMPUTER', inputs.slice(0, n), 'NORMAL', teams);
      if (s.next?.over !== 1 || s.next.batting !== 'COMPUTER') continue;
      if (s.next.bowler === null) expect(s.next.mayBowl).not.toContain(pace?.id);
      else expect(s.next.bowler).not.toBe(pace?.id);
    }
    // The computer's spinner has no yorker either.
    for (let seed = 1; seed < 80; seed++)
      expect(kindsOf({ id: 1, role: 'SPIN' })).toContain(
        playTimed(seed, 'YOU', [], 'NORMAL', teams).next?.delivery?.kind,
      );
  });
  it('a star has a little more time to hit; a star bowler leaves a little less', () => {
    const at = (t: TimedTeams, ms: number) =>
      playTimed(3, 'YOU', [hit(ms)], 'NORMAL', t).log[0]?.timing;
    expect(at(teams, TIMED.perfectMs + STAR.batMs)).toBe('GOOD');
    expect(at(withStar('YOU', 'bat'), TIMED.perfectMs + STAR.batMs)).toBe('PERFECT');
    expect(at(teams, TIMED.perfectMs)).toBe('PERFECT');
    expect(at(withStar('COMPUTER', 'bowl'), TIMED.perfectMs)).toBe('GOOD');
  });
  it('star bowlers hold the computer down, its star batters score more', () => {
    const runs = (t: TimedTeams) => {
      let sum = 0;
      for (let seed = 1; seed <= 500; seed++)
        sum += play(seed * 31, t, 400).innings.find((i) => i.batting === 'COMPUTER')?.runs ?? 0;
      return sum;
    };
    // Bowled out for nothing it needs one run: so it bats first here, by the target.
    const first = (t: TimedTeams) => {
      let sum = 0;
      for (let seed = 1; seed <= 500; seed++) {
        const inputs: TimedInput[] = [];
        for (;;) {
          const s = playTimed(seed * 31, 'COMPUTER', inputs, 'NORMAL', t);
          if (s.next?.batting !== 'COMPUTER') {
            sum += s.innings[0]?.runs ?? 0;
            break;
          }
          inputs.push(mixed(0)(inputs.length));
        }
      }
      return sum;
    };
    expect(runs(teams)).toBeGreaterThan(0);
    const even = first(teams);
    expect(first(withStar('YOU', 'bowl'))).toBeLessThan(even);
    expect(first(withStar('COMPUTER', 'bat'))).toBeGreaterThan(even);
  });
  it('the scorecard adds up', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = play(seed, teams, 60);
      for (const no of [1, 2] as const) {
        const { bat, bowl } = timedCard(s.log, no);
        const i = s.innings[no - 1];
        const wides = s.log.filter((b) => b.innings === no && b.wide).length;
        const sum = (xs: Iterable<{ runs: number }>) => [...xs].reduce((t, x) => t + x.runs, 0);
        expect(sum(bat.values()) + wides).toBe(i?.runs);
        expect(sum(bowl.values())).toBe(i?.runs);
        expect([...bat.values()].filter((x) => x.out).length).toBe(i?.wickets);
      }
    }
  });
});

describe('hit anywhere (docs/adr/0102)', () => {
  const to = (shot: TimedShot, aim: number, ms = 0): TimedInput => ({
    bat: { shot, way: aim < 0 ? 'LEFT' : 'RIGHT', deltaMs: ms, aim },
  });
  const mean = (shot: TimedShot, aim: number, ms: number, before: TimedInput[] = []) => {
    let [n, runs, out] = [0, 0, 0];
    for (let seed = 1; seed <= 1500; seed++) {
      const s = playTimed(seed, 'YOU', before);
      const d = s.next?.delivery;
      if (s.next?.batting !== 'YOU' || !d || d.length === 'SHORT' || d.kind === 'YORKER') continue;
      if (d.line && d.line !== (aim < 0 ? 'LEFT' : 'RIGHT')) continue;
      const b = playTimed(seed, 'YOU', [...before, to(shot, aim, ms)]).log.at(-1);
      n++;
      runs += b?.runs ?? 0;
      out += b?.out ? 1 : 0;
    }
    return { runs: runs / n, out: (100 * out) / n };
  };

  it('along the ground: a gap is worth more than a man', () => {
    const [cover, point] = [FIELDERS[1]?.aim ?? 0, FIELDERS[0]?.aim ?? 0];
    for (const ms of [0, 100])
      for (const man of [cover, point])
        expect(mean('GROUND', 100, ms).runs).toBeGreaterThan(mean('GROUND', man, ms).runs * 1.4);
  });
  it('in the air: over nobody it falls safe, down a deep man’s throat it does not', () => {
    const safe = mean('BIG', 100, 100);
    const man = mean('BIG', 65, 100);
    expect(safe.out).toBeLessThan(man.out / 2);
    expect(safe.runs).toBeGreaterThan(man.runs);
  });
  it('straight back suits every ball, but a six there is for the straight ones', () => {
    let [six, side] = [0, 0];
    for (let seed = 1; seed <= 800; seed++) {
      const d = playTimed(seed, 'YOU', []).next?.delivery;
      const b = playTimed(seed, 'YOU', [to('BIG', 5)]).log[0];
      if (!d?.line) six += b?.runs === 6 ? 1 : 0;
      else {
        expect(b?.runs).not.toBe(6);
        side++;
      }
    }
    expect(Math.min(six, side)).toBeGreaterThan(50);
  });
  it('the same place twice, and a deep man is there', () => {
    expect(fieldFor([100])).toBe(FIELDERS);
    expect(fieldFor([100, -100])).toBe(FIELDERS);
    const moved = fieldFor([20, 100, 104]);
    expect(moved.filter((f, i) => f !== FIELDERS[i])).toHaveLength(1);
    expect(moved.some((f) => f.aim === 104 && isDeep(f))).toBe(true);
    // Across the line behind him, 178 and -178 are the same place.
    expect(fieldFor([178, -178])).not.toBe(FIELDERS);
    const twice = [to('GROUND', 100), to('GROUND', 100)];
    expect(mean('GROUND', 100, 0, twice).runs).toBeLessThan(mean('GROUND', 100, 0).runs * 0.8);
  });
  it('a swing that missed tells the captain nothing', () => {
    let seen = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = playTimed(seed, 'YOU', [to('BIG', 100, 400), to('BIG', 100, 400)]);
      if (s.next?.batting !== 'YOU') continue;
      seen++;
      expect(s.next.field).toBe(FIELDERS);
    }
    expect(seen).toBeGreaterThan(20);
  });
  it('a shot without a direction is as it was', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const b = playTimed(seed, 'YOU', [hit(40, 'BIG', 'LEFT')]).log[0];
      expect(b && 'aim' in b).toBe(false);
    }
  });
});

describe('more shots (docs/adr/0100)', () => {
  /** Runs a ball and wickets in 100, well timed, for the balls the filter lets through. */
  const mean = (shot: TimedShot, ms: number, fits: (d: Delivery) => Way | null) => {
    let [n, runs, out] = [0, 0, 0];
    for (let seed = 1; seed <= 4000; seed++) {
      const d = playTimed(seed, 'YOU', []).next?.delivery;
      const way = d ? fits(d) : null;
      if (!way) continue;
      const b = playTimed(seed, 'YOU', [hit(ms, shot, way)]).log[0];
      n++;
      runs += b?.runs ?? 0;
      out += b?.out ? 1 : 0;
    }
    expect(n).toBeGreaterThan(100);
    return { runs: runs / n, out: (out * 100) / n };
  };
  const any = (d: Delivery) => d.line ?? 'LEFT';
  const off = (w: Way): Way => (w === 'LEFT' ? 'RIGHT' : 'LEFT');

  it('a block brings little and costs next to nothing', () => {
    for (const ms of [0, 100]) {
      const b = mean('BLOCK', ms, any);
      expect(b.runs).toBeLessThan(0.7);
      expect(b.out).toBe(0);
    }
    expect(mean('BLOCK', 200, any).out).toBeLessThan(15);
  });
  it('a sweep is for a spinner, not for a fast or a short ball', () => {
    const good = mean('SWEEP', 100, (d) => (canSweep(d) ? any(d) : null));
    const bad = mean('SWEEP', 100, (d) => (canSweep(d) ? null : any(d)));
    expect(good.runs).toBeGreaterThan(bad.runs * 1.8);
    expect(good.out).toBeLessThan(bad.out);
  });
  it('inside out: a full ball on one side goes to the other; to its own side it is the wrong shot', () => {
    const full = (d: Delivery) => d.length !== 'SHORT' && d.kind !== 'YORKER' && d.line;
    const right = mean('ACROSS', 100, (d) => (full(d) && d.line ? off(d.line) : null));
    const wrong = mean('ACROSS', 100, (d) => (full(d) && d.line ? d.line : null));
    const big = mean('BIG', 100, (d) => (full(d) && d.line ? off(d.line) : null));
    expect(right.runs).toBeGreaterThan(wrong.runs * 1.5);
    expect(right.runs).toBeGreaterThan(big.runs * 1.5);
  });
});

describe('the ball put on a spot (docs/adr/0099)', () => {
  const put = (kind: BallKind, x: number, len: number, meter = 0): TimedInput => ({
    bowl: { kind, length: lengthAt(len), meter, at: { x, len } },
  });
  const STYLES = ['PACE', 'OFF', 'LEG', 'LEFT_ORTHODOX', 'LEFT_WRIST', 'SPIN'] as const;

  it('lands on the spot, whatever it does in the air', () => {
    for (const style of STYLES)
      for (const kind of kindsOf({ id: 1, role: 'AR', style }))
        for (const x of [-60, 0, 40])
          for (const len of [SPOT.from, 600, SPOT.to]) {
            const p = pickOf({ kind, length: lengthAt(len), at: { x, len } });
            const low = ballPath(p).reduce((a, b) => (b[1] < a[1] ? b : a));
            expect(Math.abs(low[0] * 100 - x)).toBeLessThan(8);
            expect(Math.abs((18.9 - low[2]) * 100 - len)).toBeLessThan(35);
          }
  });
  it('an off break comes in and a leg break goes away; the others are the other way round', () => {
    const goes = (kind: BallKind) => {
      const p = pickOf({ kind, length: 'GOOD', at: { x: 0, len: 600 } });
      return Math.sign(atBat(p) - atBat({ ...p, movementCm: 0, swingCm: 0 }));
    };
    for (const k of ['OFF_BREAK', 'GOOGLY', 'WRIST_SPIN', 'INSWING'] as const)
      expect(goes(k)).toBe(-1);
    for (const k of ['LEG_BREAK', 'CARROM', 'LEFT_SPIN', 'WRIST_GOOGLY', 'OUTSWING'] as const)
      expect(goes(k)).toBe(1);
  });
  it('a left arm bowls from the other side of the stumps, and still lands it on the spot', () => {
    const at = { x: 10, len: 600 };
    for (const kind of ['FAST', 'LEFT_SPIN', 'INSWING'] as const) {
      const path = ballPath(pickOf({ kind, length: 'GOOD', at, left: true }));
      const right = ballPath(pickOf({ kind, length: 'GOOD', at }));
      expect(path[0]?.[0]).toBe(-(right[0]?.[0] ?? 0));
      const low = path.reduce((a, b) => (b[1] < a[1] ? b : a));
      expect(Math.abs(low[0] * 100 - 10)).toBeLessThan(8);
    }
    const arm = (style: BowlStyle) => leftArm({ id: 1, role: 'PACE', style });
    expect([arm('LEFT_PACE'), arm('LEFT_WRIST'), arm('PACE'), arm('OFF')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  it('to a left-hander a spinner does the opposite, and the right arm comes from the other side', () => {
    const at = { x: 0, len: 600 };
    const goes = (kind: BallKind, flip: boolean) => {
      const p = pickOf({ kind, length: 'GOOD', at, ...(flip ? { flip } : {}) });
      return Math.sign(atBat(p) - atBat({ ...p, movementCm: 0, swingCm: 0 }));
    };
    for (const k of ['OFF_BREAK', 'LEG_BREAK', 'GOOGLY', 'LEFT_SPIN', 'WRIST_SPIN'] as const)
      expect(goes(k, true)).toBe(-goes(k, false));
    // In is in, for both.
    for (const k of ['INSWING', 'OUTSWING'] as const) expect(goes(k, true)).toBe(goes(k, false));
    const from = (d: Partial<Delivery>) =>
      Math.sign(ballPath(pickOf({ kind: 'FAST', length: 'GOOD', at, ...d }))[0]?.[0] ?? 0);
    expect([from({}), from({ flip: true }), from({ left: true })]).toEqual([-1, 1, 1]);
    expect(from({ left: true, flip: true })).toBe(-1);
  });
  it('the ball knows that a left-hander is on strike', () => {
    const lefty = {
      ...teams,
      YOU: { ...teams.YOU, bat: teams.YOU.bat.map((p, i) => ({ ...p, lefty: i === 0 })) },
    };
    expect(playTimed(3, 'YOU', [], 'NORMAL', lefty).next?.delivery?.flip).toBe(true);
    expect(playTimed(3, 'YOU', [], 'NORMAL', teams).next?.delivery?.flip).toBeUndefined();
    const bowls = { ...teams, COMPUTER: lefty.YOU };
    const one: TimedInput = {
      bowl: { kind: 'FAST', length: 'GOOD', meter: 0, at: { x: 5, len: 600 } },
    };
    expect(playTimed(3, 'COMPUTER', [one], 'NORMAL', bowls).log[0]?.delivery.flip).toBe(true);
  });
  it('swing curves in the air: the middle of the way is off the straight line', () => {
    const at = { x: 0, len: 600 };
    const mid = (kind: BallKind) => ballPath(pickOf({ kind, length: 'GOOD', at }))[20]?.[0] ?? 0;
    expect(mid('INSWING')).toBeGreaterThan(mid('FAST') + 0.1);
    expect(mid('OUTSWING')).toBeLessThan(mid('FAST') - 0.1);
  });
  it('nobody bowls a ball that is not his', () => {
    expect(kindsOf({ id: 1, role: 'SPIN', style: 'OFF' })).not.toContain('GOOGLY');
    expect(kindsOf({ id: 1, role: 'SPIN', style: 'LEG' })).not.toContain('OFF_BREAK');
    expect(kindsOf({ id: 1, role: 'PACE' })).toEqual([
      'FAST',
      'MEDIUM',
      'SLOWER',
      'INSWING',
      'OUTSWING',
    ]);
  });
  it('on green it goes where it was put; far down the leg side is a wide; at the toes a yorker', () => {
    const ball = (i: TimedInput) => playTimed(9, 'COMPUTER', [i]).log[0];
    expect(ball(put('FAST', 10, 640))?.delivery.at).toEqual({ x: 10, len: 640 });
    expect(ball(put('FAST', 10, 640, 40))?.delivery.at).not.toEqual({ x: 10, len: 640 });
    expect(ball(put('INSWING', -SPOT.x, 500))?.wide).toBe(true);
    const d = ball(put('INSWING', 0, 200))?.delivery;
    expect(d && isYorker(d)).toBe(true);
  });
  it('no spot wins by itself: moving the ball about is better than the same spot', () => {
    const runs = (next: (n: number) => TimedInput) => {
      let sum = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const inputs: TimedInput[] = [];
        for (;;) {
          const s = playTimed(seed * 97, 'COMPUTER', inputs);
          if (s.next?.batting !== 'COMPUTER') {
            sum += s.innings[0]?.runs ?? 0;
            break;
          }
          inputs.push(next(inputs.length));
        }
      }
      return sum / 400;
    };
    const kinds = kindsOf({ id: 1, role: 'PACE' });
    const k = (n: number) => kinds[(n * 2) % 5] ?? 'FAST';
    const lens = [200, 600, 900, 500];
    const moved = runs((n) => put(k(n), n % 2 ? 25 : -5, lens[n % 4] ?? 600));
    const still = runs((n) => put(k(n), 5, 600));
    const yorkers = runs((n) => put(k(n), 0, 200));
    const same = runs(() => put('FAST', 5, 600));
    expect(moved).toBeLessThan(still);
    expect(moved).toBeLessThan(yorkers);
    expect(still).toBeLessThan(same);
    expect(moved).toBeGreaterThan(7);
  });
});
