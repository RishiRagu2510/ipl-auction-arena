// Match predictions (docs/adr/0074): points only, never money, and no part of the season's rules.

export type PredictedStage = 'LEAGUE' | 'Q1' | 'ELIM' | 'Q2' | 'FINAL';

/** A right pick: 1 point in the league stage, 2 in the playoffs. */
export const predictionPoints = (stage: PredictedStage): number => (stage === 'LEAGUE' ? 1 : 2);

export interface PredictionRow {
  userId: string;
  points: number;
  right: number;
  /** Picks of matches that have a winner. */
  picked: number;
  /** Shared by equal points. */
  rank: number;
}

/**
 * The season's leaderboard: most points first, equal points share a place. Everyone who picked is
 * in it, also before a result; a match without a winner counts for nobody.
 */
export function predictionTable(
  picks: readonly { userId: string; matchNo: number; pick: number }[],
  results: readonly { matchNo: number; stage: PredictedStage; winner: number | null }[],
): PredictionRow[] {
  const byMatch = new Map(results.map((r) => [r.matchNo, r]));
  const rows = new Map<string, PredictionRow>();
  for (const p of picks) {
    const row = rows.get(p.userId) ?? {
      userId: p.userId,
      points: 0,
      right: 0,
      picked: 0,
      rank: 1,
    };
    rows.set(p.userId, row);
    const r = byMatch.get(p.matchNo);
    if (!r || r.winner === null) continue;
    row.picked++;
    if (r.winner !== p.pick) continue;
    row.right++;
    row.points += predictionPoints(r.stage);
  }
  const out = [...rows.values()].sort(
    (a, b) => b.points - a.points || (a.userId < b.userId ? -1 : 1),
  );
  for (const r of out) r.rank = 1 + out.filter((x) => x.points > r.points).length;
  return out;
}
