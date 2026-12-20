// The server keeps running through a PostgreSQL restart (ROADMAP P7-01 failover drills; docs/adr/
// 0055). The drill found every process exiting: PostgreSQL ends idle pooled connections, the pool
// reports it as an 'error' event, and with no listener Node stops. Here the connections are ended
// the same way (pg_terminate_backend, what a restart does to them), idle and inside a transaction.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let db: Db;
let admin: pg.Client;

/** Ends every connection to the test database but the admin's own. */
const terminateAll = () =>
  admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = current_database() AND pid <> pg_backend_pid()`,
  );

beforeAll(async () => {
  tdb = await testDatabase();
  db = await openDb(tdb.url);
  admin = new pg.Client({ connectionString: tdb.url });
  await admin.connect();
}, 60_000);
afterAll(async () => {
  await admin?.end();
  await db?.close();
  await tdb?.drop();
});

describe('a PostgreSQL restart', () => {
  it('idle pooled connections ended: the process lives and the next query works', async () => {
    await Promise.all([1, 2, 3].map(() => db.query('SELECT 1')));
    await terminateAll();
    await new Promise((r) => setTimeout(r, 200));
    const { rows } = await db.query<{ n: number }>('SELECT 2 AS n');
    expect(rows[0]?.n).toBe(2);
  });

  it('a transaction whose connection ends fails with that error, and the next one works', async () => {
    const failed = db.transaction(async (tx) => {
      await tx.query('SELECT 1');
      await terminateAll();
      await new Promise((r) => setTimeout(r, 100));
      await tx.query('SELECT 1');
    });
    // The connection's own error, not a later one from the rollback on a dead connection.
    await expect(failed).rejects.toThrow(/terminat|Connection terminated/i);
    const out = await db.transaction(
      async (tx) => (await tx.query<{ n: number }>('SELECT 3 AS n')).rows[0]?.n,
    );
    expect(out).toBe(3);
  });
});
