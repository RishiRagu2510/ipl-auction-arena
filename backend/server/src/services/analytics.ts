// Usage events from the server (P2-07; docs/adr/0035). Recording never fails the action that caused
// it: a failed insert is logged and dropped. Only accounts that opted in get events (recordEvent).
import type { AnalyticsEvent } from '@arena/contracts';
import { recordEvent } from '@arena/identity';
import type { Db } from '../db/client';

export async function track(
  db: Db,
  userIds: string | readonly string[],
  e: AnalyticsEvent,
  log: { warn: (o: object, m: string) => void } = console as never,
): Promise<void> {
  try {
    await recordEvent(db, userIds, e);
  } catch (err) {
    log.warn({ err, event: e.event }, 'usage event not recorded');
  }
}
