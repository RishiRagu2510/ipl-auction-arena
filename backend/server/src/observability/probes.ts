// Gauges the worker role reads for the alerts (ROADMAP P7-04; docs/adr/0058): work that should
// move and has stopped. Each probe is a few cheap queries, run once a minute at export.
import type { Db } from '../db/client';
import { JOBS_SCHEMA } from '../jobs/queues';
import type { ValkeyClient } from '../valkey/client';
import type { Probe } from './metrics';

/** Age of the oldest auction ledger entry not yet written to PostgreSQL (0 when none waits). */
export function ledgerProbe(valkey: ValkeyClient, ledgerKey: string): Probe {
  return {
    gauges: {
      'arena.ledger.oldest_pending_seconds': {
        description: 'Age of the oldest accepted bid or sale not yet saved to PostgreSQL',
        unit: 's',
      },
    },
    async read() {
      // The writer deletes each entry once it is in PostgreSQL, so the first entry is the oldest
      // still waiting. Stream ids start with their time in milliseconds.
      const first = (await valkey.xrange(ledgerKey, '-', '+', 'COUNT', 1)) as [string, string[]][];
      const id = first[0]?.[0];
      const age = id ? Math.max(0, (Date.now() - Number(id.split('-')[0])) / 1000) : 0;
      return [{ name: 'arena.ledger.oldest_pending_seconds', value: age }];
    },
  };
}

/** Background jobs per queue: the oldest one due and not started, and recent failures. */
export function jobsProbe(db: Db, queues: readonly string[]): Probe {
  return {
    gauges: {
      'arena.jobs.oldest_due_seconds': {
        description: 'Age of the oldest job that is due and not started, per queue',
        unit: 's',
      },
      'arena.jobs.failed_recent': {
        description: 'Jobs that failed in the last 15 minutes, per queue',
      },
    },
    async read() {
      const { rows } = await db.query<{ name: string; oldest: string | null; failed: string }>(
        `SELECT name,
                extract(epoch FROM now() - min(start_after) FILTER (WHERE state IN ('created', 'retry') AND start_after <= now())) AS oldest,
                count(*) FILTER (WHERE state = 'failed' AND completed_on > now() - interval '15 minutes') AS failed
           FROM ${JOBS_SCHEMA}.job
          WHERE state IN ('created', 'retry', 'failed')
          GROUP BY name`,
      );
      const byName = new Map(rows.map((r) => [r.name, r]));
      // Every queue reports, so a quiet queue reads 0 rather than nothing.
      return queues.flatMap((queue) => {
        const r = byName.get(queue);
        return [
          {
            name: 'arena.jobs.oldest_due_seconds',
            value: Math.max(0, Number(r?.oldest ?? 0)),
            attributes: { queue },
          },
          {
            name: 'arena.jobs.failed_recent',
            value: Number(r?.failed ?? 0),
            attributes: { queue },
          },
        ];
      });
    },
  };
}

/** WAL archiving to the backups (P7-02): on or off, failing or not, and time since the last one. */
export function archiverProbe(db: Db): Probe {
  return {
    gauges: {
      'arena.postgres.archiving': {
        description: '1 when continuous archiving is on',
      },
      'arena.postgres.archive_failing': {
        description: '1 when the last archive attempt failed',
      },
      'arena.postgres.archive_age_seconds': {
        description: 'Time since a WAL file was last archived (or since PostgreSQL started)',
        unit: 's',
      },
    },
    async read() {
      const { rows } = await db.query<{ on: boolean; failing: boolean; age: string | null }>(
        `SELECT current_setting('archive_mode') <> 'off' AS on,
                coalesce(last_failed_time > coalesce(last_archived_time, '-infinity'), false) AS failing,
                extract(epoch FROM now() - coalesce(last_archived_time, pg_postmaster_start_time())) AS age
           FROM pg_stat_archiver`,
      );
      const r = rows[0];
      if (!r) return [];
      return [
        { name: 'arena.postgres.archiving', value: r.on ? 1 : 0 },
        { name: 'arena.postgres.archive_failing', value: r.failing ? 1 : 0 },
        ...(r.age === null
          ? []
          : [{ name: 'arena.postgres.archive_age_seconds', value: Number(r.age) }]),
      ];
    },
  };
}
