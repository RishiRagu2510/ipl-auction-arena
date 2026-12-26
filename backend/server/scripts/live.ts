// The live database from the owner's Mac (docs/adr/0073):
//   pnpm live:backup            saves everything to one file, then proves the file restores
//   pnpm live:check [file]      proves a saved file (the newest by default) restores
//   pnpm live:migrate           backs up, then applies database changes to the live database
//   pnpm live:restore <file>    puts a saved file into a new, EMPTY database
// LIVE_DATABASE_URL (in .env, never committed) is the live database's external address;
// RESTORE_DATABASE_URL the empty one to fill. Neither is ever printed. The PostgreSQL programs run in
// Docker (postgres:18, as `pnpm dev` uses), or from this computer with LIVE_PG=local.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';
import { loadDotEnv } from '../src/config/env';
import { openDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';

loadDotEnv();
/** Outside the project, so a backup can never be committed: it holds people's email addresses. */
const DIR = resolve(process.env.BACKUP_DIR || join(homedir(), 'ArenaBackups'));
const KEEP = 30;
const FILE = /^arena-\d{4}-\d{2}-\d{2}-\d{6}\.dump$/;

interface Facts {
  takenAt: string;
  sha256: string;
  /** Rows in every table when the backup was taken. */
  rows: Record<string, number>;
}

class Stop extends Error {}

function address(name: 'LIVE_DATABASE_URL' | 'RESTORE_DATABASE_URL'): string {
  const url = process.env[name]?.trim();
  if (!url)
    throw new Stop(
      `Add ${name} to the .env file first: the database's External Database URL, from its page in Render.`,
    );
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Stop(`${name} must start with postgres://`);
  return url;
}
const isLocal = (url: string) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/**
 * Encrypted to any other computer, like pg_dump with sslmode=require. node-postgres would also check
 * the certificate's issuer for that word, so it is told no-verify.
 */
function withSsl(url: string, mode: 'require' | 'no-verify'): string {
  if (isLocal(url)) return url;
  const u = new URL(url);
  u.searchParams.set('sslmode', mode);
  return u.toString();
}

/** Runs pg_dump, pg_restore or psql with the address in its environment, not on its command line. */
function pgTool(script: string, url: string, input?: string) {
  const local = process.env.LIVE_PG === 'local';
  // Inside Docker, this computer is host.docker.internal.
  const u = new URL(withSsl(url, 'require'));
  if (!local && isLocal(url)) u.hostname = 'host.docker.internal';
  const [cmd, args] = local
    ? ['sh', ['-c', script]]
    : [
        'docker',
        [
          'run',
          '--rm',
          '-i',
          '--add-host=host.docker.internal:host-gateway',
          '-e',
          'PG_ADDRESS',
          'postgres:18',
          'sh',
          '-c',
          script,
        ],
      ];
  const child = spawn(cmd as string, args as string[], {
    env: { ...process.env, PG_ADDRESS: u.toString() },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (d) => {
    errors += String(d);
  });
  child.stdin.on('error', () => {}); // the program ended early: its exit code says why
  if (input) createReadStream(input).pipe(child.stdin);
  else child.stdin.end();
  const done = new Promise<void>((ok, fail) => {
    child.on('error', () =>
      fail(
        new Stop(
          'Docker is not running. Open Docker Desktop, wait until it is ready, then try again.',
        ),
      ),
    );
    child.on('close', (code) => {
      if (code === 0) return ok();
      // Never show the address, should a message hold it.
      const said = errors.replace(/postgres(ql)?:\/\/\S+/g, '[address]').trim();
      fail(new Stop(`${script.split(' ')[0]} failed: ${said.split('\n').slice(-4).join('\n')}`));
    });
  });
  return { child, done };
}

async function rowCounts(c: pg.Client): Promise<Record<string, number>> {
  const { rows } = await c.query<{ name: string }>(
    `SELECT format('%I.%I', n.nspname, c.relname) AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg\\_%' ORDER BY 1`,
  );
  const out: Record<string, number> = {};
  for (const { name } of rows)
    out[name] = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${name}`)).rows[0]
      ?.n as number;
  return out;
}

async function connect(url: string): Promise<pg.Client> {
  const c = new pg.Client({
    connectionString: withSsl(url, 'no-verify'),
    connectionTimeoutMillis: 60_000,
  });
  c.on('error', () => {}); // reported by the query that needed it
  await c.connect();
  return c;
}

const shaOf = async (file: string) => {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
};
const factsOf = (file: string) => `${file}.json`;

async function backup(): Promise<string> {
  const url = address('LIVE_DATABASE_URL');
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  const now = new Date();
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, '').replace('T', '-');
  const file = join(DIR, `arena-${stamp}.dump`);
  console.log('Saving the live database…');
  // The rows are counted in the very moment the backup is taken from, though people may be playing.
  const c = await connect(url);
  let rows: Record<string, number>;
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (await c.query<{ s: string }>('SELECT pg_export_snapshot() AS s')).rows[0]
      ?.s as string;
    const { child, done } = pgTool(
      `pg_dump --format=custom --no-owner --no-privileges --snapshot='${snapshot}' --dbname="$PG_ADDRESS"`,
      url,
    );
    await Promise.all([
      pipeline(child.stdout, createWriteStream(`${file}.part`, { mode: 0o600 })),
      done,
    ]);
    rows = await rowCounts(c);
  } catch (e) {
    await rm(`${file}.part`, { force: true });
    throw e;
  } finally {
    await c.end().catch(() => {});
  }
  const facts: Facts = { takenAt: now.toISOString(), sha256: await shaOf(`${file}.part`), rows };
  await writeFile(factsOf(file), JSON.stringify(facts, null, 2), { mode: 0o600 });
  await rename(`${file}.part`, file);
  await chmod(file, 0o600);
  await check(file);
  const old = (await readdir(DIR))
    .filter((f) => FILE.test(f))
    .sort()
    .slice(0, -KEEP);
  for (const f of old) {
    await rm(join(DIR, f));
    await rm(factsOf(join(DIR, f)), { force: true });
  }
  return file;
}

/** Fills an empty database from a file, all or nothing. */
async function fill(file: string, url: string) {
  const { child, done } = pgTool(
    'pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$PG_ADDRESS"',
    url,
    file,
  );
  child.stdout.resume();
  await done;
}

function compare(want: Record<string, number>, got: Record<string, number>) {
  const wrong = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter(
    (t) => want[t] !== got[t],
  );
  if (wrong.length)
    throw new Stop(
      `The restored copy is different: ${wrong.map((t) => `${t} ${got[t] ?? 'missing'} of ${want[t] ?? 0}`).join(', ')}`,
    );
}

/** Restores a file into a throwaway database on this computer and compares every table. */
async function check(file: string): Promise<void> {
  const facts = JSON.parse(await readFile(factsOf(file), 'utf8')) as Facts;
  if ((await shaOf(file)) !== facts.sha256)
    throw new Stop(`${basename(file)} is damaged: it is not the file that was saved.`);
  const home = process.env.DATABASE_URL ?? '';
  if (!/^postgres/.test(home) || !isLocal(home))
    throw new Stop('DATABASE_URL in .env must be the local database: the check runs there.');
  console.log('Checking it: restoring into a throwaway database on this computer…');
  const name = `arena_check_${process.pid}`;
  const admin = await connect(home).catch(() => {
    throw new Stop(
      'The local database is not running. Start it (docker compose -f infra/compose/dev.yml --env-file .env up -d), then run: pnpm live:check',
    );
  });
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    const there = new URL(home);
    there.pathname = `/${name}`;
    await fill(file, there.toString());
    const c = await connect(there.toString());
    try {
      compare(facts.rows, await rowCounts(c));
    } finally {
      await c.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }
  const n = (t: string) => facts.rows[t] ?? 0;
  const mb = ((await stat(file)).size / 1e6).toFixed(1);
  console.log(
    `OK: ${n('identity.users')} accounts, ${n('league.leagues')} leagues, ${n('league.seasons')} seasons and ${n('tournament.results')} match results are safe, and restore correctly.`,
  );
  console.log(`${file} (${mb} MB, taken ${facts.takenAt.slice(0, 16).replace('T', ' ')} UTC)`);
}

async function newest(): Promise<string> {
  const last = (await readdir(DIR).catch(() => []))
    .filter((f) => FILE.test(f))
    .sort()
    .at(-1);
  if (!last) throw new Stop('No backup yet. Run: pnpm live:backup');
  return join(DIR, last);
}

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
  if (what === 'backup') await backup();
  else if (what === 'check') await check(file ? resolve(file) : await newest());
  else if (what === 'migrate') await migrateLive();
  else if (what === 'restore') await restore(file);
  else
    throw new Stop(
      'Use: pnpm live:backup | live:check [file] | live:migrate | live:restore <file>',
    );
} catch (e) {
  // Messages only: a connection error's object holds the address, password included.
  const text = e instanceof Error ? e.message : String(e);
  console.error(`Stopped: ${text.replace(/postgres(ql)?:\/\/\S+/g, '[address]')}`);
  process.exitCode = 1;
}
