// Applies each module's SQL migrations in a fixed order (docs/adr/0015). Each file runs once, in
// its own transaction, and is recorded with a checksum; a file that changed after it was applied is
// refused, so history can never silently differ between databases.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { MIGRATIONS as auction } from '@arena/auction';
import { MIGRATIONS as catalog } from '@arena/catalog';
import { MIGRATIONS as identity } from '@arena/identity';
import { MIGRATIONS as league } from '@arena/league';
import { MIGRATIONS as tournament } from '@arena/tournament';
import type { Db } from './client';

/** Module order: later modules reference tables of earlier ones. */
export const MODULE_ORDER = [identity, catalog, league, auction, tournament] as const;

export interface Migration {
  id: string;
  sql: string;
  checksum: string;
}

export function listMigrations(
  modules: ReadonlyArray<{ module: string; dir: URL }> = MODULE_ORDER,
): Migration[] {
  return modules.flatMap(({ module, dir }) =>
    readdirSync(dir)
      .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
      .sort()
      .map((file) => {
        const sql = readFileSync(new URL(file, dir), 'utf8');
        return {
          id: `${module}/${file}`,
          sql,
          checksum: createHash('sha256').update(sql).digest('hex'),
        };
      }),
  );
}

export async function migrate(
  db: Db,
  migrations: Migration[] = listMigrations(),
): Promise<string[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
    id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied = new Map(
    (
      await db.query<{ id: string; checksum: string }>(
        'SELECT id, checksum FROM public.schema_migrations',
      )
    ).rows.map((r) => [r.id, r.checksum]),
  );
  const ran: string[] = [];
  for (const m of migrations) {
    const done = applied.get(m.id);
    if (done !== undefined) {
      if (done !== m.checksum)
        throw new Error(
          `migration ${m.id} changed after it was applied; add a new migration instead`,
        );
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query('INSERT INTO public.schema_migrations (id, checksum) VALUES ($1, $2)', [
        m.id,
        m.checksum,
      ]);
    });
    ran.push(m.id);
  }
  return ran;
}
