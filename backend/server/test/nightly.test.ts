// The nightly backup (docs/adr/0074): due once a night, catching up; the bundled job runs on its own,
// away from the project; and a check needs no local database. Docker and launchctl are stood in for
// by small scripts that use the tests' own PostgreSQL. Needs pg_dump, as live.test.ts.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { direct } from '../scripts/live/backup';
import { lastNight } from '../scripts/live/nightly';
import { type TestDatabase, testDatabase } from './support/postgres';

const tool = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
const root = fileURLToPath(new URL('../../..', import.meta.url));
const box = mkdtempSync(join(tmpdir(), 'arena-nightly-'));
const [home, bin, dir] = ['home', 'bin', 'backups'].map((x) => join(box, x)) as [
  string,
  string,
  string,
];
const jobDir = join(home, 'Library', 'Application Support', 'AuctionArena');
const plistFile = join(home, 'Library', 'LaunchAgents', 'arena.nightly-backup.plist');
const calls = join(box, 'calls');
let live: TestDatabase;

const script = (name: string, body: string) => {
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
const sh = (file: string, args: string[], env: Record<string, string>, cwd = box) =>
  new Promise<{ code: number | null; out: string }>((ok) => {
    const p = spawn(file, args, { cwd, env });
    let out = '';
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        out += String(d);
      });
    p.on('close', (code) => ok({ code, out }));
  });
const path = () => `${bin}:${process.env.PATH}`;
const cli = (...args: string[]) =>
  sh(
    'npx',
    ['tsx', 'backend/server/scripts/live.ts', 'nightly', ...args],
    {
      ...(process.env as Record<string, string>),
      PATH: path(),
      ARENA_JOB_HOME: home,
      BACKUP_DIR: dir,
      LIVE_DATABASE_URL: live.url,
    },
    root,
  );
/** As launchd starts it: only a PATH, and not from the project. */
const job = () => sh(process.execPath, [join(jobDir, 'job.cjs')], { PATH: path(), HOME: home });
const dumps = () => readdirSync(dir).filter((f) => f.endsWith('.dump'));

beforeAll(async () => {
  live = await testDatabase();
  for (const d of [home, bin, dir]) mkdirSync(d);
  const server = new URL(live.url);
  // "Docker": the check's own server is a throwaway role here; a tool runs directly.
  script(
    'docker',
    `echo "docker $1" >> ${calls}
case "$1" in
  info) [ ! -e ${box}/off ] ;;
  run) if [ "$2" = "-d" ]; then
      psql '${live.url}' -qc "CREATE ROLE $POSTGRES_USER LOGIN SUPERUSER PASSWORD '$POSTGRES_PASSWORD'" >/dev/null && echo box1
    else
      while [ "$1" != "sh" ]; do shift; done
      PG_ADDRESS=$(echo "$PG_ADDRESS" | sed 's/host.docker.internal/127.0.0.1/') exec "$@"
    fi ;;
  port) echo "127.0.0.1:${server.port || 5432}" ;;
  rm) psql '${live.url}' -qc "DROP ROLE arena_check" ;;
esac`,
  );
  script('launchctl', `echo "launchctl $1" >> ${calls}`);
}, 60_000);
afterAll(async () => {
  await live?.drop();
});

describe('when a backup is due', () => {
  it('counts nights from 3 in the morning', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h);
    expect(lastNight(at(26, 21))).toEqual(at(26, 3));
    expect(lastNight(at(26, 2))).toEqual(at(25, 3));
    expect(lastNight(at(26, 3))).toEqual(at(26, 3));
  });
  it('uses the direct address of a pooled Neon one, and leaves others alone', () => {
    expect(direct('postgres://a:b@ep-x-1-pooler.c-5.ap.aws.neon.tech/db?sslmode=require')).toBe(
      'postgres://a:b@ep-x-1.c-5.ap.aws.neon.tech/db?sslmode=require',
    );
    expect(direct('postgres://a:b@my-pooler.example.test/db')).toContain('my-pooler.');
  });
});

describe.skipIf(tool.status !== 0)('the nightly job', () => {
  it('turned on, it backs up once a night by itself, and catches up after Docker was off', async () => {
    const on = await cli('on');
    expect(on.out).toContain('Nightly backups are on');
    expect(readFileSync(calls, 'utf8')).toContain('launchctl bootstrap');
    expect(readFileSync(plistFile, 'utf8')).toContain('<integer>3600</integer>');
    expect(readFileSync(plistFile, 'utf8')).not.toContain('postgres');
    expect(statSync(join(jobDir, 'job.env')).mode & 0o077).toBe(0); // it holds the address

    writeFileSync(join(box, 'off'), '');
    const off = await job();
    expect([off.code, off.out.includes('Docker is not running')]).toEqual([1, true]);
    expect(off.out).not.toMatch(/postgres(ql)?:\/\//);
    expect(dumps()).toHaveLength(0);

    spawnSync('rm', [join(box, 'off')]);
    const first = await job();
    expect(first.out).toContain('restore correctly');
    expect(first.code).toBe(0);
    expect(dumps()).toHaveLength(1);
    expect(readFileSync(calls, 'utf8')).toContain('docker rm'); // the check's server is gone
    const again = await job(); // an hour later: nothing to do, nothing said
    expect([again.code, again.out]).toEqual([0, '']);
    expect(dumps()).toHaveLength(1);

    // A backup that never passed its check is not a good one, and is replaced.
    const facts = join(dir, `${dumps()[0]}.json`);
    writeFileSync(
      facts,
      JSON.stringify({ ...JSON.parse(readFileSync(facts, 'utf8')), proved: false }),
    );
    expect((await cli('status')).out).toContain('No good backup yet');
    await new Promise((r) => setTimeout(r, 1100)); // file names are to the second
    expect((await job()).out).toContain('restore correctly');
    expect(dumps()).toHaveLength(1);
    expect((await cli('status')).out).toMatch(/are on\.\nLast good backup: /);
  }, 120_000);

  it('turned off, the job and the address are gone; the backups stay', async () => {
    expect((await cli('off')).out).toContain('are off');
    expect([existsSync(jobDir), existsSync(plistFile), dumps().length]).toEqual([false, false, 1]);
    expect((await cli('sometimes')).out).toContain('on | off | status');
  }, 60_000);
});
