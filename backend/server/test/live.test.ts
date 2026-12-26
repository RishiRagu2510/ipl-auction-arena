// The live database's backups (docs/adr/0073): a backup proves itself by restoring; a damaged file
// is refused; a restore never touches a database that holds anything; database changes back up
// first; and no message shows an address. Needs pg_dump (at least the server's version) on this computer.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const tool = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
const root = fileURLToPath(new URL('../../..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'arena-backups-'));
let live: TestDatabase;
let empty: TestDatabase;

/** Runs a command as the owner would, without holding up this process. */
function run(what: string, args: string[] = [], env: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string }>((ok) => {
    const p = spawn('npx', ['tsx', 'backend/server/scripts/live.ts', what, ...args], {
      cwd: root,
      env: {
        ...process.env,
        LIVE_PG: 'local',
        BACKUP_DIR: dir,
        LIVE_DATABASE_URL: live.url,
        RESTORE_DATABASE_URL: empty.url,
        ...env,
      },
    });
    let out = '';
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        out += String(d);
      });
    p.on('close', (code) => ok({ code, out }));
  });
}
const files = () => readdirSync(dir).filter((f) => f.endsWith('.dump'));

beforeAll(async () => {
  live = await testDatabase();
  empty = await testDatabase();
  const db = await openDb(empty.url);
  const { rows } = await db.query<{ s: string }>(
    `SELECT nspname AS s FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('information_schema', 'public')`,
  );
  for (const { s } of rows) await db.exec(`DROP SCHEMA "${s}" CASCADE`);
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await db.close();
}, 60_000);
afterAll(async () => {
  await live?.drop();
  await empty?.drop();
});

describe.skipIf(tool.status !== 0)('live database backups', () => {
  it('backs up while people play, restores into an empty database, and never over another', async () => {
    const db = await openDb(live.url);
    let going = true;
    const playing = (async () => {
      for (let i = 0; going; i++)
        await db.query('INSERT INTO identity.users (email) VALUES ($1)', [`b${i}@example.test`]);
    })();
    const made = await run('backup');
    going = false;
    await playing;
    await db.close();
    expect(made.out).toContain('restore correctly');
    expect(made.code).toBe(0);
    const file = join(dir, files()[0] as string);
    expect(statSync(file).mode & 0o077).toBe(0); // only the owner can read it
    // Over a database that holds something: refused, before anything changes.
    const over = await run('restore', [file], { RESTORE_DATABASE_URL: live.url });
    expect([over.code, over.out.includes('is not empty')]).toEqual([1, true]);
    const back = await run('restore', [file]);
    expect(back.out).toContain('every table is complete');
    // Never an address or a password in what it says.
    for (const r of [made, over, back]) expect(r.out).not.toMatch(/postgres(ql)?:\/\//);
    // A damaged file is found.
    appendFileSync(file, 'x');
    const bad = await run('check');
    expect([bad.code, bad.out.includes('damaged')]).toEqual([1, true]);
  }, 120_000);

  it('a database change backs up first; without a backup it does not run', async () => {
    const db = await openDb(live.url);
    await db.exec('DROP TABLE identity.problem_reports');
    await db.query(`DELETE FROM public.schema_migrations WHERE id LIKE '%0006_problem_reports%'`);
    const has = async () =>
      (await db.query<{ t: string | null }>(`SELECT to_regclass('identity.problem_reports') AS t`))
        .rows[0]?.t !== null;
    const before = files().length;
    const stopped = await run('migrate', [], { DATABASE_URL: 'postgres://x:secret@127.0.0.1:1/x' });
    expect(stopped.code).toBe(1);
    expect(stopped.out).not.toContain('secret');
    expect(await has()).toBe(false);
    const done = await run('migrate');
    expect(done.out).toContain('0006_problem_reports');
    expect(await has()).toBe(true);
    expect(files().length).toBeGreaterThan(before);
    await db.close();
  }, 120_000);

  it('says what is missing', async () => {
    const r = await run('backup', [], { LIVE_DATABASE_URL: '' });
    expect([r.code, r.out.includes('Add LIVE_DATABASE_URL')]).toEqual([1, true]);
  });
});
