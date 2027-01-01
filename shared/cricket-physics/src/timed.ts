// The timing match (trial; docs/adr/0086): 2 overs a side against the computer. Batting, press as the ball
// arrives; bowling, choose a ball and stop the meter. Pure: a match is its seed, who bats first and the
// player's inputs, one a ball, replayed the same every time. Percentages are whole numbers.
import { atBat, atStumps, lineThrough, lineTo, type Pick } from './delivery';
import {
  apart,
  type Dismissal,
  edged,
  FIELDERS,
  type Fielder,
  fielded,
  fieldFor,
  fieldProblem,
  isDeep,
  named,
} from './field';

/** What the pitch does (docs/adr/0106): nothing; helps the bat; the fast bowlers; the spinners. */
export const SURFACES = ['NORMAL', 'FLAT', 'GREEN', 'DRY'] as const;
export type Surface = (typeof SURFACES)[number];

export const BALL_KINDS = ['FAST', 'SLOWER', 'YORKER', 'SPIN'] as const;
export type BallKind =
  | (typeof BALL_KINDS)[number]
  | 'MEDIUM'
  | 'INSWING'
  | 'OUTSWING'
  | 'FLIGHTED'
  | 'QUICKER'
  | 'OFF_BREAK'
  | 'CARROM'
  | 'ARM_BALL'
  | 'LEG_BREAK'
  | 'GOOGLY'
  | 'FLIPPER'
  | 'LEFT_SPIN'
  | 'WRIST_SPIN'
  | 'WRIST_GOOGLY';
/**
 * Every ball: its pace, how far it turns off the pitch and swings in the air (cm, positive: away from a
 * right-hander), and the ball it is meant to be taken for.
 */
export const BALLS: Record<
  BallKind,
  { kph: number; move: number; swing: number; spin: boolean; after?: readonly BallKind[] }
> = {
  FAST: { kph: 140, move: 4, swing: 0, spin: false },
  MEDIUM: { kph: 122, move: 4, swing: 0, spin: false, after: ['FAST'] },
  SLOWER: { kph: 104, move: 4, swing: 0, spin: false, after: ['FAST', 'INSWING', 'OUTSWING'] },
  YORKER: { kph: 136, move: 4, swing: 0, spin: false },
  INSWING: { kph: 134, move: -3, swing: -60, spin: false, after: ['OUTSWING'] },
  OUTSWING: { kph: 134, move: 3, swing: 60, spin: false, after: ['INSWING'] },
  SPIN: { kph: 84, move: 26, swing: 0, spin: true },
  FLIGHTED: { kph: 74, move: 20, swing: 0, spin: true, after: ['QUICKER', 'SPIN'] },
  QUICKER: { kph: 97, move: 8, swing: 0, spin: true, after: ['SPIN', 'LEFT_SPIN', 'WRIST_SPIN'] },
  OFF_BREAK: { kph: 84, move: -28, swing: 0, spin: true },
  CARROM: { kph: 86, move: 24, swing: 0, spin: true, after: ['OFF_BREAK'] },
  ARM_BALL: { kph: 92, move: 2, swing: 0, spin: true, after: ['OFF_BREAK', 'LEFT_SPIN'] },
  LEG_BREAK: { kph: 82, move: 32, swing: 0, spin: true },
  GOOGLY: { kph: 80, move: -28, swing: 0, spin: true, after: ['LEG_BREAK'] },
  FLIPPER: { kph: 94, move: 2, swing: 0, spin: true, after: ['LEG_BREAK'] },
  LEFT_SPIN: { kph: 84, move: 28, swing: 0, spin: true },
  WRIST_SPIN: { kph: 80, move: -32, swing: 0, spin: true },
  WRIST_GOOGLY: { kph: 80, move: 28, swing: 0, spin: true, after: ['WRIST_SPIN'] },
};
/** How far the player may go from a ball's usual pace, km/h, and with its swing or spin, in 100 of the usual. */
export const MUCH = { from: 0, to: 150 } as const;
export const speedsOf = (k: BallKind): readonly [number, number] => {
  const { kph, spin } = BALLS[k];
  return spin ? [Math.max(70, kph - 8), kph + 10] : [kph - 12, Math.min(150, kph + 12)];
};
/** Is there any swing or spin in it to have more or less of? */
export const canMove = (k: BallKind): boolean =>
  BALLS[k].swing !== 0 || (BALLS[k].spin && Math.abs(BALLS[k].move) >= 8);
/** How much he has in hand to put it on the spot: less the faster he bowls it and the more it is to do. */
export function greenOf(k: BallKind, kph: number = BALLS[k].kph, much = 100): number {
  const pace = kph - BALLS[k].kph;
  const more = canMove(k) ? much - 100 : 0;
  return (
    TIMED.green - Math.trunc(pace / (pace > 0 ? 2 : 4)) - Math.trunc(more / (more > 0 ? 8 : 25))
  );
}
/** How somebody bowls. SPIN: a spinner of whom no more is known. */
export type BowlStyle =
  'PACE' | 'LEFT_PACE' | 'OFF' | 'LEG' | 'LEFT_ORTHODOX' | 'LEFT_WRIST' | 'SPIN';
const FAST_BALLS: readonly BallKind[] = ['FAST', 'MEDIUM', 'SLOWER', 'INSWING', 'OUTSWING'];
const KINDS: Record<BowlStyle, readonly BallKind[]> = {
  PACE: FAST_BALLS,
  LEFT_PACE: FAST_BALLS,
  OFF: ['OFF_BREAK', 'CARROM', 'ARM_BALL'],
  LEG: ['LEG_BREAK', 'GOOGLY', 'FLIPPER'],
  LEFT_ORTHODOX: ['LEFT_SPIN', 'ARM_BALL', 'QUICKER'],
  LEFT_WRIST: ['WRIST_SPIN', 'WRIST_GOOGLY', 'QUICKER'],
  SPIN: ['SPIN', 'FLIGHTED', 'QUICKER'],
};
export const LENGTHS = ['SHORT', 'GOOD', 'FULL'] as const;
export type Length = (typeof LENGTHS)[number];
/**
 * BEHIND: past the keeper, with the ball's own pace: a scoop, a late cut, an upper cut. SWEEP: down on one knee,
 * either way. ACROSS: to the other side than the ball's: inside out, or a flick. BLOCK: only not to be out.
 */
export type TimedShot = 'GROUND' | 'BIG' | 'BEHIND' | 'SWEEP' | 'ACROSS' | 'BLOCK';
/** Which way, as the batter's camera sees it: the ball's line, and where the shot is sent. */
export type Way = 'LEFT' | 'RIGHT';
export type Timing = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISSED';
export type Side = 'YOU' | 'COMPUTER';
export type Level = 'EASY' | 'NORMAL';
/** Points in 100 the computer's batting gains or loses. */
const EDGE: Record<Level, number> = { EASY: -8, NORMAL: 5 };

export const TIMED = {
  overs: 2,
  wickets: 3,
  /** Half-widths around the moment the ball arrives, ms; beyond `reachMs` the bat misses. */
  perfectMs: 60,
  goodMs: 145,
  reachMs: 270,
  /** The meter's distance from its middle, 0 to 100. */
  green: 18,
  yellow: 55,
  /** Reviews a side has in each innings. */
  reviews: 1,
} as const;

/** A player of an auction squad, as far as the match knows him. */
export interface TimedPlayer {
  id: number;
  role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
  star: boolean;
  style?: BowlStyle;
  /** Bats left-handed. */
  lefty?: boolean;
  /** Counts towards the overseas limit, for the Impact Player. */
  overseas?: boolean;
}
/** Who bats, in order (4: two and one for each wicket but the last), and who may bowl (2 at least). */
export interface TimedTeam {
  bat: readonly TimedPlayer[];
  bowl: readonly TimedPlayer[];
  /** The Impact substitutes named before the match; without any there is no Impact Player. */
  subs?: readonly TimedPlayer[];
}
export type TimedTeams = Record<Side, TimedTeam>;
const ANY: readonly BallKind[] = [...BALL_KINDS, 'MEDIUM', 'INSWING', 'OUTSWING'];
/** What he bowls. A yorker is any fast bowler's ball at the toes, not a button of its own. */
export const kindsOf = (p: Omit<TimedPlayer, 'star'> | undefined): readonly BallKind[] => {
  const style = p?.style ?? (p?.role === 'PACE' || p?.role === 'SPIN' ? p.role : undefined);
  return style ? KINDS[style] : ANY;
};
/** Does he bowl with his left arm? Unknown: no. */
export const leftArm = (p: Omit<TimedPlayer, 'star'> | undefined): boolean =>
  p?.style?.startsWith('LEFT') ?? false;
/** Stars (docs/adr/0098): ms more or less to hit the ball in, and points in 100 for the computer. */
export const STAR = { batMs: 18, bowlMs: 12, points: 8 } as const;

export interface Delivery {
  kind: BallKind;
  length: Length;
  /** Where it pitches, cm: across from middle stump (positive: off side), and in front of the stumps. */
  at?: { x: number; len: number };
  /** Faster or slower than that ball usually is, km/h; and more or less swing or spin, in 100. */
  kph?: number;
  much?: number;
  /** Off its spot: a full toss anyone can hit. */
  loose?: boolean;
  /** From a left arm. */
  left?: boolean;
  /** From around the wicket: the other side of the stumps than his arm. */
  round?: true;
  /**
   * To a left-handed batter. Everything about a ball is told from the batter: LEFT is his leg side, and `at.x` and
   * `aim` count towards his off side. For him the picture is the other way round, and a spinner's ball does the
   * opposite.
   */
  flip?: boolean;
  /** A straight one that turns or seams, and this way (-1: to the left): for the picture. */
  turn?: -1;
  /** What it is bowled on, if that is not a normal pitch. */
  on?: Exclude<Surface, 'NORMAL'>;
  /** Wide of the middle: to be hit to that side. None: straight, either side will do. */
  line?: Way;
}
/** What a batter does with a ball. null: no shot; COMPUTER: the computer plays it for him. */
export type BatHalf =
  /** aim: where to, whole degrees (field.ts); left out, somewhere on that side. deltaMs: how late the press was (negative: early). */
  { shot: TimedShot; way: Way; deltaMs: number; aim?: number } | null | 'COMPUTER';
/** What a bowler sends. COMPUTER: the computer bowls it for him. */
export type BowlHalf =
  | {
      kind: BallKind;
      length: Length;
      /** How far off the spot, -100 to 100; left out, by how much he tries (greenOf) and by chance. */
      meter?: number;
      /** From around the wicket. */
      round?: true;
      /** With teams, on the first ball of an over; left out, the first who may. */
      bowler?: number;
      at?: Delivery['at'];
      /** Within speedsOf and MUCH; left out, the usual. */
      kph?: number;
      much?: number;
      /** His front foot was over the line: a no-ball. */
      overstep?: true;
      /** His own field: nine men; one that is not allowed is not set. */
      field?: readonly { aim: number; far: number }[];
    }
  | 'COMPUTER';
/**
 * One ball. Against the computer the player's half of it; between two people both halves. `review`: after an LBW
 * decision against him the one who may had it looked at.
 */
export interface TimedInput {
  review?: true;
  /** With the innings' first ball: the two who open. Left out, or not two of the side: the first two in the order. */
  openers?: readonly number[];
  /** Who comes in if this ball is a wicket; left out, the next in the order. Only in older matches. */
  next?: number;
  /** On the first ball after a wicket: who came in. Not one of those waiting: the next in the order. */
  comes?: number;
  /** Impact Players brought on before this ball, at most one a side: a substitute for a man of the eleven. */
  impact?: readonly { in: number; out: number }[];
  bat?: BatHalf;
  bowl?: BowlHalf;
}
/** How long a match is. */
export interface TimedRules {
  overs: number;
  wickets: number;
  /** Both sides are people: every ball has both halves. */
  both?: boolean;
  /** The computer's bowlers overstep now and then too. */
  noBalls?: boolean;
}
/** Nobody bowls more than a fifth of the overs, as in T20. */
const mostOvers = (r: TimedRules) => Math.ceil(r.overs / 5);

/** An appeal for LBW, step by step as the third umpire looks at it. */
export interface Lbw {
  /** What the umpire in the middle said. */
  given: boolean;
  pitched: 'LINE' | 'OFF' | 'LEG' | 'FULL';
  impact: 'LINE' | 'OFF' | 'LEG';
  stumps: 'HITTING' | 'CALL' | 'MISSING';
  /** The side it went against, while it still has a review. */
  may: Side | null;
  /** It was looked at: who asked, and whether he keeps his review. */
  review: { by: Side; out: boolean; kept: boolean } | null;
}

export interface TimedBall {
  innings: 1 | 2;
  over: number;
  batting: Side;
  delivery: Delivery;
  shot: TimedShot | null;
  way: Way | null;
  /** Where he hit it to, if he said so. */
  aim?: number;
  timing: Timing;
  runs: number;
  wide: boolean;
  /** RUN_OUT: `runs` are those completed before it; the striker is out. */
  out: Dismissal | null;
  /** Caught by the bowler himself. */
  own?: true;
  /** Off the edge, behind the bat. */
  edge?: true;
  /** The bowler overstepped: a run more, and not one of the over. `runs` are those off the bat. */
  noball?: true;
  /** The ball after a no-ball: he can only be run out. */
  free?: true;
  /** He would have been out, but for the no-ball or the free hit. */
  saved?: 'BOWLED' | 'CAUGHT';
  /** It hit his pads, and they appealed. */
  lbw?: Lbw;
  /** Bowling: how near it came to its spot. */
  meter?: 'GREEN' | 'YELLOW' | 'RED';
  /** With teams: who faced it and who bowled it. */
  batter?: number;
  partner?: number;
  bowler?: number;
}
export interface TimedInnings {
  batting: Side;
  runs: number;
  wickets: number;
  /** Fair balls. */
  balls: number;
}
export interface TimedSwap {
  side: Side;
  in: number;
  out: number;
  innings: 1 | 2;
  over: number;
  /** In mid-over, after a wicket: how many balls the innings had had. */
  ball?: number;
}
export interface TimedState {
  innings: TimedInnings[];
  log: TimedBall[];
  target: number | null;
  /** The ball to come; `delivery` when the computer bowls. */
  next: {
    innings: 1 | 2;
    batting: Side;
    over: number;
    delivery: Delivery | null;
    /** Where they stand for it. */
    field: readonly Fielder[];
    /** Reviews left in this innings. */
    reviews: Record<Side, number>;
    /** With teams. */
    striker?: number;
    partner?: number;
    /** Null: the player has to name one, from `mayBowl`. */
    bowler?: number | null;
    mayBowl?: readonly number[];
    /** The batters still to come, in order. */
    waiting?: readonly number[];
    /** A wicket has just fallen: one of these comes in, and nobody has said who (TimedInput.comes). */
    choose?: readonly number[];
    /** This ball is a free hit. */
    free?: true;
    /** The computer's bowler will overstep. */
    oversteps?: true;
    /** Who may bring on his Impact Player now: each substitute, and whom he may replace. */
    impact?: Partial<Record<Side, readonly { in: number; outs: readonly number[] }[]>>;
  } | null;
  result: Side | 'TIE' | null;
  /** How many of the inputs it took. */
  used: number;
  rules: TimedRules;
  /** Both sides as they are now, with their Impact Players. */
  teams?: TimedTeams;
  /** The Impact Players brought on, and when: before which ball of the innings. */
  swaps: readonly TimedSwap[];
}

/** Where a ball can be put: from a yorker to a bouncer, and as wide as the crease. */
export const SPOT = { x: 80, from: 160, to: 1120 } as const;
export const lengthAt = (cm: number): Length => (cm < 450 ? 'FULL' : cm < 780 ? 'GOOD' : 'SHORT');
export const isYorker = (d: Delivery): boolean =>
  !d.loose &&
  (d.kind === 'YORKER' || (!BALLS[d.kind].spin && d.at !== undefined && d.at.len <= 250));

/** mulberry32, one number for each ball and purpose, so that no choice moves the later ones. */
function pct(seed: number, ball: number, salt: number): number {
  let t = (seed + Math.imul(ball + 1, 0x9e3779b1) + Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) * 100) / 2 ** 32);
}

/** `extra`: ms a star batter has more, or has less against a star bowler. */
export function timingOf(deltaMs: number, extra = 0): Timing {
  const a = Math.abs(deltaMs);
  if (a <= TIMED.perfectMs + extra) return 'PERFECT';
  if (a <= TIMED.goodMs + extra) return 'GOOD';
  if (a > TIMED.reachMs) return 'MISSED';
  return deltaMs < 0 ? 'EARLY' : 'LATE';
}
export const kphOf = (d: { kind: BallKind; kph?: number }): number => d.kph ?? BALLS[d.kind].kph;
export const meterOf = (meter: number, green: number = TIMED.green): 'GREEN' | 'YELLOW' | 'RED' =>
  Math.abs(meter) <= green ? 'GREEN' : Math.abs(meter) <= TIMED.yellow ? 'YELLOW' : 'RED';

type Outcome = { runs: TimedBall['runs']; out: TimedBall['out']; edge?: true };
const C = 'CAUGHT' as const;
/** What a shot brings: [percent, runs or caught]. Each adds up to 100. */
const TABLE: Record<
  TimedShot,
  Record<'PERFECT' | 'GOOD' | 'POOR', [number, number | typeof C][]>
> = {
  GROUND: {
    PERFECT: [
      [55, 4],
      [20, 2],
      [25, 1],
    ],
    GOOD: [
      [15, 4],
      [20, 2],
      [47, 1],
      [18, 0],
    ],
    POOR: [
      [12, C],
      [35, 1],
      [53, 0],
    ],
  },
  BIG: {
    PERFECT: [
      [75, 6],
      [25, 4],
    ],
    GOOD: [
      [24, 6],
      [28, 4],
      [26, 1],
      [22, C],
    ],
    POOR: [
      [45, C],
      [20, 1],
      [35, 0],
    ],
  },
  SWEEP: {
    PERFECT: [
      [18, 6],
      [57, 4],
      [25, 2],
    ],
    GOOD: [
      [24, 4],
      [22, 2],
      [32, 1],
      [10, 0],
      [12, C],
    ],
    POOR: [
      [34, C],
      [18, 1],
      [48, 0],
    ],
  },
  ACROSS: {
    PERFECT: [
      [35, 6],
      [50, 4],
      [15, 2],
    ],
    GOOD: [
      [10, 6],
      [28, 4],
      [18, 2],
      [24, 1],
      [20, C],
    ],
    POOR: [
      [45, C],
      [18, 1],
      [37, 0],
    ],
  },
  BLOCK: {
    PERFECT: [
      [45, 1],
      [55, 0],
    ],
    GOOD: [
      [20, 1],
      [80, 0],
    ],
    POOR: [
      [8, C],
      [92, 0],
    ],
  },
  BEHIND: {
    PERFECT: [
      [20, 6],
      [65, 4],
      [15, 2],
    ],
    GOOD: [
      [6, 6],
      [30, 4],
      [14, 2],
      [32, 1],
      [18, C],
    ],
    POOR: [
      [42, C],
      [18, 1],
      [40, 0],
    ],
  },
};

/**
 * What can be sent behind: not a yorker, and nothing without pace, but for a full spinner that is swept the
 * other way. A short ball is not scooped, a full one not cut late.
 */
export const canGoBehind = (d: Delivery, way: Way | null): boolean => {
  if (isYorker(d) || kphOf(d) < 80 || d.kind === 'SLOWER') return false;
  if (way === 'LEFT') return d.length !== 'SHORT';
  return d.length !== 'FULL' || BALLS[d.kind].spin;
};

/** A sweep is for a spinner's ball that is not short; a fast one only when it is full. */
export const canSweep = (d: Delivery): boolean =>
  !isYorker(d) && d.length !== 'SHORT' && (BALLS[d.kind].spin || d.length === 'FULL');

/**
 * The wrong shot for the ball costs one step of timing: a yorker cannot be lifted, a short ball not
 * pushed, and a ball to one side not dragged to the other.
 */
const wrongShot = (d: Delivery, shot: TimedShot, way: Way | null) =>
  !d.loose &&
  shot !== 'BLOCK' &&
  ((d.line !== undefined && (d.line === way) === (shot === 'ACROSS')) ||
    (shot === 'ACROSS' && (isYorker(d) || d.length === 'SHORT')) ||
    (shot === 'SWEEP' && !canSweep(d)) ||
    (isYorker(d) && shot === 'BIG') ||
    (d.length === 'SHORT' && shot === 'GROUND') ||
    (shot === 'BEHIND' && !canGoBehind(d, way)));

/** Within so many degrees of the bowler. */
export const STRAIGHT = 18;
function resolve(
  d: Delivery,
  shot: TimedShot | null,
  way: Way | null,
  timing: Timing,
  roll: number,
  to: { aim: number; field: readonly Fielder[] } | null = null,
): Outcome {
  if (shot === null || timing === 'MISSED') {
    // Past the bat: a short ball goes over the stumps; the fuller, the likelier it hits them.
    const straight = d.loose ? 20 : isYorker(d) ? 65 : { SHORT: 0, GOOD: 35, FULL: 50 }[d.length];
    const hits = d.line ? Math.floor(straight / 2) : straight;
    return { runs: 0, out: roll < hits ? 'BOWLED' : null };
  }
  const steps = ['PERFECT', 'GOOD', 'POOR'] as const;
  const step = timing === 'PERFECT' ? 0 : timing === 'GOOD' ? 1 : 2;
  // Straight back is no side: a ball on either can be hit there.
  const straight = to !== null && Math.abs(to.aim) <= STRAIGHT;
  const side = straight && shot !== 'ACROSS' ? (d.line ?? way) : way;
  const how = steps[Math.min(2, step + (wrongShot(d, shot, side) ? 1 : 0))] ?? 'POOR';
  const met = (o: Outcome): Outcome =>
    to && shot !== 'BLOCK'
      ? fielded(
          o,
          to.aim,
          {
            timing: how,
            low: shot === 'GROUND' || shot === 'SWEEP',
            straightened: straight && d.line !== undefined,
          },
          to.field,
        )
      : o;
  const row = TABLE[shot][how];
  let x = roll;
  for (const [share, what] of row) {
    if (x < share) return met(what === C ? { runs: 0, out: C } : { runs: what, out: null });
    x -= share;
  }
  return { runs: 0, out: null };
}

/** The computer's ball: any of the four, rarely the same three times running. */
function computerBall(
  seed: number,
  i: number,
  before: readonly TimedBall[],
  kinds: readonly BallKind[] = BALL_KINDS,
): Delivery {
  const [a, b] = [before.at(-1)?.delivery.kind, before.at(-2)?.delivery.kind];
  let k = pct(seed, i, 1) % kinds.length;
  if (a !== undefined && a === b && kinds[k] === a) k = (k + 1) % kinds.length;
  const kind = kinds[k] as BallKind;
  const length = kind === 'YORKER' ? 'FULL' : (LENGTHS[pct(seed, i, 2) % 3] as Length);
  const side = pct(seed, i, 8);
  // A straight one turns either way.
  if (side < 34) return { kind, length, ...(pct(seed, i, 21) < 50 ? { turn: -1 as const } : {}) };
  return { kind, length, line: side < 67 ? 'LEFT' : 'RIGHT' };
}

/**
 * How well the computer reads a ball, 0 to 3: how often the last three were of this kind. A yorker is hard
 * whatever he expects; after a fast one he is through a slower one too early.
 */
export function computerTiming(
  d: Delivery,
  before: readonly TimedBall[],
  green: boolean,
  roll: number,
  level: Level = 'NORMAL',
  /** Points for a star batter, against a star bowler. */
  extra = 0,
): Timing {
  const edge = EDGE[level] + extra;
  if (d.loose) return roll < 45 + edge ? 'PERFECT' : roll < 80 + edge ? 'GOOD' : 'EARLY';
  // The same ball again counts whole, another ball on the same spot half; two yorkers are the same ball.
  let read = 0;
  for (const { delivery: was, wide } of before.slice(-3)) {
    if (wide) continue;
    const near =
      was.at && d.at && Math.abs(was.at.len - d.at.len) < 100 && Math.abs(was.at.x - d.at.x) < 25;
    // The same ball at another pace, or from the other side of the stumps, is only half the same.
    const same =
      was.kind === d.kind && was.round === d.round && Math.abs(kphOf(was) - kphOf(d)) < 8;
    read += same || (isYorker(was) && isYorker(d)) ? 2 : near || was.kind === d.kind ? 1 : 0;
  }
  const last = before.at(-1)?.delivery.kind;
  // After the ball it looks like, he plays for that one.
  const before1 = before.at(-1)?.delivery;
  const fooled =
    last && BALLS[d.kind].after?.includes(last)
      ? d.kind === 'SLOWER'
        ? 16
        : 12
      : before1?.kind === d.kind && Math.abs(kphOf(before1) - kphOf(d)) >= 12
        ? 8
        : 0;
  // Quicker than usual, or with more on it: harder to time. Less of either: easier.
  const hard =
    Math.trunc((kphOf(d) - BALLS[d.kind].kph) / 3) +
    (canMove(d.kind)
      ? Math.trunc(((d.much ?? 100) - 100) / (d.much && d.much > 100 ? 10 : 14))
      : 0);
  const yorker = isYorker(d) && green ? 14 : 0;
  const perfect = Math.max(
    4,
    25 +
      edge -
      hard +
      Math.floor((13 * read) / 2) -
      (green ? 5 : 0) -
      Math.floor(fooled / 2) -
      Math.floor(yorker / 2),
  );
  const good = 42 + 2 * read - (green ? 4 : 0);
  const missed = Math.max(
    3,
    12 + Math.trunc(hard / 2) - Math.trunc(edge / 2) - 2 * read + (green ? 4 : 0) + yorker,
  );
  if (roll < perfect) return 'PERFECT';
  if (roll < perfect + good) return 'GOOD';
  if (roll < 100 - missed)
    return ['SLOWER', 'MEDIUM', 'FLIGHTED'].includes(d.kind) ? 'EARLY' : 'LATE';
  return 'MISSED';
}

/** Big hits: more for a short ball and when the runs needed ask for them; a yorker is dug out. */
function computerShot(d: Delivery, need: number | null, left: number, roll: number): TimedShot {
  const rate = need === null ? 9 : (need * 6) / Math.max(1, left);
  let big = Math.min(80, 15 + Math.round(rate * 2.2));
  if (isYorker(d)) big -= 20;
  if (d.length === 'SHORT') big += 20;
  return d.loose || roll < big ? 'BIG' : 'GROUND';
}

/** Which side it comes to the bat on; null: a wide. */
export function comesTo(d: Delivery): Way | undefined | null {
  const x = atBat(pickOf(d));
  if (x > 82 || x < -72) return null;
  return x > 22 ? 'RIGHT' : x < -14 ? 'LEFT' : undefined;
}
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Where the player's ball really goes. */
function bowled(
  b: {
    kind: BallKind;
    length: Length;
    meter?: number;
    round?: true;
    at?: Delivery['at'];
    kph?: number;
    much?: number;
    left?: boolean;
    flip?: boolean;
    on?: Delivery['on'];
  },
  roll: number,
  line?: Way,
  across = 0,
  chance = 0,
): { meter: 'GREEN' | 'YELLOW' | 'RED'; wide: boolean; delivery: Delivery } {
  const [slow, fast] = speedsOf(b.kind);
  const kph = within(b.kph ?? BALLS[b.kind].kph, slow, fast);
  const much = canMove(b.kind) ? within(b.much ?? 100, MUCH.from, MUCH.to) : 100;
  const green = greenOf(b.kind, kph, much);
  // Not told how near it came: the more he tries, the more often it goes astray, and now and then it slips.
  const sure = 52 + 2 * green;
  const by =
    b.meter ??
    (chance < sure
      ? 0
      : green < 12 && chance > 96
        ? 100
        : green + 4 + Math.trunc(((chance - sure) * 20) / (100 - sure)));
  const meter = meterOf(by, green);
  const arm = {
    ...(kph === BALLS[b.kind].kph ? {} : { kph }),
    ...(much === 100 ? {} : { much }),
    ...(b.left ? { left: true } : {}),
    ...(b.round ? { round: true as const } : {}),
    ...(b.flip ? { flip: true } : {}),
    ...(b.on ? { on: b.on } : {}),
  };
  if (b.at) {
    // Put on a spot. Off green it lands beside it, the further off the more.
    const off = meter === 'YELLOW' ? Math.abs(by) - green : 0;
    const at = {
      x: within(b.at.x + (across < 50 ? -off : off) * 0.8, -SPOT.x - 30, SPOT.x + 30),
      len: within(b.at.len + (roll < 50 ? -off : off) * 3.2, SPOT.from, SPOT.to + 100),
    };
    const d: Delivery = { kind: b.kind, length: lengthAt(at.len), at, ...arm };
    if (meter === 'RED')
      return {
        meter,
        wide: roll < 40,
        delivery: { kind: b.kind, length: 'FULL', loose: true, ...arm, ...(line ? { line } : {}) },
      };
    const side = comesTo(d);
    return { meter, wide: side === null, delivery: side ? { ...d, line: side } : d };
  }
  const wanted: Delivery = {
    kind: b.kind,
    length: b.kind === 'YORKER' ? 'FULL' : b.length,
    ...arm,
    ...(line ? { line } : {}),
  };
  if (meter === 'GREEN') return { meter, wide: false, delivery: wanted };
  if (meter === 'RED')
    return {
      meter,
      wide: roll < 40,
      delivery: { ...wanted, length: 'FULL' as const, loose: true },
    };
  // A little off: a yorker becomes a full ball, any other lands a step from where it was meant.
  if (b.kind === 'YORKER')
    return { meter, wide: false, delivery: { ...wanted, kind: 'FAST' as const } };
  const i = LENGTHS.indexOf(b.length);
  const length = LENGTHS[i === 1 ? (roll < 50 ? 0 : 2) : 1] as Length;
  return { meter, wide: false, delivery: { ...wanted, length } };
}

/** Who is out there: the strike changes on an odd run and at the end of an over. */
function onField(
  before: readonly TimedBall[],
  bat: readonly TimedPlayer[],
  field: TimedTeam,
  over: number,
  most: number,
): {
  striker: TimedPlayer;
  partner: TimedPlayer;
  bowler: TimedPlayer | undefined;
  mayBowl: TimedPlayer[];
} {
  let [striker, partner, next, fair] = [0, 1, 2, 0];
  for (const b of before) {
    if (b.out) striker = next++;
    if (!b.wide && !b.noball) fair++;
    // Run out going for the first, at the other end: his partner faces. Going for the second, the new man does.
    const crossed = !b.wide && b.runs % 2 === (b.out === 'RUN_OUT' ? 0 : 1);
    if (crossed !== (!b.wide && !b.noball && fair % 6 === 0))
      [striker, partner] = [partner, striker];
  }
  const who = (i: number) => bat[Math.min(i, bat.length - 1)] as TimedPlayer;
  const bowledBy = (n: number) => before.find((b) => b.over === n)?.bowler;
  const has = (id: number) =>
    new Set(before.flatMap((b) => (b.bowler === id ? [b.over] : []))).size;
  return {
    striker: who(striker),
    partner: who(partner),
    bowler: field.bowl.find((p) => p.id === bowledBy(over)),
    // Nobody bowls two overs running.
    mayBowl: field.bowl.filter(
      (p) => over === 0 || (p.id !== bowledBy(over - 1) && has(p.id) < most),
    ),
  };
}

const bowls = (p: TimedPlayer): boolean =>
  p.role === 'PACE' || p.role === 'SPIN' || p.role === 'AR';
/** At most so many from overseas in an eleven, and one fewer if the substitute is to be one. */
const OVERSEAS = 4;
/**
 * The Impact Player (README): once a match and side. Each substitute who may come on now, and for whom: nobody at the
 * crease, nor the bowler in the middle of his over; and the overs still to come must be bowled by somebody.
 */
function mayReplace(
  side: Side,
  team: TimedTeam,
  swaps: readonly TimedSwap[],
  at: {
    rules: TimedRules;
    innings: 1 | 2;
    batting: Side;
    order: readonly TimedPlayer[];
    mine: readonly TimedBall[];
    overNo: number;
    midOver: boolean;
  },
): { in: number; outs: number[] }[] {
  if (!team.subs?.length || swaps.some((s) => s.side === side)) return [];
  const last = at.mine.at(-1);
  const most = mostOvers(at.rules);
  const fields = side !== at.batting;
  const busy = new Set(
    fields
      ? at.midOver && last?.bowler !== undefined
        ? [last.bowler]
        : []
      : last
        ? [last.batter, last.partner].filter((id) => !(last.out && id === last.batter))
        : [],
  );
  const overs = (id: number) =>
    new Set(at.mine.flatMap((b) => (b.bowler === id ? [b.over] : []))).size;
  // Overs this side has still to bowl, this innings or the next.
  const toBowl = fields
    ? at.rules.overs - at.overNo - (at.midOver ? 1 : 0)
    : at.innings === 1
      ? at.rules.overs
      : 0;
  const abroad = team.bat.filter((p) => p.overseas).length;
  return team.subs.flatMap((sub) => {
    if (sub.overseas && abroad >= OVERSEAS) return [];
    const outs = team.bat.filter((out) => {
      if (busy.has(out.id)) return false;
      const left = [...team.bowl.filter((p) => p.id !== out.id), ...(bowls(sub) ? [sub] : [])];
      const can = left.reduce((n, p) => n + Math.max(0, most - (fields ? overs(p.id) : 0)), 0);
      return can >= toBowl;
    });
    return outs.length ? [{ in: sub.id, outs: outs.map((p) => p.id) }] : [];
  });
}

/** The order with these in front of place `at`, those before it where they are. */
function sooner(
  order: readonly TimedPlayer[],
  ids: readonly number[],
  at: number,
): readonly TimedPlayer[] {
  const men = ids.flatMap((id) => order.slice(at).filter((p) => p.id === id));
  if (men.length !== ids.length || new Set(ids).size !== ids.length) return order;
  return [...order.slice(0, at), ...men, ...order.slice(at).filter((p) => !men.includes(p))];
}

/** Runs and balls of each batter, wickets and runs of each bowler, in the order they came. */
export function timedCard(log: readonly TimedBall[], innings: 1 | 2) {
  const bat = new Map<
    number,
    { runs: number; balls: number; out: boolean; fours: number; sixes: number }
  >();
  const bowl = new Map<number, { runs: number; balls: number; wickets: number }>();
  for (const b of log) {
    if (b.innings !== innings || b.batter === undefined || b.bowler === undefined) continue;
    const x = bat.get(b.batter) ?? { runs: 0, balls: 0, out: false, fours: 0, sixes: 0 };
    const y = bowl.get(b.bowler) ?? { runs: 0, balls: 0, wickets: 0 };
    if (!b.wide) {
      x.runs += b.runs;
      // A no-ball is faced, but is none of the bowler's six.
      x.balls++;
      if (b.runs === 4) x.fours++;
      if (b.runs === 6) x.sixes++;
      if (!b.noball) y.balls++;
    }
    x.out ||= b.out !== null;
    y.runs += b.runs + (b.noball ? 1 : 0);
    if (b.out && b.out !== 'RUN_OUT') y.wickets++;
    bat.set(b.batter, x);
    bowl.set(b.bowler, y);
  }
  return { bat, bowl };
}

/** A pitch that helps: ms for the player's bat, points in 100 for the computer's. */
export const SURFACE = { ms: 14, points: 6 } as const;

/** Where the computer means to hit it: mostly the emptier of two places on that side. */
function computerAim(
  shot: TimedShot,
  way: Way,
  field: readonly Fielder[],
  [a, b, c]: readonly [number, number, number],
): number {
  const s = way === 'LEFT' ? -1 : 1;
  const place = (r: number) =>
    s *
    (shot === 'BEHIND'
      ? 125 + Math.floor(r / 3)
      : shot === 'SWEEP'
        ? 60 + Math.floor(r / 2)
        : 8 + Math.floor((r * 85) / 100));
  const gap = (aim: number) =>
    field.reduce(
      (g, f) => (isDeep(f) === (shot === 'BIG') ? Math.min(g, apart(f.aim, aim)) : g),
      180,
    );
  const [one, two] = [place(a), place(b)];
  return c < 60 === gap(one) >= gap(two) ? one : two;
}

/** Badly timed against pace, it may only find the edge. */
function edgeOf(
  d: Delivery,
  shot: TimedShot,
  timing: Timing,
  roll: number,
  field: readonly Fielder[],
  plain: Outcome,
): Outcome & { aim?: number } {
  const late = timing === 'LATE' && (shot === 'GROUND' || shot === 'BIG') && !d.loose;
  if (!late || BALLS[d.kind].spin || d.line === 'LEFT' || roll >= 30) return plain;
  const aim = 138 + roll;
  return { ...edged(aim, field), aim, edge: true };
}

/** Half the stumps and half the ball, cm; within `sure` of the middle there is no doubt. */
const WICKET = { half: 15, sure: 9, high: 71, low: 62 } as const;
/**
 * Where it would have gone past the stumps, cm. Our pitch bounces more than the eye believes there; it is told
 * as a real one would be.
 */
export const wouldBe = (d: Delivery): { x: number; y: number } => {
  const end = atStumps(pickOf(d));
  return { x: end.x, y: Math.round((end.y * 66) / 100) };
};
/** What the tracking shows of a ball that hit the pads. `played`: he offered a shot. */
export function track(d: Delivery, played: boolean): Omit<Lbw, 'given' | 'may' | 'review'> {
  const p = pickOf(d);
  const [bat, end] = [atBat(p), wouldBe(d)];
  // For a left-hander the path is told from the picture's side only later: here all is from the batter.
  const from = p.left ? 30 : -30;
  const landed = from + ((p.lineCm - from) * (1890 - p.lengthM * 100)) / 1890;
  const side = (x: number) => (x > WICKET.half ? 'OFF' : x < -WICKET.half ? 'LEG' : 'LINE');
  const [wide, high] = [Math.abs(end.x), end.y];
  return {
    pitched: p.lengthM < 1.5 ? 'FULL' : side(landed),
    // No shot: outside the off stump will do.
    impact: !played && side(bat) === 'OFF' ? 'LINE' : side(bat),
    stumps:
      wide > WICKET.half || high > WICKET.high + 4
        ? 'MISSING'
        : wide > WICKET.sure || high > WICKET.low
          ? 'CALL'
          : 'HITTING',
  };
}
/** OUT, not out, or whatever the umpire said. */
export const verdict = (t: Pick3): 'OUT' | 'NOT_OUT' | 'CALL' =>
  t.pitched === 'LEG' || t.impact !== 'LINE' || t.stumps === 'MISSING'
    ? 'NOT_OUT'
    : t.stumps === 'CALL'
      ? 'CALL'
      : 'OUT';
type Pick3 = Omit<Lbw, 'given' | 'may' | 'review'>;

/** What else can come of a ball: on the pads, back to the bowler, run out. */
function after(
  ball: TimedBall,
  roll: (salt: number) => number,
  reviews: Record<Side, number>,
  asked: boolean,
  human: (side: Side) => boolean,
) {
  const { delivery: d, shot } = ball;
  if (ball.noball || ball.free) {
    // Nothing but a run out counts.
    if (ball.out === 'BOWLED' || ball.out === 'CAUGHT') {
      ball.saved = ball.out;
      ball.out = null;
    }
    if (shot === null || ball.timing === 'MISSED') return;
  }
  if (shot === null || ball.timing === 'MISSED') {
    const x = atBat(pickOf(d));
    if (ball.out || d.loose || d.length === 'SHORT' || x > 26 || x < -24 || roll(16) >= 88) return;
    const seen = track(d, shot !== null);
    const right = verdict(seen);
    // Four times in five he has it right; an umpire's call can go either way.
    const given =
      right === 'CALL' ? roll(17) < 50 : right === 'OUT' ? roll(17) < 80 : roll(17) < 16;
    const against: Side = given ? ball.batting : ball.batting === 'YOU' ? 'COMPUTER' : 'YOU';
    const may = reviews[against] > 0 ? against : null;
    // The computer asks when it was wronged, mostly, and now and then when it was not.
    const wronged = right === (given ? 'NOT_OUT' : 'OUT');
    const asks =
      may !== null && human(may) ? asked : may !== null && roll(18) < (wronged ? 70 : 12);
    const out = asks && right !== 'CALL' ? right === 'OUT' : given;
    ball.lbw = {
      ...seen,
      given,
      may,
      review: asks && may ? { by: may, out, kept: out !== given || right === 'CALL' } : null,
    };
    if (out) ball.out = 'LBW';
    return;
  }
  if (ball.out === 'CAUGHT' && !ball.edge && !behind(ball)) {
    const straight = ball.aim !== undefined && Math.abs(ball.aim) <= 20;
    if (straight && (shot === 'GROUND' || shot === 'BLOCK' || roll(19) < 45)) ball.own = true;
    return;
  }
  // The throw beats him: more often on a second run, and when the shot was a bad one.
  if (ball.out || ball.edge || shot === 'BLOCK' || (ball.runs !== 1 && ball.runs !== 2)) return;
  const risk = ball.runs === 2 ? 6 : ball.timing === 'EARLY' || ball.timing === 'LATE' ? 5 : 2;
  if (roll(20) < risk) {
    ball.out = 'RUN_OUT';
    ball.runs--;
  }
}

/** The match as far as it has been played. An input for the other job (a bat while bowling) ends it there. */
export function playTimed(
  seed: number,
  batsFirst: Side,
  inputs: readonly TimedInput[],
  level: Level = 'NORMAL',
  teams?: TimedTeams,
  surface: Surface = 'NORMAL',
  rules: TimedRules = TIMED,
): TimedState {
  const other = (s: Side): Side => (s === 'YOU' ? 'COMPUTER' : 'YOU');
  const innings: TimedInnings[] = [{ batting: batsFirst, runs: 0, wickets: 0, balls: 0 }];
  const log: TimedBall[] = [];
  const swaps: TimedSwap[] = [];
  /** Both sides, as their Impact Players change them. */
  const sides = teams ? { YOU: teams.YOU, COMPUTER: teams.COMPUTER } : undefined;
  const most = rules.overs * 6;
  let used = 0;
  /** The first ball of this innings, in `inputs`. */
  let from = 0;
  /** Of the side batting now, as its owner has changed it. */
  let order = sides?.[batsFirst].bat ?? [];
  for (;;) {
    const now = innings.at(-1) as TimedInnings;
    const target = innings.length === 2 ? (innings[0] as TimedInnings).runs + 1 : null;
    const over = now.balls >= most || now.wickets >= rules.wickets;
    if (over || (target !== null && now.runs >= target)) {
      if (target === null) {
        innings.push({ batting: other(now.batting), runs: 0, wickets: 0, balls: 0 });
        from = used;
        order = sides?.[other(now.batting)].bat ?? [];
        continue;
      }
      const result =
        now.runs >= target ? now.batting : now.runs === target - 1 ? 'TIE' : other(now.batting);
      return {
        innings,
        log,
        target,
        next: null,
        result,
        used,
        rules,
        swaps,
        ...(sides ? { teams: sides } : {}),
      };
    }
    const no = innings.length as 1 | 2;
    const mine = log.filter((b) => b.innings === no);
    const batting = now.batting;
    const overNo = Math.floor(now.balls / 6);
    const input = inputs[used];
    const before = mine.at(-1);
    /** In the middle of an over: only after a wicket may anybody be brought on, and not for its bowler. */
    const midOver = before !== undefined && before.over === overNo && now.balls < most;
    const atBreak = !midOver || before.out !== null;
    if (sides && input?.impact && atBreak)
      for (const x of input.impact) {
        const side = (['YOU', 'COMPUTER'] as const).find((s) =>
          sides[s].subs?.some((p) => p.id === x.in),
        );
        const fits =
          side &&
          mayReplace(side, sides[side], swaps, {
            rules,
            innings: no,
            batting,
            order,
            mine,
            overNo,
            midOver,
          }).some((o) => o.in === x.in && o.outs.includes(x.out));
        if (!side || !fits) continue;
        const team = sides[side];
        const man = team.subs?.find((p) => p.id === x.in) as TimedPlayer;
        // In his place if he had yet to bat; else the last to go in.
        const into = (list: readonly TimedPlayer[], gone: number) =>
          list.findIndex((p) => p.id === x.out) < gone
            ? [...list, man]
            : list.map((p) => (p.id === x.out ? man : p));
        sides[side] = {
          ...team,
          bat: into(team.bat, 0),
          bowl: [...team.bowl.filter((p) => p.id !== x.out), ...(bowls(man) ? [man] : [])],
        };
        if (side === batting) order = into(order, mine.length ? now.wickets + 1 : 0);
        swaps.push({
          side,
          ...x,
          innings: no,
          over: overNo,
          ...(midOver ? { ball: mine.length } : {}),
        });
      }
    if (!mine.length && input?.openers?.length === 2) order = sooner(order, input.openers, 0);
    // After a wicket: the new man.
    if (before?.out && input?.comes !== undefined)
      order = sooner(order, [input.comes], now.wickets + 1);
    const people = sides
      ? onField(mine, order, sides[other(batting)], overNo, mostOvers(rules))
      : null;
    // Against the computer its half of a ball is its own; the player's is what he sent.
    const sends = !rules.both && batting === 'YOU' ? 'COMPUTER' : input?.bowl;
    const plays = !rules.both && batting === 'COMPUTER' ? 'COMPUTER' : input?.bat;
    // The computer's captain moves a man; a player sets his own field, and it stays as he left it.
    const captain = !rules.both && batting === 'YOU';
    const set = captain
      ? undefined
      : inputs
          .slice(from, used + 1)
          .flatMap((x) => (typeof x.bowl === 'object' && x.bowl.field ? [x.bowl.field] : []))
          .at(-1);
    const field = captain
      ? fieldFor(mine.flatMap((b) => (b.aim === undefined || b.timing === 'MISSED' ? [] : [b.aim])))
      : set && !fieldProblem(set)
        ? named(set)
        : FIELDERS;
    const spent = (side: Side) =>
      mine.filter((b) => b.lbw?.review?.by === side && !b.lbw.review.kept).length;
    const reviews = {
      YOU: TIMED.reviews - spent('YOU'),
      COMPUTER: TIMED.reviews - spent('COMPUTER'),
    };
    if (people && !people.bowler && sends !== undefined) {
      const named = sends === 'COMPUTER' ? undefined : sends.bowler;
      people.bowler = people.mayBowl.find((p) => p.id === named) ?? people.mayBowl[0];
    }
    const kinds = kindsOf(people?.bowler);
    const arm = {
      ...(leftArm(people?.bowler) ? { left: true } : {}),
      ...(people?.striker.lefty ? { flip: true } : {}),
      ...(surface === 'NORMAL' ? {} : { on: surface }),
    };
    // The computer has the yorker too.
    const all = kinds === FAST_BALLS ? [...kinds, 'YORKER' as const] : kinds;
    /** After a no-ball, and still after a wide that followed it. */
    const free = before !== undefined && (before.noball || (before.wide && before.free)) === true;
    const theirs = sends === 'COMPUTER' ? computerBall(seed, log.length, mine, all) : null;
    const roll = (salt: number) => pct(seed, log.length, salt);
    const mayNow = () =>
      Object.fromEntries(
        (['YOU', 'COMPUTER'] as const).flatMap((side) => {
          const may = mayReplace(side, (sides as Record<Side, TimedTeam>)[side], swaps, {
            rules,
            innings: no,
            batting,
            order,
            mine,
            overNo,
            midOver,
          });
          // The new man has come in: he stays.
          const here =
            side === batting && input?.comes !== undefined
              ? [people?.striker.id, people?.partner.id]
              : [];
          const so = may
            .map((o) => ({ ...o, outs: o.outs.filter((id) => !here.includes(id)) }))
            .filter((o) => o.outs.length);
          return so.length ? [[side, so]] : [];
        }),
      );
    if (input === undefined || sends === undefined || plays === undefined)
      return {
        innings,
        log,
        target,
        next: {
          innings: no,
          batting,
          over: overNo,
          field,
          reviews,
          delivery: theirs && { ...theirs, ...arm },
          ...(people
            ? {
                striker: people.striker.id,
                partner: people.partner.id,
                bowler: people.bowler?.id ?? null,
                mayBowl: people.mayBowl.map((p) => p.id),
                waiting: order.slice(now.wickets + 2).map((p) => p.id),
                ...(before?.out && input?.comes === undefined && order.length > now.wickets + 2
                  ? { choose: order.slice(now.wickets + 1).map((p) => p.id) }
                  : {}),
              }
            : {}),
          ...(free ? { free } : {}),
          ...(theirs && rules.noBalls && roll(22) < 3 ? { oversteps: true as const } : {}),
          ...(sides && atBreak ? { impact: mayNow() } : {}),
        },
        result: null,
        used,
        rules,
        swaps,
        ...(sides ? { teams: sides } : {}),
      };
    used++;
    const star = {
      ms: (people?.striker.star ? STAR.batMs : 0) - (people?.bowler?.star ? STAR.bowlMs : 0),
      points: (people?.striker.star ? STAR.points : 0) - (people?.bowler?.star ? STAR.points : 0),
    };
    /** What the pitch gives the batter against this kind of ball. */
    const helps = (d: Delivery) => {
      const spin = BALLS[d.kind].spin;
      if (surface === 'FLAT') return 1;
      return (surface === 'GREEN' && !spin) || (surface === 'DRY' && spin) ? -1 : 0;
    };
    const at = {
      innings: no,
      over: overNo,
      batting,
      ...(people?.bowler
        ? {
            batter: people.striker.id,
            partner: people.partner.id,
            bowler: people.bowler.id,
          }
        : {}),
    };
    const {
      delivery,
      wide,
      meter,
    }: { delivery: Delivery; wide: boolean; meter?: 'GREEN' | 'YELLOW' | 'RED' } =
      sends === 'COMPUTER'
        ? { delivery: { ...(theirs as Delivery), ...arm }, wide: false }
        : bowled(
            {
              ...sends,
              ...arm,
              ...(kinds.includes(sends.kind) ? {} : { kind: kinds[0] as BallKind }),
            },
            roll(4),
            roll(8) < 34 ? undefined : roll(8) < 67 ? 'LEFT' : 'RIGHT',
            roll(11),
            roll(21),
          );
    const noball =
      sends === 'COMPUTER' ? rules.noBalls === true && roll(22) < 3 : sends.overstep === true;
    const sent = {
      ...at,
      delivery,
      // A no-ball is a no-ball, however wide.
      wide: wide && !noball,
      ...(meter ? { meter } : {}),
      ...(noball ? { noball } : {}),
      ...(free ? { free } : {}),
    };
    let ball: TimedBall;
    if (sent.wide) ball = { ...sent, shot: null, way: null, timing: 'MISSED', runs: 1, out: null };
    else if (plays !== 'COMPUTER') {
      const shot = plays?.shot ?? null;
      const way = plays?.way ?? null;
      const aim = plays?.aim === undefined ? null : within(plays.aim, -180, 180);
      const timing = plays
        ? timingOf(plays.deltaMs, star.ms + helps(delivery) * SURFACE.ms)
        : 'MISSED';
      ball = {
        ...sent,
        shot,
        way,
        timing,
        ...(aim === null || shot === 'BLOCK' ? {} : { aim }),
        ...resolve(delivery, shot, way, timing, roll(3), aim === null ? null : { aim, field }),
      };
    } else {
      const timing = computerTiming(
        delivery,
        mine,
        meter === undefined || meter === 'GREEN',
        roll(5),
        level,
        star.points + helps(delivery) * SURFACE.points,
      );
      const way = delivery.line ?? (roll(9) < 50 ? 'LEFT' : 'RIGHT');
      const plain = computerShot(
        delivery,
        target === null ? null : target - now.runs,
        most - now.balls,
        roll(6),
      );
      // Now and then something cheeky, when the ball is right for it.
      const cheeky = roll(10) < 14 && !delivery.loose && canGoBehind(delivery, way);
      const swept = roll(10) > 74 && BALLS[delivery.kind].spin && canSweep(delivery);
      const shot = free ? 'BIG' : cheeky ? 'BEHIND' : swept && !delivery.loose ? 'SWEEP' : plain;
      const aim = computerAim(shot, way, field, [roll(12), roll(13), roll(14)]);
      ball = {
        ...sent,
        shot,
        way,
        timing,
        aim,
        ...edgeOf(
          delivery,
          shot,
          timing,
          roll(15),
          field,
          resolve(delivery, shot, way, timing, roll(7), { aim, field }),
        ),
      };
    }
    if (!ball.wide)
      after(
        ball,
        roll,
        reviews,
        input.review === true,
        (side) => (side === batting ? plays : sends) !== 'COMPUTER',
      );
    log.push(ball);
    now.runs += ball.runs + (ball.noball ? 1 : 0);
    if (!ball.wide && !ball.noball) now.balls++;
    if (ball.out) {
      now.wickets++;
      if (input.next !== undefined) order = sooner(order, [input.next], now.wickets + 1);
    }
  }
}

/** A match that must have a winner: after a tie up to 3 Super Overs, then a coin (README "Super Over"). */
export interface TimedMatchInput {
  seed: number;
  batsFirst: Side;
  inputs: readonly TimedInput[];
  level?: Level;
  teams: TimedTeams;
  surface?: Surface;
  rules: TimedRules;
}
export interface TimedMatchState {
  /** The match itself, then each Super Over. */
  parts: TimedState[];
  /** The part being played, or the last one. */
  now: TimedState;
  /** The ball played last, whichever part it was in. */
  last: TimedBall | null;
  winner: Side | null;
  coin: boolean;
}
const SUPER_OVERS = 3;
const noSubs = (t: TimedTeams): TimedTeams => ({
  YOU: { bat: t.YOU.bat, bowl: t.YOU.bowl },
  COMPUTER: { bat: t.COMPUTER.bat, bowl: t.COMPUTER.bowl },
});
export function playTimedMatch(m: TimedMatchInput): TimedMatchState {
  const level = m.level ?? 'NORMAL';
  const main = playTimed(m.seed, m.batsFirst, m.inputs, level, m.teams, m.surface, m.rules);
  const parts = [main];
  let used = main.used;
  // Who batted second bats first in the Super Over, and so on in turn.
  let first: Side = m.batsFirst === 'YOU' ? 'COMPUTER' : 'YOU';
  while (parts.at(-1)?.result === 'TIE' && parts.length <= SUPER_OVERS) {
    const s = playTimed(
      (m.seed + 7919 * parts.length) >>> 0,
      first,
      m.inputs.slice(used),
      level,
      noSubs(main.teams ?? m.teams),
      m.surface,
      { ...m.rules, overs: 1, wickets: 2 },
    );
    parts.push(s);
    used += s.used;
    first = first === 'YOU' ? 'COMPUTER' : 'YOU';
  }
  const now = parts.at(-1) as TimedState;
  const coin = now.result === 'TIE';
  // The coin lands for a side by who batted first, so that both see it fall the same way.
  const other: Side = m.batsFirst === 'YOU' ? 'COMPUTER' : 'YOU';
  return {
    parts,
    now,
    last: parts.flatMap((p) => p.log).at(-1) ?? null,
    winner: now.result === 'TIE' ? (pct(m.seed, 0, 99) < 50 ? m.batsFirst : other) : now.result,
    coin,
  };
}

/** What there is of it on each pitch, in 100. */
const SEAMS: Record<Surface, { pace: number; spin: number }> = {
  NORMAL: { pace: 100, spin: 100 },
  FLAT: { pace: 50, spin: 65 },
  GREEN: { pace: 260, spin: 90 },
  DRY: { pace: 80, spin: 135 },
};
const PITCHES: Record<Length, number> = { SHORT: 9, GOOD: 6, FULL: 3 };
/** Seen from the batter: does it come from the side a left arm bowls from? */
const crossed = (d: Delivery): boolean =>
  ((d.left ?? false) !== (d.flip ?? false)) !== (d.round ?? false);
/** The delivery as the ball path needs it, seen from a right-hander: for `flip` the other way round. `way`: 1 or -1, where it turns if that is not known. */
export function pickOf(d: Delivery, way: 1 | -1 = d.turn ?? 1): Pick {
  // Put on a spot, it does what the player was shown.
  const side = d.at ? 1 : way;
  // What comes in to a right-hander goes away from a left-hander; swing is named by what it does to him.
  const usual = BALLS[d.kind];
  // As much of it as he put on; and a spinner's slower ball has longer to turn.
  const put = d.much ?? 100;
  const slower = usual.spin ? 100 + 2 * (usual.kph - kphOf(d)) : 100;
  const b = {
    ...usual,
    kph: kphOf(d),
    move: canMove(d.kind) ? Math.round((usual.move * put * slower) / 10000) : usual.move,
    swing: Math.round((usual.swing * put) / 100),
  };
  if (d.flip && b.spin) b.move = -b.move;
  // A green one seams and swings more, a dry one turns more, a flat one does less of everything.
  const more = SEAMS[d.on ?? 'NORMAL'][b.spin ? 'spin' : 'pace'];
  const plain = d.kind === 'SPIN' || d.kind === 'FLIGHTED' || !b.spin;
  const lengthM = d.at ? d.at.len / 100 : d.loose ? 0 : isYorker(d) ? 2 : PITCHES[d.length];
  // A full one has no room to turn before it is at the bat.
  const turn = b.spin && d.at ? Math.min(100, Math.max(0, (d.at.len - 150) / 3)) : 100;
  const move = Math.max(-40, Math.min(40, Math.round((b.move * turn * more) / 10000)));
  const does = {
    lengthM,
    paceKph: b.kph,
    ...(crossed(d) ? { left: true } : {}),
    movementCm: plain && !b.swing ? move * side : move,
    ...(b.swing ? { swingCm: Math.round((b.swing * (100 + (more - 100) / 5)) / 100) } : {}),
  };
  const to = d.loose ? 6 * side : d.line === 'RIGHT' ? 42 : d.line === 'LEFT' ? -30 : 3 * side;
  const line = d.at ? lineThrough(d.at.x, lengthM, crossed(d)) : lineTo(to, does);
  // A short one put wide goes on wider: a wide.
  const most = d.at ? 260 : 120;
  return { lineCm: within(line, -most, most), ...does };
}

/** Caught by the wicketkeeper: pushed at too late, off the edge. A matter of the picture only. */
export const behind = (b: TimedBall): boolean =>
  b.out === 'CAUGHT' && !b.edge && b.shot === 'GROUND' && b.timing === 'LATE';
