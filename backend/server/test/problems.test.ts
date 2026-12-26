// "Something went wrong" (docs/adr/0073): a member's report reaches the admin page with the screen
// it was sent from, the admins are told, and it goes with the account and after 90 days. And a
// finished season keeps its scorecards when the server's own disk does not last.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AdminProblemsResponse } from '@arena/contracts';
import { purgeOldProblems } from '@arena/identity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import type { PushPayload } from '../src/notify/push';
import { sendAlert } from '../src/services/alerts';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const ADMIN = 'owner@example.test';
let tdb: TestDatabase;
let app: Running;
let env: Record<string, string>;
const inbox = new Map<string, string>();

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    ADMIN_EMAILS: ADMIN,
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});
const call = (method: string, path: string, cookie?: string, body?: unknown) =>
  httpClient(app.url, inbox).call(method, path, cookie, body);
const player = (address: string, name: string) => httpClient(app.url, inbox).player(address, name);
const report = (page: string, message = 'The Bid button did nothing') => ({
  message,
  page,
  browser: 'Test browser 1.0',
  screen: '390x844',
  lastError: 'TypeError: x is undefined',
});

describe('reporting a problem', () => {
  it('reaches the admin with the league and the screen; only admins see it; Done takes it off', async () => {
    const owner = await player(ADMIN, 'Owner');
    const asha = await player('asha@example.test', 'Asha');
    const { leagueId } = (
      await call('POST', '/api/leagues', asha, {
        name: 'Friday league',
        password: 'room password',
        franchiseId: 6,
      })
    ).body as { leagueId: string };
    const page = `/league/${leagueId}/room`;
    expect((await call('POST', '/api/me/problems', asha, report(page))).status).toBe(204);
    const list = async () =>
      ((await call('GET', '/api/admin/problems', owner)).body as AdminProblemsResponse).problems;
    const [p] = await list();
    expect(p).toMatchObject({
      ...report(page),
      userName: 'Asha',
      leagueName: 'Friday league',
    });
    expect((await call('GET', '/api/admin/problems', asha)).status).toBe(403);
    expect((await call('POST', `/api/admin/problems/${p?.problemId}/close`, owner)).status).toBe(
      204,
    );
    expect(await list()).toEqual([]);
    expect((await call('POST', `/api/admin/problems/${p?.problemId}/close`, owner)).status).toBe(
      404,
    );
  });

  it('refuses strangers, empty words and anything but a path; at most 5 an hour', async () => {
    expect((await call('POST', '/api/me/problems', undefined, report('/home'))).status).toBe(401);
    const bala = await player('bala@example.test', 'Bala');
    for (const bad of [
      report('/home', '  hi '),
      report('https://elsewhere.example/'),
      { ...report('/home'), password: 'x' },
    ])
      expect((await call('POST', '/api/me/problems', bala, bad)).status).toBe(400);
    const sent = [];
    for (let i = 0; i < 6; i++)
      sent.push((await call('POST', '/api/me/problems', bala, report('/home'))).status);
    expect(sent).toEqual([204, 204, 204, 204, 204, 429]);
    // His reports go with his account.
    const left = async () =>
      (await app.db.query<{ n: number }>('SELECT count(*)::int AS n FROM identity.problem_reports'))
        .rows[0]?.n;
    const before = (await left()) as number;
    expect((await call('DELETE', '/api/me', bala)).status).toBe(204);
    expect(await left()).toBe(before - 5);
    // And every report after 90 days.
    await app.db.query(
      "UPDATE identity.problem_reports SET created_at = now() - interval '91 days'",
    );
    await purgeOldProblems(app.db);
    expect(await left()).toBe(0);
  });

  it('tells the admins by push, once', async () => {
    const owner = await player('owner2@example.test', 'Second owner');
    await app.db.query(
      `INSERT INTO identity.admin_users (user_id) SELECT id FROM identity.users WHERE email = 'owner2@example.test'`,
    );
    const sent: PushPayload[] = [];
    const push = {
      publicKey: 'BTest',
      send: async (_s: { endpoint: string }, p: PushPayload) => {
        sent.push(p);
        return 'sent' as const;
      },
    };
    await app.db.query(
      `INSERT INTO identity.push_subscriptions (user_id, endpoint, keys)
       SELECT id, 'https://push.example.test/owner2', '{"p256dh":"a","auth":"b"}' FROM identity.users
        WHERE email = 'owner2@example.test'`,
    );
    expect(owner).toBeTruthy();
    const d = { db: app.db, valkey: app.valkey, prefix: env.VALKEY_PREFIX as string, push };
    const alert = { kind: 'PROBLEM', problemId: 77, message: 'Stuck' } as const;
    expect([await sendAlert(d, alert), await sendAlert(d, alert)]).toEqual([1, 0]);
    expect(sent).toEqual([{ title: 'Someone reported a problem', body: 'Stuck', url: '/admin' }]);
  });
});

describe('a finished season without a folder that lasts (no ARCHIVE_DIR)', () => {
  it('keeps its scorecards in the database', async () => {
    const asha = await player('keeper@example.test', 'Keeper');
    const { leagueId } = (
      await call('POST', '/api/leagues', asha, {
        name: 'Kept league',
        password: 'room password',
        franchiseId: 6,
      })
    ).body as { leagueId: string };
    const rows = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(','));
    const overseas = rows.filter((c) => c[3] === 'Y');
    const home = rows.filter((c) => c[3] !== 'Y');
    for (let f = 1; f <= 10; f++)
      for (const c of [...overseas.slice(f * 6 - 6, f * 6), ...home.slice(f * 12 - 12, f * 12)])
        await app.db.query(
          `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
           VALUES ($1, $2, $3, 1, $4, 'AUCTION')`,
          [leagueId, f, Number(c[0]), Number(c[12])],
        );
    await app.db.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
      leagueId,
    ]);
    const { seasonId } = (await call('GET', `/api/leagues/${leagueId}`, asha)).body as {
      seasonId: string;
    };
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, asha)).status).toBe(204);
    const card = await call('GET', `/api/seasons/${seasonId}/scorecard/1`, asha);
    expect(card.status).toBe(200);
    expect((card.body as { playerOfMatch?: object }).playerOfMatch).toBeDefined();
    const { rows: files } = await app.db.query('SELECT 1 FROM league.season_archives');
    expect(files).toEqual([]);
    // A file that was lost with an old disk is "not found", not a fault.
    await app.db.query(
      `INSERT INTO league.season_archives (season_id, object_key, engine_version, bytes, sha256)
       VALUES ($1, 'leagues/gone.json.gz', '2', 1, repeat('0', 64))`,
      [seasonId],
    );
    await app.db.query('UPDATE tournament.results SET card = NULL');
    expect((await call('GET', `/api/seasons/${seasonId}/scorecard/1`, asha)).status).toBe(404);
  }, 60_000);
});
