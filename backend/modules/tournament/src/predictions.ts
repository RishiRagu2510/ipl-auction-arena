// Match predictions in the database (docs/adr/0074). The server decides when a pick may be made
// and who may see it; this only stores.
import type { SqlClient } from './sql';

export interface StoredPrediction {
  userId: string;
  matchNo: number;
  pick: number;
}

export async function savePrediction(
  db: SqlClient,
  tournamentId: string,
  p: StoredPrediction,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.predictions (tournament_id, match_no, user_id, pick)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tournament_id, match_no, user_id) DO UPDATE SET pick = $4, picked_at = now()`,
    [tournamentId, p.matchNo, p.userId, p.pick],
  );
}

export async function seasonPredictions(
  db: SqlClient,
  tournamentId: string,
): Promise<StoredPrediction[]> {
  const { rows } = await db.query<{ user_id: string; match_no: number; pick: number }>(
    `SELECT user_id, match_no, pick FROM tournament.predictions
      WHERE tournament_id = $1 ORDER BY match_no, user_id`,
    [tournamentId],
  );
  return rows.map((r) => ({ userId: r.user_id, matchNo: r.match_no, pick: r.pick }));
}

/** Account deletion: the person's picks go with the account. */
export async function forgetPredictions(db: SqlClient, userId: string): Promise<void> {
  await db.query('DELETE FROM tournament.predictions WHERE user_id = $1', [userId]);
}
