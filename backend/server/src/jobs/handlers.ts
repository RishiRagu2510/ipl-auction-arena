// The app's job handlers (worker role).
import { roomOfSeason } from '@arena/auction';
import { purgeOldAnalytics } from '@arena/identity';
import { heldSeasons, purgeOldChat } from '@arena/league';
import type { Db } from '../db/client';
import { type FinishDeps, finishAuction } from '../services/finish';
import { closeDueRetentions, closeRetention } from '../services/retention';
import type { Handlers } from './queues';

export function appHandlers(deps: FinishDeps & { db: Db }): Handlers {
  const { db } = deps;
  return {
    'identity.cleanup': async () => {
      await db.query('DELETE FROM identity.sessions WHERE expires_at < now()');
      await db.query('DELETE FROM identity.verifications WHERE expires_at < now()');
    },
    // Queued when the ledger writes an auction's last entry; throws (and is retried) until the
    // ledger is complete.
    'auction.finish': async ([job]) => {
      const roomId = (job?.data as { roomId?: string } | undefined)?.roomId;
      if (!roomId) throw new Error('auction.finish needs a roomId');
      await finishAuction(deps, roomId);
    },
    // Seasons held for short squads finish once the reserve list allows (owner decision).
    'retention.close': async ([job]) => {
      const seasonId = (job?.data as { seasonId?: string } | undefined)?.seasonId;
      if (!seasonId) throw new Error('retention.close needs a seasonId');
      await closeRetention({ db, events: deps.roomEvents }, seasonId);
    },
    'retention.sweep': async () => {
      await closeDueRetentions({ db, events: deps.roomEvents });
    },
    'chat.purge': async () => {
      await purgeOldChat(db);
    },
    'analytics.purge': async () => {
      await purgeOldAnalytics(db);
    },
    'auction.retry-held': async () => {
      for (const seasonId of await heldSeasons(db)) {
        const roomId = await roomOfSeason(db, seasonId);
        if (roomId) await finishAuction(deps, roomId);
      }
    },
  };
}
