// Server roles and jobs (ROADMAP P1-05 "done when": each role starts alone and together, and a
// killed worker's job is picked up by another). Separate processes on a real PostgreSQL.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { openDb } from '../src/db/client';
import { createQueues, enqueue, openBoss } from '../src/jobs/queues';
import { type TestDatabase, testDatabase } from './support/postgres';
import { type Proc, start } from './support/process';

let tdb: TestDatabase;
const procs: Proc[] = [];
const env = () => ({
  DATABASE_URL: tdb.url,
  AUTH_URL: 'http://localhost:3000',
  AUTH_SECRET: randomBytes(32).toString('hex'), // a fresh secret per run
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
});

beforeAll(async () => {
  tdb = await testDatabase();
}, 60_000);
afterAll(async () => {
  for (const p of procs) if (p.child.exitCode === null) p.child.kill('SIGKILL');
  await tdb.drop();
});

const run = (file: string, args: string[], extra: Record<string, string>) => {
  const p = start(file, args, { ...env(), ...extra });
  procs.push(p);
  return p;
};
const status = (url: string) => fetch(url).then((r) => r.status);
const wsClose = (url: string) =>
  new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.on('close', (code) => resolve(code));
    ws.on('error', reject);
  });

describe('roles', () => {
  it('each role starts alone, serves only its part, and stops gracefully', async () => {
    const http = run('../../src/main.ts', ['--role=http'], { PORT: '3110' });
    const ws = run('../../src/main.ts', ['--role=ws'], { WS_PORT: '3111' });
    const worker = run('../../src/main.ts', ['--role=worker'], { WORKER_PORT: '3112' });
    await Promise.all([http, ws, worker].map((p) => p.waitFor(/listening on/)));

    expect(await fetch('http://127.0.0.1:3110/healthz').then((r) => r.json())).toEqual({
      status: 'ok',
      roles: ['http'],
    });
    expect(await fetch('http://127.0.0.1:3111/healthz').then((r) => r.json())).toEqual({
      status: 'ok',
      roles: ['ws'],
    });
    expect(await fetch('http://127.0.0.1:3112/healthz').then((r) => r.json())).toEqual({
      status: 'ok',
      roles: ['worker'],
    });
    for (const port of [3110, 3111, 3112])
      expect(await status(`http://127.0.0.1:${port}/readyz`)).toBe(200);

    expect(await status('http://127.0.0.1:3110/api/me')).toBe(401); // http has the API
    expect(await status('http://127.0.0.1:3111/api/me')).toBe(404); // ws does not
    expect(await status('http://127.0.0.1:3112/api/me')).toBe(404); // nor the worker
    expect(await wsClose('ws://127.0.0.1:3111/ws')).toBe(4401); // ws has the gateway (not signed in)
    expect(await status('http://127.0.0.1:3110/ws')).toBe(404);

    for (const p of [http, ws, worker]) p.child.kill('SIGTERM');
    expect(await Promise.all([http, ws, worker].map((p) => p.exit()))).toEqual([0, 0, 0]);
  }, 90_000);

  it('all roles start together in one process', async () => {
    const all = run('../../src/main.ts', ['--role=all'], { PORT: '3113' });
    await all.waitFor(/http, ws, worker listening on/);
    expect(await fetch('http://127.0.0.1:3113/healthz').then((r) => r.json())).toEqual({
      status: 'ok',
      roles: ['http', 'ws', 'worker'],
    });
    expect(await status('http://127.0.0.1:3113/api/me')).toBe(401);
    expect(await wsClose('ws://127.0.0.1:3113/ws')).toBe(4401);
    expect(await status('http://127.0.0.1:3113/docs/')).toBe(200);
    all.child.kill('SIGTERM');
    expect(await all.exit()).toBe(0);
  }, 60_000);

  it('refuses an unknown role and a PGlite database', async () => {
    const bad = run('../../src/main.ts', ['--role=bidder'], { PORT: '3114' });
    expect(await bad.exit()).not.toBe(0);
    expect(bad.output()).toMatch(/unknown role "bidder"/);
    const lite = run('../../src/main.ts', ['--role=http'], {
      PORT: '3115',
      DATABASE_URL: 'pglite:memory',
    });
    expect(await lite.exit()).not.toBe(0);
    expect(lite.output()).toMatch(/needs PostgreSQL/);
  }, 60_000);
});

describe('jobs', () => {
  it("a killed worker's job is picked up by another worker", async () => {
    const queue = 'test.killed-worker';
    const first = run('../fixtures/worker.ts', [], { QUEUE: queue, MODE: 'stall' });
    await first.waitFor(/READY/);
    const boss = await openBoss({ connectionString: tdb.url });
    const jobId = (await boss.send(queue, { note: 'survives a crash' })) as string;
    await first.waitFor(new RegExp(`STARTED ${jobId}`));
    first.child.kill('SIGKILL'); // no chance to clean up
    await first.exit();

    const second = run('../fixtures/worker.ts', [], { QUEUE: queue, MODE: 'finish' });
    await second.waitFor(new RegExp(`DONE ${jobId}`), 60_000);
    for (let i = 0; i < 50 && (await boss.getJobById(queue, jobId))?.state !== 'completed'; i++)
      await new Promise((r) => setTimeout(r, 100));
    const job = await boss.getJobById(queue, jobId);
    expect(job?.state).toBe('completed');
    expect(job?.retryCount).toBe(1); // the first attempt died with its worker
    second.child.kill('SIGTERM');
    await second.exit();
    await boss.stop({ graceful: false });
  }, 90_000);

  it('a graceful stop lets a running job finish', async () => {
    const queue = 'test.graceful';
    const worker = run('../fixtures/worker.ts', [], { QUEUE: queue, MODE: 'slow' });
    await worker.waitFor(/READY/);
    const boss = await openBoss({ connectionString: tdb.url });
    const jobId = (await boss.send(queue, {})) as string;
    await worker.waitFor(new RegExp(`STARTED ${jobId}`));
    worker.child.kill('SIGTERM');
    expect(await worker.exit()).toBe(0);
    expect(worker.output()).toMatch(new RegExp(`DONE ${jobId}[\\s\\S]*STOPPED`));
    expect((await boss.getJobById(queue, jobId))?.state).toBe('completed');
    await boss.stop({ graceful: false });
  }, 60_000);

  it('a job is written in the same transaction as the change: rolled back together, kept together', async () => {
    const queue = 'test.transactional';
    const db = await openDb(tdb.url);
    const boss = await openBoss({ connectionString: tdb.url });
    await createQueues(boss, { [queue]: {} });
    const count = async () =>
      (
        await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jobs.job WHERE name = $1`, [
          queue,
        ])
      ).rows[0]?.n;

    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO identity.users (email) VALUES ('rolled.back@example.test')");
        await enqueue(boss, tx, queue, { user: 'rolled back' });
        throw new Error('the change fails after the job was written');
      }),
    ).rejects.toThrow(/change fails/);
    expect(await count()).toBe(0);
    expect(
      (await db.query("SELECT 1 FROM identity.users WHERE email = 'rolled.back@example.test'"))
        .rows,
    ).toEqual([]);

    await db.transaction(async (tx) => {
      await tx.query("INSERT INTO identity.users (email) VALUES ('kept@example.test')");
      await enqueue(boss, tx, queue, { user: 'kept' });
    });
    expect(await count()).toBe(1);
    await boss.stop({ graceful: false });
    await db.close();
  }, 60_000);
});
