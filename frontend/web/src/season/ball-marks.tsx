// Balls as coloured marks, on the scorecard and in a live match.
import { ballKind } from './lineup';

const BALL_LOOK: Record<ReturnType<typeof ballKind>, string> = {
  WICKET: 'bg-bad font-bold text-night-950',
  SIX: 'bg-gold-400 font-bold text-night-950',
  FOUR: 'bg-sky-300 font-bold text-night-950',
  DOT: 'text-ink-muted ring-1 ring-night-600',
  EXTRA: 'text-ink ring-1 ring-ink-faint',
  RUNS: 'bg-night-600 text-ink',
};

/** Each ball as a mark with what it was written in it, so colour is never the only sign. */
export const Balls = ({ balls }: { balls: readonly string[] }) => (
  <span className="flex flex-wrap gap-1">
    {balls.map((b, i) => (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: a list of balls, in order
        key={i}
        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] tabular-nums ${BALL_LOOK[ballKind(b)]}`}
      >
        {b}
      </span>
    ))}
  </span>
);
