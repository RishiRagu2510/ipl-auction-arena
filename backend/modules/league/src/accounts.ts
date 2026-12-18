// The league half of deleting an account (README "Account deletion", "Owner leaves a league").
// History stays: contracts, results and chat keep their links; names show as "Former owner".

import { vacate } from './leagues';
import type { SqlClient } from './sql';

/**
 * Hands the deleted owner's franchises to bots and passes creator duty on, as when an owner
 * leaves (leagues.ts vacate). League history keeps its links.
 */
export async function onAccountDeleted(
  db: SqlClient,
  userId: string,
): Promise<{ leagueId: string; franchiseId: number }[]> {
  const { rows } = await db.query<{ league_id: string }>(
    'SELECT league_id FROM league.league_franchises WHERE owner_user_id = $1',
    [userId],
  );
  const vacated: { leagueId: string; franchiseId: number }[] = [];
  for (const { league_id } of rows)
    vacated.push({ leagueId: league_id, ...(await vacate(db, league_id, userId)) });
  return vacated;
}

/**
 * The league half of a ban (P1-14; README "Moderation": its franchise goes to a bot): the same as
 * leaving every league, with creator duty passing on. Unbanning does not give franchises back.
 */
export const onAccountBanned = onAccountDeleted;
