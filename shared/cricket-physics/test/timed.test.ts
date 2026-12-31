// The timing match's rules (docs/adr/0086).
import { describe, expect, it } from 'vitest';
import {
  BALL_KINDS,
  ballPath,
  canGoBehind,
  flightMs,
  LENGTHS,
  type Level,
  meterOf,
  pickOf,
  pickProblem,
  playTimed,
  pressMs,
  TIMED,
  type TimedInput,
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
const hit = (
  deltaMs: number,
  shot: 'GROUND' | 'BIG' | 'BEHIND' = 'BIG',
  way: Way = 'RIGHT',
): TimedInput => ({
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
    expect([0, -perfectMs, goodMs, -goodMs - 1, goodMs + 1, reachMs + 1].map(timingOf)).toEqual([
      'PERFECT',
      'PERFECT',
      'GOOD',
      'EARLY',
      'LATE',
      'MISSED',
    ]);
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
