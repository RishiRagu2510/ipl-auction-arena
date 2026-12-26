// Background jobs on pg-boss, in the jobs schema (README "Jobs and deadlines"; docs/adr/0018).
// A job is written in the same transaction as the state change that needs it (enqueue), so a
// rolled-back change leaves no job and a committed one never loses its job.
import { PgBoss, type QueueOptions, type SendOptions, type WorkHandler } from 'pg-boss';

export const JOBS_SCHEMA = 'jobs';

/** The queues this app uses and their settings. */
export const QUEUES = {
  /** Removes expired sign-in sessions and codes. Runs every hour. */
  'identity.cleanup': { retryLimit: 3, retryDelay: 60, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** Finishes a season's auction once its ledger is complete (P1-10); retried until then. */
  'auction.finish': { retryLimit: 30, retryDelay: 2, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** Hourly and at start: finished auctions whose season has not moved on try again. */
  'auction.retry-held': {
    retryLimit: 1,
    retryDelay: 60,
    expireInSeconds: 600,
    heartbeatSeconds: 30,
  },
  /** A retention window's close at its deadline (P2-02); a repeat does nothing. */
  'retention.close': { retryLimit: 10, retryDelay: 5, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** Every minute: closes any window past its deadline whose job was lost (P2-02). */
  'retention.sweep': { retryLimit: 1, retryDelay: 30, expireInSeconds: 120, heartbeatSeconds: 30 },
  /** Every minute: starts any season whose trade window is past its 48 hours (docs/adr/0065). */
  'trades.sweep': { retryLimit: 1, retryDelay: 30, expireInSeconds: 120, heartbeatSeconds: 30 },
  /** Daily: deletes chat messages older than 30 days (README "Chat"). */
  'chat.purge': { retryLimit: 3, retryDelay: 300, expireInSeconds: 600, heartbeatSeconds: 30 },
  /** Daily: deletes usage events older than 12 months (README "Usage analytics", P2-07). */
  'analytics.purge': { retryLimit: 3, retryDelay: 300, expireInSeconds: 600, heartbeatSeconds: 30 },
  /** A matchday step's deadline (P4-03): lineups lock, or the ready check ends and the matches are played. */
  'matches.advance': { retryLimit: 10, retryDelay: 5, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** After the Final (P4-04): COMPLETE to ARCHIVED with the champion and runner-up; a repeat does nothing. */
  'season.archive': { retryLimit: 10, retryDelay: 5, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** Every minute: any matchday step past its deadline, or season left COMPLETE, whose job was lost. */
  'matches.sweep': { retryLimit: 1, retryDelay: 30, expireInSeconds: 300, heartbeatSeconds: 30 },
  /** Every minute: session reminders that are due (P3-03). No retry: a claimed reminder is never sent twice. */
  'session.reminders': { retryLimit: 0, expireInSeconds: 120, heartbeatSeconds: 30 },
  /** "Your turn" (docs/adr/0072). No retry: an alert is sent once or not at all. */
  'alerts.send': { retryLimit: 0, expireInSeconds: 120, heartbeatSeconds: 30 },
} as const satisfies Record<string, QueueOptions>;
export type QueueName = keyof typeof QUEUES;

export type Handlers = Partial<Record<string, WorkHandler<object>>>;

export interface BossOptions {
  connectionString: string;
  application?: string | undefined;
  /**
   * How often this instance looks for lost jobs (heartbeat stopped, time ran out). pg-boss's default
   * is 60 s; 10 s means a crashed worker's job is retried about 10 s after its heartbeat lapses.
   */
  superviseIntervalSeconds?: number | undefined;
}

export async function openBoss(o: BossOptions): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: o.connectionString,
    schema: JOBS_SCHEMA,
    application_name: o.application ?? 'arena',
    superviseIntervalSeconds: o.superviseIntervalSeconds ?? 10,
    monitorIntervalSeconds: o.superviseIntervalSeconds ?? 10,
  });
  boss.on('error', (e) => console.error(`[jobs] ${e.message}`));
  await boss.start();
  return boss;
}

export async function createQueues(
  boss: PgBoss,
  queues: Record<string, QueueOptions> = QUEUES,
): Promise<void> {
  for (const [name, options] of Object.entries(queues)) {
    if (await boss.getQueue(name)) await boss.updateQueue(name, options);
    else await boss.createQueue(name, options);
  }
}

/** The SQL runner of a transaction (the server's Db inside db.transaction). */
export interface TxSql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** Writes a job inside the caller's transaction. */
export function enqueue(
  boss: PgBoss,
  tx: TxSql,
  name: string,
  data: object,
  options: Omit<SendOptions, 'db'> = {},
) {
  return boss.send(name, data, {
    ...options,
    db: { executeSql: (text, values) => tx.query(text, values) },
  });
}

/** Starts workers for every handler; each job runs one at a time per worker. */
export async function startWorkers(boss: PgBoss, handlers: Handlers): Promise<void> {
  for (const [name, handler] of Object.entries(handlers)) {
    if (handler) await boss.work(name, { pollingIntervalSeconds: 1 }, handler);
  }
}
