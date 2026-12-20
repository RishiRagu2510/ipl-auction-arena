// One database client for PGlite (in-process PostgreSQL, for development and tests) and real
// PostgreSQL (docs/adr/0015). DATABASE_URL picks one:
//   pglite:memory         a fresh database in memory (tests)
//   pglite:<folder>       PGlite keeping its files in that folder (local development)
//   postgres://...        a PostgreSQL server (Docker Compose, staging, production)
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { type Dialect, PostgresDialect } from 'kysely';
import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Runs SQL that may hold several statements (migrations). */
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** A Kysely dialect over the same database, for libraries that need one (Better Auth). */
  kyselyDialect(): Dialect;
}

type Q = <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;

export async function openDb(url: string): Promise<Db> {
  if (url.startsWith('pglite:')) {
    const where = url.slice('pglite:'.length);
    if (where !== 'memory') mkdirSync(where, { recursive: true }); // PGlite does not create parent folders
    const lite = where === 'memory' ? new PGlite() : new PGlite(where);
    await lite.waitReady;
    const wrap = (
      q: Q,
      exec: (t: string) => Promise<unknown>,
    ): Omit<Db, 'transaction' | 'close' | 'kyselyDialect'> => ({
      query: q,
      exec: async (t) => {
        await exec(t);
      },
    });
    const base = wrap(
      (t, p) => lite.query(t, p as never) as never,
      (t) => lite.exec(t),
    );
    return {
      ...base,
      transaction: (fn) =>
        lite.transaction((tx) =>
          fn({
            ...wrap(
              (t, p) => tx.query(t, p as never) as never,
              (t) => tx.exec(t),
            ),
            transaction: () => Promise.reject(new Error('nested transactions are not supported')),
            close: () => Promise.resolve(),
            kyselyDialect: () => {
              throw new Error('open a dialect on the database, not inside a transaction');
            },
          }),
        ),
      close: () => lite.close(),
      kyselyDialect: () => pgliteDialect(lite),
    };
  }
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new pg.Pool({ connectionString: url });
    // A PostgreSQL restart or failover ends pooled connections. The pool reports an idle one as an
    // 'error' event: unheard, Node would stop the whole process (found by the P7-01 drill). The
    // pool drops that connection and opens a new one on the next query. Only the message is
    // logged: the error object holds the connection settings, password included.
    pool.on('error', (e) => console.error(`[db] a pooled connection was lost: ${e.message}`));
    const fromClient = (
      c: pg.PoolClient | pg.Pool,
    ): Omit<Db, 'transaction' | 'close' | 'kyselyDialect'> => ({
      query: (t, p) => c.query(t, p) as never,
      exec: async (t) => {
        await c.query(t);
      },
    });
    return {
      ...fromClient(pool),
      transaction: async (fn) => {
        const c = await pool.connect();
        // A checked-out connection reports its loss on itself: keep it, so the original error is
        // the one thrown and the broken connection is not given back to the pool.
        let lost: Error | null = null;
        const onError = (e: Error) => {
          lost = e;
        };
        c.on('error', onError);
        try {
          await c.query('BEGIN');
          const out = await fn({
            ...fromClient(c),
            transaction: () => Promise.reject(new Error('nested transactions are not supported')),
            close: () => Promise.resolve(),
            kyselyDialect: () => {
              throw new Error('open a dialect on the database, not inside a transaction');
            },
          });
          await c.query('COMMIT');
          return out;
        } catch (e) {
          if (!lost) await c.query('ROLLBACK').catch(() => {});
          throw lost ?? e;
        } finally {
          c.off('error', onError);
          c.release(lost ?? undefined);
        }
      },
      close: () => pool.end(),
      kyselyDialect: () => new PostgresDialect({ pool }),
    };
  }
  throw new Error('DATABASE_URL must start with pglite: or postgres://');
}

/**
 * Kysely's PostgreSQL dialect over PGlite (docs/adr/0016): the dialect only needs a pool whose
 * clients run a query and return rows. PGlite is one connection; Kysely's transactions run on it
 * one at a time. Written here instead of the unmaintained kysely-pglite package.
 */
function pgliteDialect(lite: PGlite): Dialect {
  const client = {
    query: async (text: string, params?: unknown[]) => {
      const r = await lite.query(text, params as never);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length, command: '' };
    },
    release: () => {},
  };
  return new PostgresDialect({
    pool: { connect: async () => client, end: async () => {} } as never,
  });
}
