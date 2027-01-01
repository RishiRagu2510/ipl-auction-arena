// A tournament match in 3D (docs/adr/0110): whose turn it is, what a move does, what each owner sees, and the
// result in the engine's own form. Pure but for the clock: each move takes the match as it is stored and returns it
// changed; the caller (timed-match.ts) locks and saves. The server works out every ball from what was sent;
// only the moment of a swing is taken from the player's device.
import type { TimedMoveRequest, TimedView } from '@arena/contracts';
import {
  type BatHalf,
  type BowlHalf,
  playTimedMatch,
  type Side,
  type TimedBall,
  type TimedInput,
  type TimedMatchState,
  type TimedState,
  type TimedTeam,
} from '@arena/cricket-physics';
import {
  type BallEvent,
  type BattingLine,
  type BowlingLine,
  coinToss,
  type InningsResult,
  type MatchResult,
  tossChoice,
} from '@arena/sim-engine';
import type { TimedRow } from '@arena/tournament';
import { HttpError } from '../http/errors';

/** Owner decision, 1 January 2027: 5 overs a side, all ten wickets. */
export const TIMED_OVERS = 5;
/** Between two owners, each has this long for his part of a ball: the last one may still be being shown to him. */
export const TIMED_TURN_MS = 75_000;
/** A match nobody has touched for this long is finished by the computer. */
export const TIMED_IDLE_MS = 5 * 60_000;
/** An owner who lets this many of his turns in a row pass is away: the computer plays for him. */
const AWAY_AFTER = 2;

export type Row = TimedRow<TimedInput>;
export interface Fixture {
  home: number;
  away: number;
}
type Turn = { who: number; what: 'TOSS' | 'BAT' | 'BOWL' | 'REVIEW' };

const other = (f: Fixture, id: number) => (id === f.home ? f.away : f.home);
/** The franchise the rules call YOU: the one owner, or of two the home side. */
const first = (m: Row, f: Fixture) => (m.humans.length === 2 ? f.home : (m.humans[0] as number));
const franchiseOf = (m: Row, f: Fixture, side: Side) =>
  side === 'YOU' ? first(m, f) : other(f, first(m, f));

/** Who wins the toss: a coin from the match's seed. */
export const tossWinner = (seed: number, f: Fixture): number =>
  coinToss(seed) === 'HEADS' ? f.home : f.away;

/** The match as far as the balls go. */
export function stateOf(m: Row, f: Fixture, seed: number, balls = m.balls): TimedMatchState {
  const you = first(m, f);
  const team = (id: number) => {
    const s = m.sides.find((x) => x.franchiseId === id);
    if (!s) throw new Error(`match ${m.matchNo}: no side for franchise ${id}`);
    return s as unknown as TimedTeam;
  };
  const batsFirst = m.choseTo === 'BAT' ? m.tossWinner : other(f, m.tossWinner);
  return playTimedMatch({
    seed,
    batsFirst: batsFirst === you ? 'YOU' : 'COMPUTER',
    inputs: balls,
    teams: { YOU: team(you), COMPUTER: team(other(f, you)) },
    surface: m.surface,
    rules: { overs: TIMED_OVERS, wickets: 10, both: m.humans.length === 2 },
  });
}

/** What the match waits for; null: nothing, it is over. */
export function turnOf(m: Row, f: Fixture, s: TimedMatchState | null): Turn | null {
  if (m.status === 'TOSS') return { who: m.tossWinner, what: 'TOSS' };
  const next = s?.now.next;
  if (!next) return null;
  const batting = franchiseOf(m, f, next.batting);
  if (m.humans.length === 1)
    return { who: m.humans[0] as number, what: next.batting === 'YOU' ? 'BAT' : 'BOWL' };
  if (!('bowl' in m.pending)) return { who: other(f, batting), what: 'BOWL' };
  if (!('bat' in m.pending)) return { who: batting, what: 'BAT' };
  return { who: other(f, batting), what: 'REVIEW' };
}

const away = (m: Row, id: number) => (m.missed[String(id)] ?? 0) >= AWAY_AFTER;
/** Twice as long before the first ball: both have the ground to open. */
const waits = (m: Row, now: number) =>
  m.humans.length === 2 ? now + TIMED_TURN_MS * (m.balls.length ? 1 : 2) : null;

function commit(m: Row, f: Fixture, seed: number, ball: TimedInput, now: number): Row {
  const balls = [...m.balls, ball];
  const done = stateOf(m, f, seed, balls).winner !== null;
  return {
    ...m,
    balls,
    pending: {},
    status: done ? 'DONE' : 'PLAYING',
    deadline: done ? null : waits({ ...m, balls }, now),
  };
}

/** One side's part of the ball, between two owners. `review`: the batter's answer to a decision against him. */
function half(
  m: Row,
  f: Fixture,
  seed: number,
  turn: Turn,
  part: { bowl?: BowlHalf; bat?: BatHalf; review?: boolean; next?: number },
  now: number,
): Row {
  if (turn.what === 'BOWL')
    return { ...m, pending: { bowl: part.bowl ?? 'COMPUTER' }, deadline: waits(m, now) };
  const bowl = m.pending.bowl as BowlHalf;
  const after = turn.what === 'BAT' ? part.next : (m.pending.next as number | undefined);
  const next = after === undefined ? {} : { next: after };
  if (turn.what === 'BAT') {
    const ball: TimedInput = { bowl, bat: part.bat === undefined ? 'COMPUTER' : part.bat, ...next };
    const last = stateOf(m, f, seed, [...m.balls, ball]).last;
    const may = last?.lbw?.may ? franchiseOf(m, f, last.lbw.may) : null;
    // Turned down, and the bowler may have it looked at: he is asked.
    if (may !== null && may !== turn.who && bowl !== 'COMPUTER')
      return { ...m, pending: { bowl, bat: ball.bat, ...next }, deadline: waits(m, now) };
    return commit(m, f, seed, { ...ball, ...(part.review ? { review: true } : {}) }, now);
  }
  return commit(
    m,
    f,
    seed,
    { bowl, bat: m.pending.bat as BatHalf, ...next, ...(part.review ? { review: true } : {}) },
    now,
  );
}

/** The computer plays on for whoever is away, until somebody who is there has to do something. */
function goOn(m: Row, f: Fixture, seed: number, now: number): Row {
  let x = m;
  while (x.status === 'PLAYING' && x.humans.length === 2) {
    const turn = turnOf(x, f, stateOf(x, f, seed));
    if (!turn || !away(x, turn.who)) break;
    x = half(x, f, seed, turn, {}, now);
  }
  return x;
}

const chosen = (m: Row, choseTo: 'BAT' | 'BOWL', now: number): Row => ({
  ...m,
  choseTo,
  status: 'PLAYING',
  deadline: waits(m, now),
});

/** A new match; the computer, if it wins the toss, chooses at once. */
export function begin(
  m: Pick<Row, 'matchNo' | 'humans' | 'sides' | 'surface'>,
  f: Fixture,
  seed: number,
  now: number,
): Row {
  const row: Row = {
    ...m,
    status: 'TOSS',
    tossWinner: tossWinner(seed, f),
    choseTo: null,
    balls: [],
    pending: {},
    missed: {},
    deadline: null,
    touchedAt: now,
  };
  return m.humans.includes(row.tossWinner)
    ? { ...row, deadline: waits(row, now) }
    : chosen(row, tossChoice(seed), now);
}

export function choose(m: Row, franchise: number, choseTo: 'BAT' | 'BOWL', now: number): Row {
  if (m.status !== 'TOSS') throw new HttpError('HAND_CLOSED');
  if (m.tossWinner !== franchise) throw new HttpError('HAND_REFUSED');
  return { ...chosen(m, choseTo, now), touchedAt: now };
}

/** An owner's part of ball number `ball`. */
export function move(
  m: Row,
  f: Fixture,
  seed: number,
  franchise: number,
  body: TimedMoveRequest,
  now: number,
): Row {
  if (!m.humans.includes(franchise)) throw new HttpError('HAND_REFUSED');
  if (m.status !== 'PLAYING' || body.ball !== m.balls.length) throw new HttpError('HAND_CLOSED');
  const turn = turnOf(m, f, stateOf(m, f, seed));
  if (turn?.who !== franchise) throw new HttpError('HAND_CLOSED');
  const bowl = body.bowl as BowlHalf | undefined;
  const bat = body.bat as BatHalf | undefined;
  if (
    (turn.what === 'BOWL' && bowl === undefined) ||
    (turn.what === 'BAT' && bat === undefined) ||
    (turn.what === 'REVIEW' && body.review === undefined)
  )
    throw new HttpError('HAND_REFUSED');
  const here: Row = { ...m, touchedAt: now, missed: { ...m.missed, [String(franchise)]: 0 } };
  const review = body.review ? { review: true as const } : {};
  const next = body.next === undefined ? {} : { next: body.next };
  if (m.humans.length === 1)
    return commit(
      here,
      f,
      seed,
      turn.what === 'BAT'
        ? {
            bat: bat as BatHalf,
            ...review,
            ...next,
            ...(body.openers ? { openers: body.openers } : {}),
          }
        : { bowl: bowl as BowlHalf, ...review },
      now,
    );
  const part = {
    ...(bowl ? { bowl } : {}),
    ...(bat === undefined ? {} : { bat }),
    ...review,
    ...next,
  };
  return goOn(half(here, f, seed, turn, part, now), f, seed, now);
}

/** Two owners: the clock runs, so that neither waits for the other for ever. */
export const isLate = (m: Row, now: number): boolean =>
  m.status !== 'DONE' && m.deadline !== null && now >= m.deadline;

/** The time is up: the computer does it for whoever is late. */
export function late(m: Row, f: Fixture, seed: number, now: number): Row {
  const turn = turnOf(m, f, m.status === 'TOSS' ? null : stateOf(m, f, seed));
  if (!turn) return m;
  const missed = { ...m.missed, [String(turn.who)]: (m.missed[String(turn.who)] ?? 0) + 1 };
  const x = { ...m, missed };
  return goOn(
    turn.what === 'TOSS' ? chosen(x, tossChoice(seed), now) : half(x, f, seed, turn, {}, now),
    f,
    seed,
    now,
  );
}

/** He is here again: from his next turn on he plays himself. */
export const back = (m: Row, franchise: number, now: number): Row => {
  if (!m.humans.includes(franchise)) throw new HttpError('HAND_REFUSED');
  return { ...m, missed: { ...m.missed, [String(franchise)]: 0 }, touchedAt: now };
};

/** Left alone, or the creator simulates the rest: the computer finishes it from where it stands. */
export function finish(m: Row, f: Fixture, seed: number, now: number): Row {
  let x = m.status === 'TOSS' ? chosen(m, tossChoice(seed), now) : m;
  while (x.status === 'PLAYING') {
    const turn = turnOf(x, f, stateOf(x, f, seed)) as Turn;
    x =
      x.humans.length === 2
        ? half(x, f, seed, turn, {}, now)
        : commit(x, f, seed, turn.what === 'BAT' ? { bat: 'COMPUTER' } : { bowl: 'COMPUTER' }, now);
  }
  return x;
}

const KIND = { BOWLED: 'bowled', LBW: 'lbw', RUN_OUT: 'run out' } as const;
const kindOf = (b: TimedBall) =>
  b.out === null
    ? null
    : b.out === 'CAUGHT'
      ? b.own
        ? 'caught and bowled'
        : 'caught'
      : KIND[b.out];

/** An innings of the 3D match as the scorecard has it, and its balls. */
function innings(
  s: TimedState,
  no: 1 | 2,
  nameOf: (side: Side) => number,
): { result: InningsResult; events: BallEvent[] } {
  const batting = new Map<number, BattingLine>();
  const bowling = new Map<number, BowlingLine>();
  const bat = (playerId: number) => {
    const l = batting.get(playerId) ?? { playerId, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batting.set(playerId, l);
    return l;
  };
  const events: BallEvent[] = [];
  const fallOfWickets: InningsResult['fallOfWickets'] = [];
  let [runs, legalBalls, wides] = [0, 0, 0];
  for (const b of s.log.filter((x) => x.innings === no)) {
    const [batter, nonStriker, bowler] = [b.batter, b.partner, b.bowler] as [
      number,
      number,
      number,
    ];
    const line = bat(batter);
    bat(nonStriker);
    const his = bowling.get(bowler) ?? {
      playerId: bowler,
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      wides: 0,
      noballs: 0,
    };
    bowling.set(bowler, his);
    const kind = kindOf(b);
    const credited = kind !== null && b.out !== 'RUN_OUT';
    runs += b.runs;
    his.runs += b.runs;
    if (b.wide) {
      wides += b.runs;
      his.wides += 1;
    } else {
      legalBalls++;
      his.legalBalls++;
      line.balls++;
      line.runs += b.runs;
      if (b.runs === 4) line.fours++;
      if (b.runs === 6) line.sixes++;
    }
    if (kind) {
      line.out = { kind, bowler };
      if (credited) his.wickets++;
      fallOfWickets.push({ wicket: fallOfWickets.length + 1, runs, legalBalls, playerOut: batter });
    }
    events.push({
      innings: no,
      over: b.over,
      kind: b.wide ? 'WIDE' : 'LEGAL',
      batter,
      nonStriker,
      bowler,
      batRuns: b.wide ? 0 : b.runs,
      extras: { wides: b.wide ? b.runs : 0, noballs: 0, byes: 0, legbyes: 0 },
      freeHit: false,
      ...(kind ? { wicket: { kind, playerOut: batter, bowlerCredited: credited } } : {}),
    });
  }
  const now = s.innings[no - 1];
  return {
    events,
    result: {
      franchiseId: nameOf(now?.batting ?? 'YOU'),
      runs,
      wickets: fallOfWickets.length,
      legalBalls,
      extras: { wides, noballs: 0, byes: 0, legbyes: 0 },
      batting: [...batting.values()],
      bowling: [...bowling.values()],
      fallOfWickets,
    },
  };
}

/** The finished match as every other match is stored. */
export function resultOf(m: Row, f: Fixture, seed: number): MatchResult {
  const s = stateOf(m, f, seed);
  if (s.winner === null || m.choseTo === null) throw new Error(`match ${m.matchNo} is not over`);
  const nameOf = (side: Side) => franchiseOf(m, f, side);
  const both = (p: TimedState) => {
    const [a, b] = [innings(p, 1, nameOf), innings(p, 2, nameOf)];
    return {
      innings: [a.result, b.result] as [InningsResult, InningsResult],
      events: [...a.events, ...b.events],
    };
  };
  const [main, ...supers] = s.parts.map(both);
  const [one, two] = (main as ReturnType<typeof both>).innings;
  const winner = nameOf(s.winner);
  return {
    seed,
    toss: { winner: m.tossWinner, choseTo: m.choseTo },
    innings: [one, two],
    events: (main as ReturnType<typeof both>).events,
    impact: [],
    superOvers: supers,
    result: supers.length
      ? {
          kind: 'TIE',
          winner,
          superOverWinner: winner,
          ...(s.coin ? { decidedBy: 'COIN' as const } : {}),
        }
      : two.runs > one.runs
        ? { kind: 'WIN', winner, byWickets: 10 - two.wickets }
        : { kind: 'WIN', winner, byRuns: one.runs - two.runs },
    overs: TIMED_OVERS,
  };
}

/** What a member of the league sees of it. */
export function viewOf(
  m: Row,
  f: Fixture & { stage: TimedView['stage'] },
  seed: number,
  franchise: number,
  paused: boolean,
): TimedView {
  const s = m.status === 'TOSS' ? null : stateOf(m, f, seed);
  const turn = turnOf(m, f, s);
  return {
    matchNo: m.matchNo,
    stage: f.stage,
    home: f.home,
    away: f.away,
    status: m.status,
    paused,
    deadline: paused ? null : m.deadline,
    myFranchise: franchise,
    humans: m.humans,
    myTurn: turn?.who === franchise && m.humans.includes(franchise) ? turn.what : null,
    toss: { winner: m.tossWinner, choseTo: m.choseTo },
    surface: m.surface,
    seed,
    overs: TIMED_OVERS,
    sides: m.sides as TimedView['sides'],
    played: m.balls as TimedView['played'],
    pending: 'bowl' in m.pending ? (m.pending as TimedView['pending']) : null,
    computerFor: m.humans.filter((id) => away(m, id)),
    innings: (s?.now.innings ?? []).map((i) => ({
      franchiseId: franchiseOf(m, f, i.batting),
      runs: i.runs,
      wickets: i.wickets,
      balls: i.balls,
    })),
    superOver: s ? s.parts.length - 1 : 0,
    winner: s?.winner ? franchiseOf(m, f, s.winner) : null,
  };
}
