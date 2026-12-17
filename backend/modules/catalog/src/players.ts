// Player facts other modules may ask for (they never read catalog tables themselves).
import type { SqlClient } from './seed';

/** Which of these players are overseas. */
export async function overseasPlayerIds(db: SqlClient, playerIds: number[]): Promise<Set<number>> {
  if (playerIds.length === 0) return new Set();
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM catalog.players WHERE id = ANY($1::bigint[]) AND is_overseas',
    [playerIds],
  );
  return new Set(rows.map((r) => Number(r.id)));
}
