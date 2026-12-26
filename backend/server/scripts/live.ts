// The live database from the owner's Mac (docs/adr/0073, 0074):
//   pnpm live:backup                 saves everything to one file, then proves the file restores
//   pnpm live:nightly on|off|status  the same every night, without being asked (macOS)
//   pnpm live:check [file]           proves a saved file (the newest by default) restores
//   pnpm live:migrate                backs up, then applies database changes to the live database
//   pnpm live:restore <file>         puts a saved file into a new, EMPTY database
// LIVE_DATABASE_URL (in .env, never committed) is the live database's external address;
// RESTORE_DATABASE_URL the empty one to fill. Neither is ever printed. The PostgreSQL programs run in
// Docker (postgres:18, as `pnpm dev` uses), or from this computer with LIVE_PG=local.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadDotEnv } from '../src/config/env';
import { openDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';
import {
  address,
  backup,
  check,
  compare,
  connect,
  type Facts,
  factsOf,
  fill,
  newest,
  rowCounts,
  Stop,
  shaOf,
  told,
  withSsl,
} from './live/backup';
import { nightly, refreshJob } from './live/schedule';

loadDotEnv();

async function restore(file: string | undefined) {
  if (!file) throw new Stop('Say which file: pnpm live:restore <file>');
  const url = address('RESTORE_DATABASE_URL');
  const facts = JSON.parse(await readFile(factsOf(resolve(file)), 'utf8')) as Facts;
  if ((await shaOf(resolve(file))) !== facts.sha256) throw new Stop('That file is damaged.');
  const before = await connect(url);
  const there = Object.keys(await rowCounts(before));
  await before.end();
  // Never over anything: a wrong address must not cost a season.
  if (there.length)
    throw new Stop(
      `RESTORE_DATABASE_URL is not empty (${there.length} tables). Make a new database and use its address.`,
    );
  console.log('Restoring…');
  await fill(resolve(file), url);
  const c = await connect(url);
  try {
    compare(facts.rows, await rowCounts(c));
  } finally {
    await c.end();
  }
  console.log('Restored, and every table is complete. Now point the server at this database.');
}

async function migrateLive() {
  const url = address('LIVE_DATABASE_URL');
  await backup(); // a change that cannot be undone never runs without one
  const db = await openDb(withSsl(url, 'no-verify'));
  try {
    const ran = await migrate(db);
    console.log(
      ran.length
        ? `Live database updated: ${ran.join(', ')}`
        : 'The live database was up to date already.',
    );
  } finally {
    await db.close();
  }
}

const [what, file] = process.argv.slice(2);
try {
  await refreshJob(); // a changed address or program reaches the nightly job too
  if (what === 'backup') await backup();
  else if (what === 'nightly') await nightly(file);
  else if (what === 'check') await check(file ? resolve(file) : await newest());
  else if (what === 'migrate') await migrateLive();
  else if (what === 'restore') await restore(file);
  else
    throw new Stop(
      'Use: pnpm live:backup | live:check [file] | live:migrate | live:restore <file> | live:nightly on|off|status',
    );
} catch (e) {
  console.error(`Stopped: ${told(e)}`);
  process.exitCode = 1;
}
