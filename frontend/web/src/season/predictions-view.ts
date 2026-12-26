// What the predictions card shows, from what the server told (docs/adr/0074). Tested in
// test/predictions-view.test.ts.
import type { Predictions } from '@arena/contracts';

/** Matches to pick now (the first matchday that has not started), and the later ones by matchday. */
export function openDays(open: Predictions['open']): {
  next: { matchday: number; matches: Predictions['open'] } | null;
  later: { matchday: number; matches: Predictions['open'] }[];
} {
  const days = [...new Set(open.map((m) => m.matchday))]
    .sort((a, b) => a - b)
    .map((matchday) => ({ matchday, matches: open.filter((m) => m.matchday === matchday) }));
  return { next: days[0] ?? null, later: days.slice(1) };
}

/** Everyone's picks on the latest matchday that started. */
export function latestClosed(closed: Predictions['closed']): Predictions['closed'] {
  const last = Math.max(0, ...closed.map((m) => m.matchday));
  return closed.filter((m) => m.matchday === last);
}

/** First on the leaderboard with at least a point; more than one when shared. */
export const bestPredictors = (table: Predictions['table']): Predictions['table'] =>
  table.filter((r) => r.rank === 1 && r.points > 0);
