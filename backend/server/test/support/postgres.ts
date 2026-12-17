// A fresh, empty PostgreSQL database per test file on the server in DATABASE_URL (Docker Compose
// locally, a service in CI). Dropped at the end. PGlite cannot serve several processes, so the
// server's tests need the real thing (docs/adr/0018).
import { randomUUID } from 'node:crypto';
import { seedCatalog } from '@arena/catalog';
import pg from 'pg';
import { loadDotEnv } from '../../src/config/env';
import { openDb } from '../../src/db/client';
import { migrate } from '../../src/db/migrate';

export function serverUrl(): string {
  loadDotEnv(); // the owner's .env points at Docker Compose; CI sets DATABASE_URL itself
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('postgres'))
    throw new Error(
      'These tests need PostgreSQL in DATABASE_URL (docker compose -f infra/compose/dev.yml up -d)',
    );
  return url;
}

export interface TestDatabase {
  url: string;
  drop(): Promise<void>;
}

/** Creates, migrates and seeds (real teams.csv and players.csv) a throwaway database. */
export async function testDatabase(): Promise<TestDatabase> {
  const base = new URL(serverUrl());
  const name = `arena_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const admin = new pg.Client({ connectionString: base.toString() });
  try {
    await admin.connect();
  } catch (e) {
    throw new Error(
      `PostgreSQL is not reachable at ${base.host}. Start it with: docker compose -f infra/compose/dev.yml up -d (${(e as Error).message})`,
    );
  }
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(base);
  url.pathname = `/${name}`;
  const db = await openDb(url.toString());
  await migrate(db);
  await seedCatalog(db);
  await db.close();
  return {
    url: url.toString(),
    async drop() {
      const c = new pg.Client({ connectionString: base.toString() });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}
