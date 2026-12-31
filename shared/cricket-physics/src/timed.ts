// The timing match (trial; docs/adr/0086): 2 overs a side against the computer. Batting, press as the ball
// arrives; bowling, choose a ball and stop the meter. Pure: a match is its seed, who bats first and the
// player's inputs, one a ball, replayed the same every time. Percentages are whole numbers.
import type { Pick } from './delivery';

export const BALL_KINDS = ['FAST', 'SLOWER', 'YORKER', 'SPIN'] as const;
export type BallKind = (typeof BALL_KINDS)[number];
export const LENGTHS = ['SHORT', 'GOOD', 'FULL'] as const;
export type Length = (typeof LENGTHS)[number];
/** BEHIND: past the keeper, with the ball's own pace: a scoop, a late cut, a reverse sweep. */
export type TimedShot = 'GROUND' | 'BIG' | 'BEHIND';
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
} as const;

export interface Delivery {
  kind: BallKind;
  length: Length;
  /** Off its spot: a full toss anyone can hit. */
  loose?: boolean;
  /** Wide of the middle: to be hit to that side. None: straight, either side will do. */
  line?: Way;
}
export type TimedInput =
  /** Batting: null, no shot. deltaMs: how late the press was (negative: early). */
  | { bat: { shot: TimedShot; way: Way; deltaMs: number } | null }
  | { bowl: { kind: BallKind; length: Length; meter: number } };

export interface TimedBall {
  innings: 1 | 2;
  over: number;
  batting: Side;
  delivery: Delivery;
  shot: TimedShot | null;
  way: Way | null;
  timing: Timing;
  runs: number;
  wide: boolean;
  out: 'BOWLED' | 'CAUGHT' | null;
  /** Bowling: how the meter was stopped. */
  meter?: 'GREEN' | 'YELLOW' | 'RED';
}
export interface TimedInnings {
  batting: Side;
  runs: number;
  wickets: number;
  /** Fair balls. */
  balls: number;
}
export interface TimedState {
  innings: TimedInnings[];
  log: TimedBall[];
  target: number | null;
  /** The ball to come; `delivery` when the computer bowls. */
  next: { innings: 1 | 2; batting: Side; over: number; delivery: Delivery | null } | null;
  result: Side | 'TIE' | null;
}

/** mulberry32, one number for each ball and purpose, so that no choice moves the later ones. */
function pct(seed: number, ball: number, salt: number): number {
  let t = (seed + Math.imul(ball + 1, 0x9e3779b1) + Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) * 100) / 2 ** 32);
}

export function timingOf(deltaMs: number): Timing {
  const a = Math.abs(deltaMs);
  if (a <= TIMED.perfectMs) return 'PERFECT';
  if (a <= TIMED.goodMs) return 'GOOD';
  if (a > TIMED.reachMs) return 'MISSED';
  return deltaMs < 0 ? 'EARLY' : 'LATE';
}
export const meterOf = (meter: number): 'GREEN' | 'YELLOW' | 'RED' =>
  Math.abs(meter) <= TIMED.green ? 'GREEN' : Math.abs(meter) <= TIMED.yellow ? 'YELLOW' : 'RED';

type Outcome = { runs: TimedBall['runs']; out: TimedBall['out'] };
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
  if (d.kind === 'YORKER' || d.kind === 'SLOWER') return false;
  if (way === 'LEFT') return d.length !== 'SHORT';
  return d.length !== 'FULL' || d.kind === 'SPIN';
};

/**
 * The wrong shot for the ball costs one step of timing: a yorker cannot be lifted, a short ball not
 * pushed, and a ball to one side not dragged to the other.
 */
const wrongShot = (d: Delivery, shot: TimedShot, way: Way | null) =>
  !d.loose &&
  ((d.line !== undefined && d.line !== way) ||
    (d.kind === 'YORKER' && shot === 'BIG') ||
    (d.length === 'SHORT' && shot === 'GROUND') ||
    (shot === 'BEHIND' && !canGoBehind(d, way)));

function resolve(
  d: Delivery,
  shot: TimedShot | null,
  way: Way | null,
  timing: Timing,
  roll: number,
): Outcome {
  if (shot === null || timing === 'MISSED') {
    // Past the bat: a short ball goes over the stumps; the fuller, the likelier it hits them.
    const straight = d.loose
      ? 20
      : d.kind === 'YORKER'
        ? 65
        : { SHORT: 0, GOOD: 35, FULL: 50 }[d.length];
    const hits = d.line ? Math.floor(straight / 2) : straight;
    return { runs: 0, out: roll < hits ? 'BOWLED' : null };
  }
  const steps = ['PERFECT', 'GOOD', 'POOR'] as const;
  const step = timing === 'PERFECT' ? 0 : timing === 'GOOD' ? 1 : 2;
  const row = TABLE[shot][steps[Math.min(2, step + (wrongShot(d, shot, way) ? 1 : 0))] ?? 'POOR'];
  let x = roll;
  for (const [share, what] of row) {
    if (x < share) return what === C ? { runs: 0, out: C } : { runs: what, out: null };
    x -= share;
  }
  return { runs: 0, out: null };
}

/** The computer's ball: any of the four, rarely the same three times running. */
function computerBall(seed: number, i: number, before: readonly TimedBall[]): Delivery {
  const [a, b] = [before.at(-1)?.delivery.kind, before.at(-2)?.delivery.kind];
  let k = pct(seed, i, 1) % BALL_KINDS.length;
  if (a !== undefined && a === b && BALL_KINDS[k] === a) k = (k + 1) % BALL_KINDS.length;
  const kind = BALL_KINDS[k] as BallKind;
  const length = kind === 'YORKER' ? 'FULL' : (LENGTHS[pct(seed, i, 2) % 3] as Length);
  const side = pct(seed, i, 8);
  if (side < 34) return { kind, length };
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
): Timing {
  const edge = EDGE[level];
  if (d.loose) return roll < 45 + edge ? 'PERFECT' : roll < 80 + edge ? 'GOOD' : 'EARLY';
  const read = before.slice(-3).filter((b) => b.delivery.kind === d.kind && !b.wide).length;
  const last = before.at(-1)?.delivery.kind;
  const fooled = d.kind === 'SLOWER' && last === 'FAST' ? 16 : 0;
  const yorker = d.kind === 'YORKER' && green ? 14 : 0;
  const perfect = Math.max(
    4,
    25 + edge + 13 * read - (green ? 5 : 0) - Math.floor(fooled / 2) - Math.floor(yorker / 2),
  );
  const good = 42 + 4 * read - (green ? 4 : 0);
  const missed = Math.max(3, 12 - Math.trunc(edge / 2) - 4 * read + (green ? 4 : 0) + yorker);
  if (roll < perfect) return 'PERFECT';
  if (roll < perfect + good) return 'GOOD';
  if (roll < 100 - missed) return d.kind === 'SLOWER' ? 'EARLY' : 'LATE';
  return 'MISSED';
}

/** Big hits: more for a short ball and when the runs needed ask for them; a yorker is dug out. */
function computerShot(d: Delivery, need: number | null, left: number, roll: number): TimedShot {
  const rate = need === null ? 9 : (need * 6) / Math.max(1, left);
  let big = Math.min(80, 15 + Math.round(rate * 2.2));
  if (d.kind === 'YORKER') big -= 20;
  if (d.length === 'SHORT') big += 20;
  return d.loose || roll < big ? 'BIG' : 'GROUND';
}

/** Where the player's ball really goes. */
function bowled(b: { kind: BallKind; length: Length; meter: number }, roll: number, line?: Way) {
  const meter = meterOf(b.meter);
  const wanted: Delivery = {
    kind: b.kind,
    length: b.kind === 'YORKER' ? 'FULL' : b.length,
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

/** The match as far as it has been played. An input for the other job (a bat while bowling) ends it there. */
export function playTimed(
  seed: number,
  batsFirst: Side,
  inputs: readonly TimedInput[],
  level: Level = 'NORMAL',
): TimedState {
  const other = (s: Side): Side => (s === 'YOU' ? 'COMPUTER' : 'YOU');
  const innings: TimedInnings[] = [{ batting: batsFirst, runs: 0, wickets: 0, balls: 0 }];
  const log: TimedBall[] = [];
  const most = TIMED.overs * 6;
  let used = 0;
  for (;;) {
    const now = innings.at(-1) as TimedInnings;
    const target = innings.length === 2 ? (innings[0] as TimedInnings).runs + 1 : null;
    const over = now.balls >= most || now.wickets >= TIMED.wickets;
    if (over || (target !== null && now.runs >= target)) {
      if (target === null) {
        innings.push({ batting: other(now.batting), runs: 0, wickets: 0, balls: 0 });
        continue;
      }
      const result =
        now.runs >= target ? now.batting : now.runs === target - 1 ? 'TIE' : other(now.batting);
      return { innings, log, target, next: null, result };
    }
    const no = innings.length as 1 | 2;
    const mine = log.filter((b) => b.innings === no);
    const batting = now.batting;
    const theirs = batting === 'YOU' ? computerBall(seed, log.length, mine) : null;
    const input = inputs[used];
    const fits = input !== undefined && (theirs ? 'bat' in input : 'bowl' in input);
    if (!fits)
      return {
        innings,
        log,
        target,
        next: { innings: no, batting, over: Math.floor(now.balls / 6), delivery: theirs },
        result: null,
      };
    used++;
    const roll = (salt: number) => pct(seed, log.length, salt);
    const at = { innings: no, over: Math.floor(now.balls / 6), batting };
    let ball: TimedBall;
    if ('bat' in input) {
      const delivery = theirs as Delivery;
      const shot = input.bat?.shot ?? null;
      const way = input.bat?.way ?? null;
      const timing = input.bat ? timingOf(input.bat.deltaMs) : 'MISSED';
      ball = {
        ...at,
        delivery,
        shot,
        way,
        timing,
        wide: false,
        ...resolve(delivery, shot, way, timing, roll(3)),
      };
    } else {
      const { delivery, wide, meter } = bowled(
        input.bowl,
        roll(4),
        roll(8) < 34 ? undefined : roll(8) < 67 ? 'LEFT' : 'RIGHT',
      );
      const timing = computerTiming(delivery, mine, meter === 'GREEN', roll(5), level);
      const way = delivery.line ?? (roll(9) < 50 ? 'LEFT' : 'RIGHT');
      const plain = computerShot(
        delivery,
        target === null ? null : target - now.runs,
        most - now.balls,
        roll(6),
      );
      // Now and then something cheeky, when the ball is right for it.
      const cheeky = roll(10) < 14 && !delivery.loose && canGoBehind(delivery, way);
      const shot = cheeky ? 'BEHIND' : plain;
      ball = wide
        ? {
            ...at,
            delivery,
            shot: null,
            way: null,
            timing: 'MISSED',
            runs: 1,
            wide,
            out: null,
            meter,
          }
        : {
            ...at,
            delivery,
            shot,
            way,
            timing,
            wide,
            meter,
            ...resolve(delivery, shot, way, timing, roll(7)),
          };
    }
    log.push(ball);
    now.runs += ball.runs;
    if (!ball.wide) now.balls++;
    if (ball.out) now.wickets++;
  }
}

const KPH: Record<BallKind, number> = { FAST: 138, SLOWER: 104, YORKER: 136, SPIN: 84 };
const PITCHES: Record<Length, number> = { SHORT: 9, GOOD: 6, FULL: 3 };
/** The delivery as the ball path needs it. `side`: 1 or -1, which way a spinner turns. */
export function pickOf(d: Delivery, side: 1 | -1 = 1): Pick {
  return {
    lineCm: d.loose ? 6 * side : d.line === 'RIGHT' ? 42 : d.line === 'LEFT' ? -30 : 3 * side,
    lengthM: d.loose ? 0 : d.kind === 'YORKER' ? 2 : PITCHES[d.length],
    paceKph: KPH[d.kind],
    movementCm: d.kind === 'SPIN' ? 26 * side : 4 * side,
  };
}

/** Caught by the wicketkeeper: pushed at too late, off the edge. A matter of the picture only. */
export const behind = (b: TimedBall): boolean =>
  b.out === 'CAUGHT' && b.shot === 'GROUND' && b.timing === 'LATE';
