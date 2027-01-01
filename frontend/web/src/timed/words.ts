// The timing match in words (docs/adr/0086). Pure; tested in test/timed.test.ts.
import {
  BALLS,
  type BallKind,
  type BowlStyle,
  behind,
  comesTo,
  type Delivery,
  isYorker,
  kphOf,
  type Length,
  lengthAt,
  type Side,
  type Surface,
  type TimedBall,
  type TimedInnings,
  type TimedShot,
  type TimedState,
  type Timing,
} from '@arena/cricket-physics';

/** On its button, in a sentence, and what it does to the batter, who is right-handed here. */
export const KIND_WORDS: Record<BallKind, readonly [string, string, string]> = {
  FAST: ['Fast', 'fast ball', 'Straight and quick.'],
  MEDIUM: ['Medium', 'medium-paced ball', 'Less pace than he expects.'],
  SLOWER: ['Slow', 'slower ball', 'Best straight after a fast one: he swings too early.'],
  YORKER: ['Yorker', 'yorker', 'At his toes.'],
  INSWING: ['Inswing', 'inswinger', 'Curves in to the batter.'],
  OUTSWING: ['Outswing', 'outswinger', 'Curves away from the batter.'],
  SPIN: ['Spin', 'spinning ball', 'Turns off the pitch.'],
  FLIGHTED: ['Flighted', 'flighted ball', 'Slow and through the air.'],
  QUICKER: ['Quicker', 'quicker ball', 'Hurries on, hardly turning.'],
  OFF_BREAK: ['Off break', 'off break', 'Turns in to the batter.'],
  CARROM: ['Carrom ball', 'carrom ball', 'Goes the other way: away from the batter.'],
  ARM_BALL: ['Arm ball', 'arm ball', 'Goes straight on.'],
  LEG_BREAK: ['Leg break', 'leg break', 'Turns away from the batter.'],
  GOOGLY: ['Googly', 'googly', 'Looks like a leg break, but turns in.'],
  FLIPPER: ['Flipper', 'flipper', 'Quicker, low and straight.'],
  LEFT_SPIN: ['Left-arm spin', 'left-arm spinning ball', 'Turns away from the batter.'],
  WRIST_SPIN: ['Wrist spin', 'left-arm wrist spinning ball', 'Turns in to the batter.'],
  WRIST_GOOGLY: ['Googly', 'left-arm googly', 'Looks like his other one, but turns away.'],
};
/** How much swing or spin he puts on it, in 100 of the usual. */
export const muchWords = (much: number): string =>
  much < 15
    ? 'none'
    : much < 75
      ? 'a little'
      : much <= 110
        ? 'normal'
        : much < 135
          ? 'a lot'
          : 'the most';
export const STYLE_WORDS: Record<BowlStyle, string> = {
  PACE: 'Pace bowler',
  LEFT_PACE: 'Left-arm pace bowler',
  OFF: 'Off spinner',
  LEG: 'Leg spinner',
  LEFT_ORTHODOX: 'Left-arm spinner',
  LEFT_WRIST: 'Left-arm wrist spinner',
  SPIN: 'Spinner',
};
export const SHOT_WORDS: Record<TimedShot, string> = {
  BIG: 'Big hit',
  GROUND: 'Along the ground',
  BLOCK: 'Block',
  SWEEP: 'Sweep',
  BEHIND: 'Behind',
  ACROSS: 'Inside out',
};
/** What a ball does to this batter: a spinner's turns the other way for a left-hander. */
export const does = (k: BallKind, flip: boolean): string => {
  const say = KIND_WORDS[k][2];
  if (!flip || !BALLS[k].spin) return say;
  return say.replace(/in to the batter|away from the batter|in(?=\.$)|away(?=\.$)/, (w) =>
    w.startsWith('in')
      ? w.replace('in to', 'away from').replace(/^in$/, 'away')
      : w.replace('away from', 'in to').replace(/^away$/, 'in'),
  );
};
/** Where the ball would pitch, and what that is. */
export function spotWords(d: Delivery): string {
  const { x, len } = d.at ?? { x: 0, len: 600 };
  const spin = BALLS[d.kind].spin;
  const length = isYorker(d)
    ? 'Yorker'
    : len >= 1000 && !spin
      ? 'Bouncer'
      : LENGTH_WORDS[lengthAt(len)];
  const side = x > 18 ? 'outside off' : x < -14 ? 'on the leg side' : 'on the stumps';
  return `${length}, ${side}${comesTo(d) === null ? ': that would be a wide' : ''}`;
}
/** The pitches to choose from, and what each does. */
export const SURFACE_WORDS: Record<Surface, readonly [string, string]> = {
  NORMAL: ['Normal', 'A fair pitch for everybody.'],
  FLAT: ['Flat', 'Good for batting: little spin, little swing.'],
  GREEN: ['Green', 'Good for fast bowlers: more swing and movement.'],
  DRY: ['Dry', 'Good for spinners: cracked, and it turns a lot.'],
};
/** The third umpire's three steps. */
export const TRACK_WORDS = {
  pitched: { LINE: 'In line', OFF: 'Outside off', LEG: 'Outside leg', FULL: 'Full toss' },
  impact: { LINE: 'In line', OFF: 'Outside off', LEG: 'Outside leg' },
  stumps: { HITTING: 'Hitting', CALL: "Umpire's call", MISSING: 'Missing' },
} as const;
export const ROLE_WORDS = {
  BAT: 'Batter',
  WK: 'Keeper',
  AR: 'All-rounder',
  PACE: 'Pace bowler',
  SPIN: 'Spinner',
} as const;
export const LENGTH_WORDS: Record<Length, string> = {
  SHORT: 'Short',
  GOOD: 'Good length',
  FULL: 'Full',
};
const TIMING = {
  PERFECT: 'Perfect timing!',
  GOOD: 'Good timing.',
  EARLY: 'Too early.',
  LATE: 'Too late.',
  MISSED: 'Missed it.',
} as const;
const METER = { GREEN: 'Right on the spot.', YELLOW: 'A little off.', RED: 'It slipped!' } as const;

const what = (b: TimedBall): string =>
  b.noball
    ? `No-ball, his foot was over the line: 1 run more. ${came(b)}`
    : `${b.free ? 'Free hit. ' : ''}${came(b)}`;
const came = (b: TimedBall) =>
  b.saved
    ? `${b.saved === 'BOWLED' ? 'Bowled' : 'Caught'}, but not out.`
    : b.wide
      ? 'Wide, 1 run.'
      : b.out === 'BOWLED'
        ? 'Bowled!'
        : b.out === 'LBW'
          ? b.lbw?.review
            ? b.lbw.given
              ? 'LBW! The review did not save him.'
              : 'LBW! Given on review.'
            : 'LBW!'
          : b.out === 'RUN_OUT'
            ? b.runs
              ? 'Run out! One run first.'
              : 'Run out!'
            : b.lbw
              ? b.lbw.review?.out === false && b.lbw.given
                ? 'Not out! Saved by the review.'
                : 'Not out.'
              : b.out === 'CAUGHT'
                ? behind(b)
                  ? 'Caught behind!'
                  : b.own
                    ? 'Caught and bowled!'
                    : b.edge
                      ? 'Edged and caught!'
                      : 'Caught!'
                : b.runs === 6
                  ? 'SIX!'
                  : b.runs === 4
                    ? b.edge
                      ? 'FOUR! Off the edge.'
                      : 'FOUR!'
                    : b.runs
                      ? `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}${b.aim === undefined ? '' : ` ${zone(b.aim)}`}.`
                      : b.shot === 'BLOCK' && b.timing !== 'MISSED'
                        ? 'Blocked.'
                        : 'No run.';

/** The part of the ground a hit went to; the batter is right-handed. */
export function zone(aim: number): string {
  const a = Math.abs(aim);
  if (a > 160) return 'over the keeper';
  if (a <= 12) return 'straight back';
  const places =
    aim > 0
      ? ([
          [30, 'to long-off'],
          [58, 'to cover'],
          [105, 'to point'],
          [160, 'to third man'],
        ] as const)
      : ([
          [35, 'to long-on'],
          [75, 'to midwicket'],
          [110, 'to square leg'],
          [160, 'to fine leg'],
        ] as const);
  return places.find(([to]) => a <= to)?.[1] ?? '';
}

const ballName = (d: Delivery) =>
  d.loose
    ? 'a full toss'
    : isYorker(d)
      ? 'a yorker'
      : `a ${LENGTH_WORDS[d.length].toLowerCase()} ${KIND_WORDS[d.kind][1]}`;

/** "SIX! Perfect timing! It was a slower ball." */
export function ballLine(b: TimedBall): string {
  if (b.batting === 'COMPUTER')
    return `${what(b)} ${b.meter ? `${METER[b.meter]} ${kphOf(b.delivery)} km/h.` : ''}`.trim();
  const line = b.delivery.line;
  const wrong =
    b.shot && b.shot !== 'BLOCK' && line && (b.way !== line) === (b.shot !== 'ACROSS')
      ? ` It was on the ${(line === 'LEFT') === !b.delivery.flip ? 'left' : 'right'} side.`
      : '';
  return `${what(b)} ${b.shot ? TIMING[b.timing] : 'No shot.'} It was ${ballName(b.delivery)}.${wrong}`;
}

/** Shown the moment the bat is swung. */
export const SWING_WORDS: Record<Timing, string> = {
  PERFECT: 'Perfect!',
  GOOD: 'Good',
  EARLY: 'Too early',
  LATE: 'Too late',
  MISSED: 'Missed',
};

export const score = (i: TimedInnings) =>
  `${i.runs}/${i.wickets} (${Math.floor(i.balls / 6)}.${i.balls % 6})`;

export function chase(s: TimedState): string | null {
  const now = s.innings[1];
  if (s.target === null || !now || s.result) return null;
  const [need, left] = [s.target - now.runs, s.rules.overs * 6 - now.balls];
  return `${now.batting === 'YOU' ? 'You need' : 'They need'} ${need} from ${left} ${left === 1 ? 'ball' : 'balls'}`;
}

export function resultWords(
  s: { winner: Side | 'TIE' | null; part: number; coin: boolean },
  rival = 'The computer',
): string {
  const how = s.coin ? ' On the toss of a coin.' : s.part ? ' In the Super Over.' : '';
  return s.winner === 'TIE'
    ? 'A tie!'
    : `${s.winner === 'YOU' ? 'You won!' : `${rival} won.`}${how}`;
}
/** A ball in the row under the score. */
export const ballMark = (b: TimedBall) =>
  b.noball
    ? `${b.runs || ''}nb${b.out ? ' W' : ''}`
    : b.out
      ? `${(b.out === 'RUN_OUT' && b.runs) || ''}W`
      : b.wide
        ? 'wd'
        : String(b.runs);
/** From here up the speed meter is a no-ball: his foot is over the line. */
export const LINE_AT = 0.82;
/** Where the marker of the speed meter is, 0 to 1: it runs from one end to the other and back. */
export function dialAt(ms: number, sweepMs: number): number {
  const t = (((ms / sweepMs) % 2) + 2) % 2;
  return t < 1 ? t : 2 - t;
}
