// One database client for PGlite (in-process PostgreSQL, for development and tests) and real
// PostgreSQL (docs/adr/0015). DATABASE_URL picks one:
//   pglite:memory         a fresh database in memory (tests)
//   pglite:<folder>       PGlite keeping its files in that folder (local development)
//   postgres://...        a PostgreSQL server (Docker Compose, staging, production)
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Runs SQL that may hold several statements (migrations). */
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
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
    ): Omit<Db, 'transaction' | 'close'> => ({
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
          }),
        ),
      close: () => lite.close(),
    };
  }
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new pg.Pool({ connectionString: url });
    const fromClient = (c: pg.PoolClient | pg.Pool): Omit<Db, 'transaction' | 'close'> => ({
      query: (t, p) => c.query(t, p) as never,
      exec: async (t) => {
        await c.query(t);
      },
    });
    return {
      ...fromClient(pool),
      transaction: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const out = await fn({
            ...fromClient(c),
            transaction: () => Promise.reject(new Error('nested transactions are not supported')),
            close: () => Promise.resolve(),
          });
          await c.query('COMMIT');
          return out;
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        } finally {
          c.release();
        }
      },
      close: () => pool.end(),
    };
  }
  throw new Error('DATABASE_URL must start with pglite: or postgres://');
}
