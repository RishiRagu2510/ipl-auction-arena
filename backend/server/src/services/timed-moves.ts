// A tournament match in 3D (docs/adr/0110): whose turn it is, what a move does, what each owner sees, and the
// result in the engine's own form. Pure but for the clock: each move takes the match as it is stored and returns it
// changed; the caller (timed-match.ts) locks and saves. The server works out every ball from what was sent;
// only the moment of a swing is taken from the player's device.
import type { TimedMoveRequest, TimedTossRequest, TimedView } from '@arena/contracts';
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
type Turn = { who: number; what: 'CALL' | 'TOSS' | 'NEXT' | 'BAT' | 'BOWL' | 'REVIEW' };
/** What matches begin with now: the computer's bowlers overstep too. */
const RULES = 2;
/** An owner may pause: for so long against the computer, and for so long while another owner waits. */
export const TIMED_PAUSE_MS = { alone: 30 * 60_000, two: 5 * 60_000 } as const;

const other = (f: Fixture, id: number) => (id === f.home ? f.away : f.home);
/** The franchise the rules call YOU: the one owner, or of two the home side. */
const first = (m: Row, f: Fixture) => (m.humans.length === 2 ? f.home : (m.humans[0] as number));
const franchiseOf = (m: Row, f: Fixture, side: Side) =>
  side === 'YOU' ? first(m, f) : other(f, first(m, f));

/** What is known of the ball to come before it is bowled: who came in, and who was brought on. */
const sofar = (m: Row): TimedInput[] => {
  const { comes, impact } = m.pending as TimedInput;
  return comes === undefined && impact === undefined
    ? []
    : [{ ...(comes === undefined ? {} : { comes }), ...(impact ? { impact } : {}) }];
};

/** The match as far as the balls go. */
export function stateOf(
  m: Row,
  f: Fixture,
  seed: number,
  balls: readonly TimedInput[] = [...m.balls, ...sofar(m)],
): TimedMatchState {
  const you = first(m, f);
  const team = (id: number) => {
    const s = m.sides.find((x) => x.franchiseId === id);
    if (!s) throw new Error(`match ${m.matchNo}: no side for franchise ${id}`);
    return s as unknown as TimedTeam;
  };
  const winner = m.tossWinner ?? f.home;
  const batsFirst = m.choseTo === 'BAT' ? winner : other(f, winner);
  return playTimedMatch({
    seed,
    batsFirst: batsFirst === you ? 'YOU' : 'COMPUTER',
    inputs: balls,
    teams: { YOU: team(you), COMPUTER: team(other(f, you)) },
    surface: m.surface,
    rules: {
      overs: TIMED_OVERS,
      wickets: 10,
      both: m.humans.length === 2,
      noBalls: m.rules >= RULES,
    },
  });
}

/** What the match waits for; null: nothing, it is over. */
export function turnOf(m: Row, f: Fixture, s: TimedMatchState | null): Turn | null {
  if (m.status === 'TOSS')
    return m.tossWinner === null
      ? { who: m.caller ?? (m.humans[0] as number), what: 'CALL' }
      : { who: m.tossWinner, what: 'TOSS' };
  const next = s?.now.next;
  if (!next) return null;
  const batting = franchiseOf(m, f, next.batting);
  if (m.humans.length === 1)
    return { who: m.humans[0] as number, what: next.batting === 'YOU' ? 'BAT' : 'BOWL' };
  if (next.choose) return { who: batting, what: 'NEXT' };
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
  part: { bowl?: BowlHalf; bat?: BatHalf; review?: boolean; next?: number; comes?: number },
  now: number,
): Row {
  // Nobody named: the next in the order.
  if (turn.what === 'NEXT')
    return { ...m, pending: { ...m.pending, comes: part.comes ?? 0 }, deadline: waits(m, now) };
  if (turn.what === 'BOWL')
    return {
      ...m,
      pending: { ...m.pending, bowl: part.bowl ?? 'COMPUTER' },
      deadline: waits(m, now),
    };
  const lead = sofar(m)[0] ?? {};
  const bowl = m.pending.bowl as BowlHalf;
  const after = turn.what === 'BAT' ? part.next : (m.pending.next as number | undefined);
  const next = after === undefined ? {} : { next: after };
  if (turn.what === 'BAT') {
    const ball: TimedInput = {
      ...lead,
      bowl,
      bat: part.bat === undefined ? 'COMPUTER' : part.bat,
      ...next,
    };
    const last = stateOf(m, f, seed, [...m.balls, ball]).last;
    const may = last?.lbw?.may ? franchiseOf(m, f, last.lbw.may) : null;
    // Turned down, and the bowler may have it looked at: he is asked.
    if (may !== null && may !== turn.who && bowl !== 'COMPUTER')
      return { ...m, pending: { ...m.pending, bat: ball.bat, ...next }, deadline: waits(m, now) };
    return commit(m, f, seed, { ...ball, ...(part.review ? { review: true } : {}) }, now);
  }
  return commit(
    m,
    f,
    seed,
    {
      ...lead,
      bowl,
      bat: m.pending.bat as BatHalf,
      ...next,
      ...(part.review ? { review: true } : {}),
    },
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

/** A new match: it begins with the toss. */
export function begin(
  m: Pick<Row, 'matchNo' | 'humans' | 'sides' | 'surface'>,
  f: Fixture,
  now: number,
): Row {
  const row: Row = {
    ...m,
    status: 'TOSS',
    // The visitors call, as in hand cricket; against the computer its owner does.
    caller: m.humans.includes(f.away) ? f.away : (m.humans[0] as number),
    call: null,
    tossWinner: null,
    choseTo: null,
    balls: [],
    pending: {},
    missed: {},
    deadline: null,
    touchedAt: now,
    pausedBy: null,
    pausedUntil: null,
    rules: RULES,
  };
  return { ...row, deadline: waits(row, now) };
}

/** The coin lands: the winner chooses, or the computer does at once. */
function called(m: Row, f: Fixture, seed: number, call: 'HEADS' | 'TAILS', now: number): Row {
  const caller = m.caller ?? (m.humans[0] as number);
  const tossWinner = call === coinToss(seed) ? caller : other(f, caller);
  const row: Row = { ...m, call, tossWinner };
  return m.humans.includes(tossWinner)
    ? { ...row, deadline: waits(row, now) }
    : chosen(row, tossChoice(seed), now);
}

export function toss(
  m: Row,
  f: Fixture,
  seed: number,
  franchise: number,
  body: TimedTossRequest,
  now: number,
): Row {
  if (m.status !== 'TOSS') throw new HttpError('HAND_CLOSED');
  const turn = turnOf(m, f, null);
  if (turn?.who !== franchise || turn.what !== ('call' in body ? 'CALL' : 'TOSS'))
    throw new HttpError('HAND_REFUSED');
  return {
    ...('call' in body ? called(m, f, seed, body.call, now) : chosen(m, body.choseTo, now)),
    touchedAt: now,
  };
}

const going = { pausedBy: null, pausedUntil: null };
/** Paused, and not for longer than it may be. */
export const isPaused = (m: Row, now: number): boolean =>
  m.pausedUntil !== null && now < m.pausedUntil;
/** A pause has run its time: the clock goes on. */
export const pauseOver = (m: Row, now: number): boolean =>
  m.pausedUntil !== null && now >= m.pausedUntil && m.status !== 'DONE';
export const goesOn = (m: Row, now: number): Row => ({
  ...m,
  ...going,
  touchedAt: now,
  deadline: m.status === 'DONE' ? null : waits(m, now),
});
/** An owner stops the match or, either of them, lets it go on. Not while a ball is being played. */
export function pause(m: Row, franchise: number, paused: boolean, now: number): Row {
  if (!m.humans.includes(franchise)) throw new HttpError('HAND_REFUSED');
  if (m.status === 'DONE') throw new HttpError('HAND_CLOSED');
  if (!paused) return isPaused(m, now) ? goesOn(m, now) : m;
  if (isPaused(m, now)) return m;
  if ('bowl' in m.pending) throw new HttpError('HAND_CLOSED');
  return {
    ...m,
    pausedBy: franchise,
    pausedUntil: now + (m.humans.length === 2 ? TIMED_PAUSE_MS.two : TIMED_PAUSE_MS.alone),
    deadline: null,
    touchedAt: now,
  };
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
  if (m.humans.length === 2 && isPaused(m, now)) throw new HttpError('HAND_CLOSED');
  const state = stateOf(m, f, seed);
  const turn = turnOf(m, f, state);
  const mySide: Side = franchise === first(m, f) ? 'YOU' : 'COMPUTER';
  /** The Impact Player the rules let me bring on now. */
  const fits =
    body.impact !== undefined &&
    state.now.next?.impact?.[mySide]?.some(
      (o) => o.in === body.impact?.in && o.outs.includes(body.impact.out),
    ) === true;
  if (body.impact && !fits) throw new HttpError('HAND_REFUSED');
  // Between two owners by itself, and whoever's turn it is; the clock stays as it is.
  if (body.impact && m.humans.length === 2) {
    if ('bowl' in m.pending) throw new HttpError('HAND_CLOSED');
    const made = (m.pending.impact as TimedInput['impact']) ?? [];
    return { ...m, touchedAt: now, pending: { ...m.pending, impact: [...made, body.impact] } };
  }
  if (turn?.who !== franchise) throw new HttpError('HAND_CLOSED');
  const bowl = body.bowl as BowlHalf | undefined;
  const bat = body.bat as BatHalf | undefined;
  if (
    (turn.what === 'BOWL' && bowl === undefined) ||
    (turn.what === 'BAT' && bat === undefined) ||
    (turn.what === 'NEXT' && body.comes === undefined) ||
    (turn.what === 'REVIEW' && body.review === undefined)
  )
    throw new HttpError('HAND_REFUSED');
  const here: Row = {
    ...m,
    ...going,
    touchedAt: now,
    missed: { ...m.missed, [String(franchise)]: 0 },
  };
  const review = body.review ? { review: true as const } : {};
  const next = body.next === undefined ? {} : { next: body.next };
  const comes = body.comes === undefined ? {} : { comes: body.comes };
  /** Against the computer all of it comes with the ball. */
  const lead = { ...comes, ...(body.impact ? { impact: [body.impact] } : {}) };
  if (m.humans.length === 1)
    return commit(
      here,
      f,
      seed,
      turn.what === 'BAT'
        ? {
            ...lead,
            bat: bat as BatHalf,
            ...review,
            ...next,
            ...(body.openers ? { openers: body.openers } : {}),
          }
        : { ...lead, bowl: bowl as BowlHalf, ...review },
      now,
    );
  const part = {
    ...comes,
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
  /** Before the call the computer calls; once the coin is down it chooses. */
  const tossed = (x: Row) =>
    x.tossWinner === null
      ? called(x, f, seed, tossChoice(seed) === 'BAT' ? 'HEADS' : 'TAILS', now)
      : chosen(x, tossChoice(seed), now);
  const turn = turnOf(m, f, m.status === 'TOSS' ? null : stateOf(m, f, seed));
  if (!turn) return m;
  const missed = { ...m.missed, [String(turn.who)]: (m.missed[String(turn.who)] ?? 0) + 1 };
  const x = { ...m, missed };
  return goOn(
    turn.what === 'CALL' || turn.what === 'TOSS' ? tossed(x) : half(x, f, seed, turn, {}, now),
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
  const y = m.status === 'TOSS' && m.tossWinner === null ? called(m, f, seed, 'HEADS', now) : m;
  let x: Row = { ...(y.status === 'TOSS' ? chosen(y, tossChoice(seed), now) : y), ...going };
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
  let [runs, legalBalls, wides, noballs] = [0, 0, 0, 0];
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
    const extra = b.noball ? 1 : 0;
    runs += b.runs + extra;
    his.runs += b.runs + extra;
    noballs += extra;
    his.noballs += extra;
    if (b.wide) {
      wides += b.runs;
      his.wides += 1;
    } else {
      // A no-ball is faced, but is not one of the over.
      legalBalls += 1 - extra;
      his.legalBalls += 1 - extra;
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
      kind: b.wide ? 'WIDE' : b.noball ? 'NOBALL' : 'LEGAL',
      batter,
      nonStriker,
      bowler,
      batRuns: b.wide ? 0 : b.runs,
      extras: { wides: b.wide ? b.runs : 0, noballs: extra, byes: 0, legbyes: 0 },
      freeHit: b.free === true,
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
      extras: { wides, noballs, byes: 0, legbyes: 0 },
      batting: [...batting.values()],
      bowling: [...bowling.values()],
      fallOfWickets,
    },
  };
}

/** The finished match as every other match is stored. */
export function resultOf(m: Row, f: Fixture, seed: number): MatchResult {
  const s = stateOf(m, f, seed);
  if (s.winner === null || m.choseTo === null || m.tossWinner === null)
    throw new Error(`match ${m.matchNo} is not over`);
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
    impact: (s.parts[0]?.swaps ?? []).map(({ side, ...x }) => ({
      franchiseId: nameOf(side),
      ...x,
    })),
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
  now = Date.now(),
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
    toss: {
      caller: m.caller,
      call: m.call,
      coin: m.call === null ? null : coinToss(seed),
      winner: m.tossWinner,
      choseTo: m.choseTo,
    },
    pause:
      m.pausedBy !== null && m.pausedUntil !== null && isPaused(m, now)
        ? { by: m.pausedBy, until: m.pausedUntil }
        : null,
    noBalls: m.rules >= RULES,
    surface: m.surface,
    // Not before the call: the coin comes from it.
    seed: m.tossWinner === null ? 0 : seed,
    overs: TIMED_OVERS,
    sides: m.sides as TimedView['sides'],
    played: m.balls as TimedView['played'],
    pending: Object.keys(m.pending).length ? (m.pending as TimedView['pending']) : null,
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
