// The league half of deleting an account (README "Account deletion", "Owner leaves a league").
// History stays: contracts, results and chat keep their links; names show as "Former owner".

import { vacate } from './leagues';
import type { SqlClient } from './sql';

/**
 * Hands the deleted owner's franchises to bots and passes creator duty on, as when an owner
 * leaves (leagues.ts vacate). League history keeps its links.
 */
export async function onAccountDeleted(db: SqlClient, userId: string): Promise<void> {
  const { rows } = await db.query<{ league_id: string }>(
    'SELECT league_id FROM league.league_franchises WHERE owner_user_id = $1',
    [userId],
  );
  for (const { league_id } of rows) await vacate(db, league_id, userId);
}
