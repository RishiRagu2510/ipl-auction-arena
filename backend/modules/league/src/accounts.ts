// The league half of deleting an account (README "Account deletion", "Owner leaves a league").
// History stays: contracts, results and chat keep their links; names show as "Former owner".

/** The database calls this module needs; the server's client provides them. */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/**
 * Hands the deleted owner's franchises to bots. Where they created a league, creator duty passes to
 * the most recently active human member (the README's attendance-based rule needs session records,
 * which come with live sessions); a league with no other human keeps its creator link, unused.
 */
export async function onAccountDeleted(db: SqlClient, userId: string): Promise<void> {
  await db.query(
    'UPDATE league.league_franchises SET owner_user_id = NULL WHERE owner_user_id = $1',
    [userId],
  );
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM league.leagues WHERE owner_id = $1',
    [userId],
  );
  for (const { id } of rows) {
    const next = await db.query<{ owner_user_id: string }>(
      `SELECT owner_user_id FROM league.league_franchises
        WHERE league_id = $1 AND owner_user_id IS NOT NULL
        ORDER BY last_active_at DESC NULLS LAST, franchise_id LIMIT 1`,
      [id],
    );
    const heir = next.rows[0];
    if (heir)
      await db.query('UPDATE league.leagues SET owner_id = $1 WHERE id = $2', [
        heir.owner_user_id,
        id,
      ]);
  }
}
