// The timing match in words (docs/adr/0086). Pure; tested in test/timed.test.ts.
import {
  type BallKind,
  behind,
  type Length,
  type TimedBall,
  type TimedInnings,
  type TimedState,
  type Timing,
} from '@arena/cricket-physics';

export const KIND_WORDS: Record<BallKind, string> = {
  FAST: 'Fast',
  SLOWER: 'Slower',
  YORKER: 'Yorker',
  SPIN: 'Spin',
};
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

const what = (b: TimedBall) =>
  b.wide
    ? 'Wide, 1 run.'
    : b.out === 'BOWLED'
      ? 'Bowled!'
      : b.out === 'CAUGHT'
        ? behind(b)
          ? 'Caught behind!'
          : 'Caught!'
        : b.runs === 6
          ? 'SIX!'
          : b.runs === 4
            ? 'FOUR!'
            : b.runs
              ? `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}.`
              : 'No run.';

const ballName = ({ kind, length, loose }: TimedBall['delivery']) =>
  loose
    ? 'a full toss'
    : kind === 'YORKER'
      ? 'a yorker'
      : `a ${LENGTH_WORDS[length].toLowerCase()} ${{ FAST: 'fast', SLOWER: 'slower', SPIN: 'spin' }[kind]} ball`;

/** "SIX! Perfect timing! It was a slower ball." */
export function ballLine(b: TimedBall): string {
  if (b.batting === 'COMPUTER') return `${what(b)} ${b.meter ? METER[b.meter] : ''}`.trim();
  const line = b.delivery.line;
  const wrong =
    b.shot && line && b.way !== line ? ` It was on the ${line.toLowerCase()} side.` : '';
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
  const [need, left] = [s.target - now.runs, 12 - now.balls];
  return `${now.batting === 'YOU' ? 'You need' : 'They need'} ${need} from ${left} ${left === 1 ? 'ball' : 'balls'}`;
}

export function resultWords(s: TimedState): string {
  return s.result === 'TIE' ? 'A tie!' : s.result === 'YOU' ? 'You won!' : 'The computer won.';
}
/** A ball in the row under the score. */
export const ballMark = (b: TimedBall) => (b.out ? 'W' : b.wide ? 'wd' : String(b.runs));
/** Where the meter's marker is, -100 to 100: it runs from one end to the other and back. */
export function meterAt(ms: number, sweepMs: number): number {
  const t = (((ms / sweepMs) % 2) + 2) % 2;
  return (t < 1 ? t : 2 - t) * 200 - 100;
}
