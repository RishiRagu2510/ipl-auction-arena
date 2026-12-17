// pnpm db:migrate | pnpm db:seed. DATABASE_URL comes from the environment or the repo-root .env;
// without it, pglite:.data/pg (git-ignored).
import { seedCatalog } from '@arena/catalog';
import { loadDotEnv } from '../config/env';
import { openDb } from './client';
import { migrate } from './migrate';

loadDotEnv();
const url = process.env.DATABASE_URL ?? 'pglite:.data/pg';
const db = await openDb(url);
try {
  if (process.argv[2] === 'migrate') {
    const ran = await migrate(db);
    console.log(
      ran.length
        ? `applied ${ran.length} migration(s): ${ran.join(', ')}`
        : 'database is up to date',
    );
  } else if (process.argv[2] === 'seed') {
    const s = await seedCatalog(db);
    console.log(
      `seeded ${s.franchises} franchises, ${s.players} players, role ratings ${s.roleRatingsVersion}, base rates ${s.baseRatesVersion.slice(0, 12)}`,
    );
  } else {
    console.error('usage: db.ts migrate|seed');
    process.exitCode = 2;
  }
} finally {
  await db.close();
}
