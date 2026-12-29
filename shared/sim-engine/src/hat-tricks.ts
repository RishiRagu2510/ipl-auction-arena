// Hat-tricks (docs/adr/0075): wickets credited to a bowler with 3 of his balls in a row, in the 20-over
// innings only; an over's break does not end the run, a run out or any other ball does.
import type { MatchResult } from './match';

export function hatTricks(m: Pick<MatchResult, 'events'>): { playerId: number; count: number }[] {
  const run = new Map<number, number>();
  const tricks = new Map<number, number>();
  for (const e of m.events) {
    const now = e.wicket?.bowlerCredited ? (run.get(e.bowler) ?? 0) + 1 : 0;
    run.set(e.bowler, now);
    // 4 in 4 is still one hat-trick; 6 in 6 are two.
    if (now > 0 && now % 3 === 0) tricks.set(e.bowler, (tricks.get(e.bowler) ?? 0) + 1);
  }
  return [...tricks].map(([playerId, count]) => ({ playerId, count }));
}
