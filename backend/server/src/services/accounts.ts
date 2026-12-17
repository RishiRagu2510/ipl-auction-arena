// Deleting an account across modules, in one transaction (P1-03; README "Account deletion").
import { deleteIdentity } from '@arena/identity';
import { onAccountDeleted } from '@arena/league';
import type { Db } from '../db/client';

export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await deleteIdentity(tx, userId);
    await onAccountDeleted(tx, userId);
  });
}
