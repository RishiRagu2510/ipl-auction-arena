// Metrics (ROADMAP P7-04; docs/adr/0058): what the server reports, that the alert rules and the
// dashboard only use names it really produces, and that no label carries an id or an address.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { jobsProbe, ledgerProbe } from '../src/observability/probes';
import { type TestDatabase, testDatabase } from './support/postgres';

const repo = (p: string) => new URL(`../../../${p}`, import.meta.url);
let tdb: TestDatabase;
let app: Running;
let env: Record<string, string>;
const port = 19_000 + Math.floor(Math.random() * 1000);

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    METRICS_PORT: String(port),
  };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    { env, logger: false, email: { sendSignInCode: async () => {} } },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

const scrape = async () => (await (await fetch(app.metrics.scrapeUrl as string)).text()) as string;
const value = (text: string, series: RegExp) =>
  Number(
    text
      .split('\n')
      .find((l) => series.test(l))
      ?.split(' ')
      .at(-1) ?? Number.NaN,
  );

describe('the server reports', () => {
  it('requests by route pattern and status class, not the health checks', async () => {
    await fetch(`${app.url}/healthz`);
    await fetch(`${app.url}/api/me`); // 401: not signed in
    await fetch(`${app.url}/api/seasons/${crypto.randomUUID()}/table`); // a pattern with an id
    await fetch(`${app.url}/no-such-page`);
    const text = await scrape();
    expect(text).toMatch(
      /arena_http_request_duration_seconds_count\{http_route="\/api\/me",http_request_method="GET",http_status_class="4xx"/,
    );
    expect(text).toContain('http_route="/api/seasons/:id/table"');
    expect(text).toContain('http_route="unmatched"');
    expect(text).not.toContain('healthz');
    expect(text).toMatch(/arena_http_request_duration_seconds_bucket\{.*le="0.3"/);
    expect(text).toMatch(/arena_http_request_duration_seconds_bucket\{.*le="0.5"/);
  });

  it('each role as up, and ready', async () => {
    const text = await scrape();
    for (const role of ['http', 'ws', 'worker'])
      expect(value(text, new RegExp(`^arena_up\\{role="${role}"`))).toBe(1);
    expect(value(text, /^arena_ready\{/)).toBe(1);
    expect(value(text, /^arena_ws_connections\{/)).toBe(0);
  });

  it('the bid ledger, job queues and WAL archiving (worker role)', async () => {
    const text = await scrape();
    expect(value(text, /^arena_ledger_oldest_pending_seconds\{/)).toBe(0);
    expect(
      value(text, /^arena_jobs_oldest_due_seconds\{queue="matches.sweep"/),
    ).toBeGreaterThanOrEqual(0);
    expect(value(text, /^arena_jobs_failed_recent\{queue="matches.sweep"/)).toBe(0);
    // The test database does not archive: reported as off, so the archive alerts stay quiet.
    expect(value(text, /^arena_postgres_archiving\{/)).toBe(0);
  });

  it('a bid waiting 90 s to be saved, and a job due 10 minutes ago', async () => {
    const key = `${env.VALKEY_PREFIX}:probe-ledger`;
    await app.valkey.xadd(key, `${Date.now() - 90_000}-0`, 'kind', 'bid');
    const [ledger] = await ledgerProbe(app.valkey, key).read();
    expect(ledger?.value).toBeGreaterThanOrEqual(89);
    expect(ledger?.value).toBeLessThan(120);

    await app.boss.createQueue('probe.test');
    const id = await app.boss.send('probe.test', {});
    await app.db.query(
      `UPDATE jobs.job SET start_after = now() - interval '10 minutes' WHERE id = $1`,
      [id],
    );
    const points = await jobsProbe(app.db, ['probe.test', 'quiet.queue']).read();
    const due = points.find(
      (p) => p.name === 'arena.jobs.oldest_due_seconds' && p.attributes?.queue === 'probe.test',
    );
    expect(due?.value).toBeGreaterThanOrEqual(599);
    // A queue with nothing waiting reads 0, not nothing.
    expect(
      points.find(
        (p) => p.name === 'arena.jobs.oldest_due_seconds' && p.attributes?.queue === 'quiet.queue',
      )?.value,
    ).toBe(0);
  });

  it('no label holds an id, an email or an address', async () => {
    const labels = [...(await scrape()).matchAll(/="([^"]*)"/g)].map((m) => m[1] as string);
    for (const v of labels) {
      expect(v).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
      expect(v).not.toMatch(/@/);
      expect(v).not.toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    }
  });
});

describe('the alert rules and the dashboard', () => {
  it('use only metric names and labels the server produces', async () => {
    app.metrics.bid('accepted', 0.01); // the bid histogram appears with the first bid
    const text = await scrape();
    const produced = new Set(
      [...text.matchAll(/^([a-z_]+?)(?:_bucket|_count|_sum)?\{/gm)].map((m) => m[1] as string),
    );
    const used = [
      readFileSync(repo('infra/monitoring/alerts/arena.rules.yml'), 'utf8'),
      readFileSync(repo('infra/monitoring/dashboards/arena-overview.json'), 'utf8'),
    ].join('\n');
    const names = new Set(
      [...used.matchAll(/\b(arena_[a-z_]+?)(?:_bucket|_count|_sum)?\b/g)].map(
        (m) => m[1] as string,
      ),
    );
    expect(names.size).toBeGreaterThan(10);
    const backupScript = readFileSync(repo('infra/backup/backup.sh'), 'utf8');
    for (const name of names) {
      // arena_backup_* come from backup.sh (through Grafana Alloy's textfile collector).
      if (name.startsWith('arena_backup_')) expect(backupScript).toContain(name);
      else expect(produced, name).toContain(name);
    }
    for (const label of ['http_route', 'http_status_class', 'outcome', 'queue', 'role'])
      expect(text).toContain(`${label}="`);
  });
});
