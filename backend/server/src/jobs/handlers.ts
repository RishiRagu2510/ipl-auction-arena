// The app's job handlers (worker role).
import { finishedRoom } from '@arena/auction';
import { purgeOldAnalytics, purgeOldProblems } from '@arena/identity';
import { auctionSeasons, purgeOldChat } from '@arena/league';
import type { Db } from '../db/client';
import { type Alert, type AlertDeps, sendAlert } from '../services/alerts';
import { type FinishDeps, finishAuction } from '../services/finish';
import {
  advanceAtDeadline,
  advanceDueStages,
  archiveCompleteSeason,
  type MatchesDeps,
} from '../services/matches';
import { type ReminderDeps, sendDueReminders } from '../services/reminders';
import { closeDueRetentions, closeRetention } from '../services/retention';
import { closeDueTrades } from '../services/trades';
import type { Handlers } from './queues';

export function appHandlers(
  deps: FinishDeps & {
    db: Db;
    reminders?: Omit<ReminderDeps, 'db'>;
    /** "Your turn" alerts (docs/adr/0072). */
    alerts?: Omit<AlertDeps, 'db'>;
    /** Matchdays (P4-03): queuing the next step's job needs the boss. */
    matches?: Omit<MatchesDeps, 'db' | 'events'>;
  },
): Handlers {
  const { db } = deps;
  const matches = deps.matches ? { db, events: deps.roomEvents, ...deps.matches } : null;
  return {
    'identity.cleanup': async () => {
      await db.query('DELETE FROM identity.sessions WHERE expires_at < now()');
      await db.query('DELETE FROM identity.verifications WHERE expires_at < now()');
      await purgeOldProblems(db);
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
    'trades.sweep': async () => {
      await closeDueTrades({ db, events: deps.roomEvents });
    },
    'matches.advance': async ([job]) => {
      const seasonId = (job?.data as { seasonId?: string } | undefined)?.seasonId;
      if (!seasonId) throw new Error('matches.advance needs a seasonId');
      if (matches) await advanceAtDeadline(matches, seasonId);
    },
    'season.archive': async ([job]) => {
      const seasonId = (job?.data as { seasonId?: string } | undefined)?.seasonId;
      if (!seasonId) throw new Error('season.archive needs a seasonId');
      if (matches) await archiveCompleteSeason(matches, seasonId);
    },
    'matches.sweep': async () => {
      if (matches) await advanceDueStages(matches);
    },
    'chat.purge': async () => {
      await purgeOldChat(db);
    },
    'analytics.purge': async () => {
      await purgeOldAnalytics(db);
    },
    // Every minute: session reminders that are due (P3-03).
    'session.reminders': async () => {
      if (deps.reminders) await sendDueReminders({ db, ...deps.reminders });
    },
    'alerts.send': async ([job]) => {
      if (deps.alerts && job) await sendAlert({ db, ...deps.alerts }, job.data as Alert);
    },
    'auction.retry-held': async () => {
      // Also auctions that are over but whose finish ran out of retries. One league's problem does
      // not stop the others.
      for (const seasonId of await auctionSeasons(db)) {
        const roomId = await finishedRoom(db, seasonId);
        if (!roomId) continue;
        try {
          await finishAuction(deps, roomId);
        } catch (e) {
          console.error(`[auction] finish of ${roomId} failed again: ${(e as Error).message}`);
        }
      }
    },
  };
}
