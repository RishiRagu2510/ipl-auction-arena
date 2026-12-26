// Deleting an account across modules, in one transaction (P1-03; README "Account deletion").
import { deleteIdentity } from '@arena/identity';
import { onAccountDeleted } from '@arena/league';
import { forgetPredictions } from '@arena/tournament';
import type { Db } from '../db/client';

/** Returns the franchises the account held, now run by bots (the auction is told by the caller). */
export async function deleteAccount(
  db: Db,
  userId: string,
): Promise<{ leagueId: string; franchiseId: number }[]> {
  return db.transaction(async (tx) => {
    await deleteIdentity(tx, userId);
    await forgetPredictions(tx, userId);
    return onAccountDeleted(tx, userId);
  });
}
