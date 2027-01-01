// Tournament matches in 3D (docs/adr/0110): the server works every ball out, a match in any state can be
// finished, and its card passes the same checks as a simulated one. No database.
import { TimedMoveRequest, TimedView } from '@arena/contracts';
import { BALL_KINDS, type BatHalf, kindsOf, type TimedPlayer } from '@arena/cricket-physics';
import { matchLines, scorecardProblems } from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import {
  back,
  begin,
  choose,
  finish,
  isLate,
  late,
  move,
  type Row,
  resultOf,
  stateOf,
  TIMED_OVERS,
  TIMED_TURN_MS,
  turnOf,
  viewOf,
} from '../src/services/timed-moves';

const f = { home: 3, away: 8, stage: 'LEAGUE' as const };
const side = (franchiseId: number) => {
  const man = (n: number, role: TimedPlayer['role']) => ({
    id: franchiseId * 100 + n,
    name: `Player ${franchiseId * 100 + n}`,
    role,
    star: n === 1 || n === 9,
  });
  const bat = Array.from({ length: 11 }, (_, i) =>
    man(i + 1, i < 5 ? 'BAT' : i < 7 ? 'AR' : i < 9 ? 'SPIN' : 'PACE'),
  );
  return { franchiseId, bat, bowl: bat.slice(5) };
};
const start = (humans: number[], seed: number, now = 0) => {
  let m = begin({ matchNo: 5, humans, sides: [side(3), side(8)], surface: 'DRY' }, f, seed, now);
  if (m.status === 'TOSS') m = choose(m, m.tossWinner, seed % 2 ? 'BAT' : 'BOWL', now);
  return m;
};
const bowlOf = (n: number) => ({
  kind: BALL_KINDS[n % 4] as (typeof BALL_KINDS)[number],
  length: 'GOOD' as const,
  at: { x: (n % 5) * 10 - 20, len: 500 + (n % 4) * 90 },
  kph: 120,
  much: 100,
});
const batOf = (n: number): BatHalf =>
  n % 11 === 0
    ? null
    : {
        shot: n % 3 ? 'BIG' : 'GROUND',
        way: n % 2 ? 'LEFT' : 'RIGHT',
        deltaMs: ((n * 37) % 240) - 120,
        aim: ((n * 53) % 160) - 80,
      };
/** Plays one turn as whoever it is. */
const step = (m: Row, seed: number, n: number, now = 0) => {
  const t = turnOf(m, f, stateOf(m, f, seed));
  if (!t) throw new Error('over');
  return move(
    m,
    f,
    seed,
    t.who,
    {
      ball: m.balls.length,
      ...(t.what === 'BOWL' ? { bowl: bowlOf(n) } : {}),
      ...(t.what === 'BAT' ? { bat: batOf(n) as never } : {}),
      review: n % 2 === 0,
      // The last of those to come, and my own openers now and then.
      ...(t.what === 'BAT'
        ? {
            next: stateOf(m, f, seed).now.next?.waiting?.at(-1),
            ...(n % 3 === 0 ? { openers: [t.who * 100 + 4, t.who * 100 + 3] } : {}),
          }
        : {}),
    },
    now,
  );
};

describe('a tournament match in 3D', () => {
  let [ties, allOut] = [0, 0];
  for (const humans of [[3], [8], [3, 8]])
    it(`${humans.length === 2 ? 'two owners' : `franchise ${humans[0]}`}: 5 overs a side, and a sound card every time`, () => {
      let reviews = 0;
      for (let seed = 1; seed <= 120; seed++) {
        let m = start(humans, seed * 104729);
        for (let n = seed; m.status !== 'DONE'; n++) {
          if (n - seed > 400) throw new Error('never over');
          const t = turnOf(m, f, stateOf(m, f, seed * 104729));
          if (t?.what === 'REVIEW') reviews++;
          m = step(m, seed * 104729, n);
        }
        const r = resultOf(m, f, seed * 104729);
        expect(scorecardProblems(r)).toEqual([]);
        expect(r.overs).toBe(TIMED_OVERS);
        for (const i of r.innings) {
          expect(i.legalBalls).toBeLessThanOrEqual(30);
          for (const b of i.bowling) expect(b.legalBalls).toBeLessThanOrEqual(6);
          if (i.wickets === 10) allOut++;
        }
        if (r.superOvers.length) ties++;
        expect(matchLines(r).length).toBeGreaterThan(5);
        const v = viewOf(m, f, seed * 104729, 3, false);
        expect(TimedView.safeParse(JSON.parse(JSON.stringify(v))).error).toBeUndefined();
        expect(v.winner).toBe('winner' in r.result ? r.result.winner : null);
      }
      if (humans.length === 2) expect(reviews).toBeGreaterThan(0);
    });

  it('some of them went to a Super Over, and some sides were all out', () => {
    expect(ties).toBeGreaterThan(0);
    expect(allOut).toBeGreaterThan(0);
  });

  it('left alone at any point, the computer finishes it from where it stands', () => {
    for (const humans of [[3], [3, 8]])
      for (const after of [0, 1, 7, 30, 45]) {
        let m = start(humans, 99);
        for (let n = 0; n < after && m.status !== 'DONE'; n++) m = step(m, 99, n);
        const over = finish(m, f, 99, 0);
        expect(over.status).toBe('DONE');
        expect(over.balls.slice(0, m.balls.length)).toEqual(m.balls);
        expect(scorecardProblems(resultOf(over, f, 99))).toEqual([]);
      }
    const waiting = begin(
      { matchNo: 5, humans: [3, 8], sides: [side(3), side(8)], surface: 'FLAT' },
      f,
      7,
      0,
    );
    expect(finish(waiting, f, 7, 0).status).toBe('DONE');
  });

  it('only the one whose turn it is moves, once, and the computer’s half is not his to send', () => {
    const m = start([3, 8], 5);
    const t = turnOf(m, f, stateOf(m, f, 5)) as { who: number };
    const idle = t.who === 3 ? 8 : 3;
    expect(() => move(m, f, 5, idle, { ball: 0, bat: null }, 0)).toThrow('HAND_CLOSED');
    expect(() => move(m, f, 5, 1, { ball: 0, bowl: bowlOf(0) }, 0)).toThrow('HAND_REFUSED');
    expect(() => move(m, f, 5, t.who, { ball: 1, bowl: bowlOf(0) }, 0)).toThrow('HAND_CLOSED');
    expect(() => move(m, f, 5, t.who, { ball: 0, bat: null }, 0)).toThrow('HAND_REFUSED');
    const sent = move(m, f, 5, t.who, { ball: 0, bowl: bowlOf(0) }, 0);
    expect(() => move(sent, f, 5, t.who, { ball: 0, bowl: bowlOf(1) }, 0)).toThrow('HAND_CLOSED');
    // The batter sees what comes; nobody is told it is his turn but him.
    expect(viewOf(sent, f, 5, idle, false)).toMatchObject({
      myTurn: 'BAT',
      pending: { bowl: bowlOf(0) },
    });
    expect(viewOf(sent, f, 5, t.who, false).myTurn).toBeNull();
  });

  it('who is late is played for; twice running and he is away, until he says he is back', () => {
    let m = start([3, 8], 11, 1000);
    expect(isLate(m, 1000 + 2 * TIMED_TURN_MS - 1)).toBe(false);
    const bowler = (turnOf(m, f, stateOf(m, f, 11)) as { who: number }).who;
    const batter = bowler === 3 ? 8 : 3;
    for (let n = 0; n < 2; n++) {
      expect(isLate(m, (m.deadline as number) + 1)).toBe(true);
      m = late(m, f, 11, (m.deadline as number) + 1);
      expect(turnOf(m, f, stateOf(m, f, 11))).toEqual({ who: batter, what: 'BAT' });
      m = move(m, f, 11, batter, { ball: m.balls.length, bat: null }, 0);
    }
    // Away: his balls come at once.
    expect(viewOf(m, f, 11, batter, false).computerFor).toEqual([bowler]);
    expect(turnOf(m, f, stateOf(m, f, 11))?.who).toBe(batter);
    m = back(m, bowler, 0);
    m = move(m, f, 11, batter, { ball: m.balls.length, bat: null }, 0);
    expect(turnOf(m, f, stateOf(m, f, 11))).toEqual({ who: bowler, what: 'BOWL' });
    // Against the computer nobody waits, so there is no clock.
    expect(start([3], 11).deadline).toBeNull();
  });

  it('takes every kind of ball the rules know', () => {
    const m = start([3, 8], 2);
    const who = (turnOf(m, f, stateOf(m, f, 2)) as { who: number }).who;
    for (const style of ['PACE', 'OFF', 'LEG', 'LEFT_ORTHODOX', 'LEFT_WRIST', 'SPIN'] as const)
      for (const kind of kindsOf({ id: 1, role: 'AR', style })) {
        const body = TimedMoveRequest.parse({ ball: 0, bowl: { ...bowlOf(0), kind } });
        expect(move(m, f, 2, who, body, 0).pending).toMatchObject({ bowl: { kind } });
      }
  });
});
