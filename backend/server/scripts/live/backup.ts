// Saving the live database to one file and proving that it restores (docs/adr/0073). Used by
// `pnpm live:*` and by the nightly job (docs/adr/0074), which is bundled from here: so nothing in this
// file may need the rest of the project at run time, except pg.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';

/** Outside the project, so a backup can never be committed: it holds people's email addresses. */
export const DIR = resolve(process.env.BACKUP_DIR || join(homedir(), 'ArenaBackups'));
const KEEP = 30;
const FILE = /^arena-\d{4}-\d{2}-\d{2}-\d{6}\.dump$/;

export interface Facts {
  takenAt: string;
  sha256: string;
  /** Rows in every table when the backup was taken. */
  rows: Record<string, number>;
  /** False until a restore of it has been compared; files from before this was kept have none. */
  proved?: boolean;
}

export class Stop extends Error {}

export function address(name: 'LIVE_DATABASE_URL' | 'RESTORE_DATABASE_URL'): string {
  const url = process.env[name]?.trim();
  if (!url)
    throw new Stop(
      `Add ${name} to the .env file first: the database's external address, from its page in Neon or Render.`,
    );
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Stop(`${name} must start with postgres://`);
  return direct(url);
}
/** Neon's pooled address (-pooler) cannot be backed up from: the same database's direct one can. */
export function direct(url: string): string {
  const u = new URL(url);
  if (u.hostname.endsWith('.neon.tech')) u.hostname = u.hostname.replace('-pooler.', '.');
  return u.toString();
}
const isLocal = (url: string) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/**
 * Encrypted to any other computer, like pg_dump with sslmode=require. node-postgres would also check
 * the certificate's issuer for that word, so it is told no-verify.
 */
export function withSsl(url: string, mode: 'require' | 'no-verify'): string {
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
    child.on('error', () => fail(new Stop(DOCKER_OFF)));
    child.on('close', (code) => {
      if (code === 0) return ok();
      // Never show the address, should a message hold it.
      const said = errors.replace(/postgres(ql)?:\/\/\S+/g, '[address]').trim();
      fail(new Stop(`${script.split(' ')[0]} failed: ${said.split('\n').slice(-4).join('\n')}`));
    });
  });
  return { child, done };
}

export async function rowCounts(c: pg.Client): Promise<Record<string, number>> {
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

export async function connect(url: string): Promise<pg.Client> {
  const c = new pg.Client({
    connectionString: withSsl(url, 'no-verify'),
    connectionTimeoutMillis: 60_000,
  });
  c.on('error', () => {}); // reported by the query that needed it
  await c.connect();
  return c;
}

export const shaOf = async (file: string) => {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
};
export const factsOf = (file: string) => `${file}.json`;

export async function backup(): Promise<string> {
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
  const facts: Facts = {
    takenAt: now.toISOString(),
    sha256: await shaOf(`${file}.part`),
    rows,
    proved: false,
  };
  await writeFile(factsOf(file), JSON.stringify(facts, null, 2), { mode: 0o600 });
  await rename(`${file}.part`, file);
  await chmod(file, 0o600);
  await removeUnproved(file); // from earlier tries: this one is newer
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

/** Backups whose check never passed, except this one. */
async function removeUnproved(except: string) {
  for (const f of await backups())
    if (f.file !== except && f.facts?.proved === false) {
      await rm(f.file);
      await rm(factsOf(f.file), { force: true });
    }
}

/** Every backup in the folder, oldest first. */
export async function backups(): Promise<{ file: string; facts: Facts | null }[]> {
  const names = (await readdir(DIR).catch(() => [])).filter((f) => FILE.test(f)).sort();
  return Promise.all(
    names.map(async (n) => {
      const file = join(DIR, n);
      const text = await readFile(factsOf(file), 'utf8').catch(() => null);
      return { file, facts: text ? (JSON.parse(text) as Facts) : null };
    }),
  );
}

/**
 * Where a backup is tried out: the project's local database when it is running, else a PostgreSQL
 * in Docker that lives for this check only (always for the nightly job, which has no DATABASE_URL).
 */
async function testServer(): Promise<{ url: string; stop: () => void }> {
  const home = process.env.DATABASE_URL ?? '';
  if (/^postgres/.test(home)) {
    if (!isLocal(home))
      throw new Stop('DATABASE_URL in .env must be the local database: the check runs there.');
    const c = await connect(home).catch(() => null);
    if (c) {
      await c.end();
      return { url: home, stop: () => {} };
    }
  }
  if (process.env.LIVE_PG === 'local') throw new Stop('The local database is not running.');
  const password = randomBytes(16).toString('hex');
  const docker = (args: string[], env = {}) =>
    spawnSync('docker', args, { encoding: 'utf8', env: { ...process.env, ...env } });
  const run = docker(
    [
      ...['run', '-d', '--rm', '-e', 'POSTGRES_USER', '-e', 'POSTGRES_PASSWORD'],
      ...['-p', '127.0.0.1::5432', 'postgres:18'],
    ],
    { POSTGRES_USER: 'arena_check', POSTGRES_PASSWORD: password },
  );
  const id = run.stdout?.trim();
  if (run.status !== 0 || !id) throw new Stop(DOCKER_OFF);
  const stop = () => void docker(['rm', '-f', id]);
  try {
    const port = docker(['port', id, '5432']).stdout.match(/:(\d+)\s*$/m)?.[1];
    if (!port) throw new Stop('Docker gave the check no port.');
    const url = `postgres://arena_check:${password}@127.0.0.1:${port}/postgres`;
    for (let i = 0; ; i++) {
      const c = await connect(url).catch(() => null);
      if (c) {
        await c.end();
        return { url, stop };
      }
      if (i >= 60) throw new Stop('The check’s own database did not start.');
      await new Promise((r) => setTimeout(r, 1000));
    }
  } catch (e) {
    stop();
    throw e;
  }
}
export const DOCKER_OFF =
  'Docker is not running. Open Docker Desktop, wait until it is ready, then try again.';

/** Fills an empty database from a file, all or nothing. */
export async function fill(file: string, url: string) {
  const { child, done } = pgTool(
    'pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$PG_ADDRESS"',
    url,
    file,
  );
  child.stdout.resume();
  await done;
}

export function compare(want: Record<string, number>, got: Record<string, number>) {
  const wrong = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter(
    (t) => want[t] !== got[t],
  );
  if (wrong.length)
    throw new Stop(
      `The restored copy is different: ${wrong.map((t) => `${t} ${got[t] ?? 'missing'} of ${want[t] ?? 0}`).join(', ')}`,
    );
}

/** Restores a file into a throwaway database on this computer and compares every table. */
export async function check(file: string): Promise<void> {
  const facts = JSON.parse(await readFile(factsOf(file), 'utf8')) as Facts;
  if ((await shaOf(file)) !== facts.sha256)
    throw new Stop(`${basename(file)} is damaged: it is not the file that was saved.`);
  console.log('Checking it: restoring into a throwaway database on this computer…');
  const name = `arena_check_${process.pid}`;
  const server = await testServer();
  const home = server.url;
  const admin = await connect(home);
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
    server.stop();
  }
  await writeFile(factsOf(file), JSON.stringify({ ...facts, proved: true }, null, 2), {
    mode: 0o600,
  });
  const n = (t: string) => facts.rows[t] ?? 0;
  const mb = ((await stat(file)).size / 1e6).toFixed(1);
  console.log(
    `OK: ${n('identity.users')} accounts, ${n('league.leagues')} leagues, ${n('league.seasons')} seasons and ${n('tournament.results')} match results are safe, and restore correctly.`,
  );
  console.log(`${file} (${mb} MB, taken ${facts.takenAt.slice(0, 16).replace('T', ' ')} UTC)`);
}

export async function newest(): Promise<string> {
  const last = (await readdir(DIR).catch(() => []))
    .filter((f) => FILE.test(f))
    .sort()
    .at(-1);
  if (!last) throw new Stop('No backup yet. Run: pnpm live:backup');
  return join(DIR, last);
}

/** What went wrong, in words only: a connection error's object holds the address, password included. */
export function told(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return text.replace(/postgres(ql)?:\/\/\S+/g, '[address]');
}
