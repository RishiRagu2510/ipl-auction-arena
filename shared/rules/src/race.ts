// The playoff race (docs/adr/0075): what each team of a table still needs to finish in its top 2.
// Exact, not estimated: a team is "through" or "out" only when no set of results of the matches
// left can change it. Places go by points, then wins; a tie on both is net run rate, which no one
// can know beforehand, so it is never counted as certain either way. Matches left are taken to have a
// winner, as simulated matches always do.
import type { StandingRow } from './standings';

export interface RaceRow {
  franchiseId: number;
  status: 'THROUGH' | 'OUT' | 'RACE';
  /** League matches it still has to play. */
  left: number;
  /** Wins that make sure of a place whatever the others do; null: its own wins cannot. */
  winsNeeded: number | null;
  /** Defeats it can take and still have a chance. */
  canLose: number;
}

type Score = { points: number; won: number };
type Match = { home: number; away: number };

const plus = (s: Score, wins: number): Score => ({
  points: s.points + 2 * wins,
  won: s.won + wins,
});
/** Positive: a is ahead of b before net run rate. */
const ahead = (a: Score, b: Score) => a.points - b.points || a.won - b.won;

/** Every way to choose `size` of the first `n` numbers. */
function choices(n: number, size: number): number[][] {
  if (size === 0) return [[]];
  if (n < size) return [];
  return [...choices(n - 1, size), ...choices(n - 1, size - 1).map((c) => [...c, n - 1])];
}

export function playoffRace(
  rows: readonly Pick<StandingRow, 'franchiseId' | 'points' | 'won'>[],
  toPlay: readonly Match[],
): RaceRow[] {
  const base = new Map<number, Score>(
    rows.map((r) => [r.franchiseId, { points: r.points, won: r.won }]),
  );
  const count = (list: readonly Match[], a: number, b?: number) =>
    list.filter(
      (m) => (m.home === a || m.away === a) && (b === undefined || m.home === b || m.away === b),
    ).length;
  return rows.map((row) => {
    const me = row.franchiseId;
    const mine = toPlay.filter((m) => m.home === me || m.away === me);
    const others = rows.map((r) => r.franchiseId).filter((id) => id !== me);
    const rest = toPlay.filter((m) => m.home !== me && m.away !== me);
    const foe = (m: Match) => (m.home === me ? m.away : m.home);
    const my = (wins: number) => plus(base.get(me) as Score, wins);
    /** The other teams' scores from my matches alone, when I win those at `won`. */
    const from = (id: number, won: readonly number[]) =>
      plus(base.get(id) as Score, mine.filter((m, i) => !won.includes(i) && foe(m) === id).length);

    /** Can two others both finish level with me or above, if I win exactly these? */
    const threatened = (won: readonly number[]) => {
      const score = my(won.length);
      return others.some((a, i) =>
        others.slice(i + 1).some((b) => {
          const between = count(rest, a, b);
          const [sa, sb] = [
            plus(from(a, won), count(rest, a) - between),
            plus(from(b, won), count(rest, b) - between),
          ];
          for (let k = 0; k <= between; k++)
            if (ahead(plus(sa, k), score) >= 0 && ahead(plus(sb, between - k), score) >= 0)
              return true;
          return false;
        }),
      );
    };
    /** Can I still finish with at most one team clearly above me, if I win exactly these? */
    const possible = (won: readonly number[]) => {
      const score = my(won.length);
      return others.some((top) => {
        // The best case: one team takes everything it can, and nobody else gets past me.
        const three = others.filter((id) => id !== top);
        const among = rest.filter((m) => m.home !== top && m.away !== top);
        const search = (i: number, wins: Map<number, number>): boolean => {
          if (three.some((id) => ahead(plus(from(id, won), wins.get(id) ?? 0), score) > 0))
            return false;
          const m = among[i];
          if (!m) return true;
          return [m.home, m.away].some((w) =>
            search(i + 1, new Map(wins).set(w, (wins.get(w) ?? 0) + 1)),
          );
        };
        return search(0, new Map());
      });
    };

    const n = mine.length;
    let winsNeeded: number | null = null;
    for (let w = 0; w <= n && winsNeeded === null; w++)
      if (choices(n, w).every((c) => !threatened(c))) winsNeeded = w;
    let canLose = -1;
    for (let l = 0; l <= n && choices(n, n - l).some(possible); l++) canLose = l;
    return {
      franchiseId: me,
      status: winsNeeded === 0 ? 'THROUGH' : canLose < 0 ? 'OUT' : 'RACE',
      left: n,
      winsNeeded: canLose < 0 ? null : winsNeeded,
      canLose: Math.max(0, canLose),
    } satisfies RaceRow;
  });
}
