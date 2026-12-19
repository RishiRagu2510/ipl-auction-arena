// The mega/mini cycle and league settings (ROADMAP P3-01 "done when": the kind follows the cycle
// for at least 8 created seasons). Owner decisions, 19 Dec 2026 (docs/adr/0037): the creator may
// change every league setting; a change applies from the next season; a mega auction every 2 to
// 10 seasons. Season 1 squads are real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { seasonRtmCards } from '../src/services/retention';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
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
let n = 0;
const member = (name: string) =>
  httpClient(app.url, inbox).player(
    `${name.toLowerCase().replace(/\W/g, '')}.${++n}@example.test`,
    name,
  );

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y', capped: c[4] === 'Y' };
  });
const squads = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 12, f * 12 + 12),
  ]);
})();

/** A league with season 1 squads under contract (franchise 6 is the creator's). */
async function league(label: string) {
  const creator = await member(`${label} Creator`);
  const made = await call('POST', '/api/leagues', creator, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: 6,
  });
  const { leagueId } = made.body as { leagueId: string };
  await app.db.transaction(async (tx) => {
    for (let f = 1; f <= 10; f++)
      for (const p of squads[f - 1] ?? [])
        await tx.query(
          `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
           VALUES ($1, $2, $3, 1, $4, 'AUCTION')`,
          [leagueId, f, p.id, p.base],
        );
  });
  return { leagueId, creator };
}
const detail = async (leagueId: string, cookie: string) =>
  (await call('GET', `/api/leagues/${leagueId}`, cookie)).body;
/** Test clock: the current season is played out (retention closed, squads set, league stage). */
const playOut = (leagueId: string) =>
  app.db.query(
    `UPDATE league.seasons SET status = 'LEAGUE_STAGE', retention_closed_at = coalesce(retention_closed_at, now())
      WHERE league_id = $1 AND status IN ('SETUP', 'RETENTION', 'AUCTION')`,
    [leagueId],
  );
/** Ends the current season and starts the next; returns the new season's kind, purse and rules. */
async function next(leagueId: string, creator: string) {
  await playOut(leagueId);
  expect((await call('POST', `/api/leagues/${leagueId}/seasons/end-early`, creator)).status).toBe(
    204,
  );
  const started = await call('POST', `/api/leagues/${leagueId}/seasons`, creator);
  expect(started.status).toBe(201);
  const d = await detail(leagueId, creator);
  const s = (
    await app.db.query<{ kind: string; purse: number; ruleset: Record<string, unknown> }>(
      'SELECT kind, purse, ruleset FROM league.seasons WHERE id = $1',
      [d.seasonId],
    )
  ).rows[0] as { kind: string; purse: number; ruleset: Record<string, unknown> };
  expect(d.seasonKind).toBe(s.kind);
  return { seasonNo: d.seasonNo as number, seasonId: d.seasonId as string, ...s };
}

describe('the cycle', () => {
  it('follows mega, mini, mini for 8 seasons by default, with the purse rising ₹5 Cr a season', async () => {
    const l = await league('Cycle');
    const first = await detail(l.leagueId, l.creator);
    expect(first.seasonKind).toBe('MEGA');
    expect(first.settings).toMatchObject({ megaEvery: 3, purseBase: 12000, purseGrowth: 500 });
    const kinds = ['MEGA'];
    for (let n = 2; n <= 8; n++) {
      const s = await next(l.leagueId, l.creator);
      expect(s.seasonNo).toBe(n);
      expect(s.purse).toBe(12000 + 500 * (n - 1));
      expect(s.ruleset).toMatchObject({ kind: s.kind, megaEvery: 3, purse: s.purse });
      kinds.push(s.kind);
      const view = (await call('GET', `/api/seasons/${s.seasonId}/retention`, l.creator)).body;
      expect(view).toMatchObject({ kind: s.kind, maxRetentions: s.kind === 'MEGA' ? 6 : 5 });
    }
    expect(kinds).toEqual(['MEGA', 'MINI', 'MINI', 'MEGA', 'MINI', 'MINI', 'MEGA', 'MINI']);
  });

  it('a mega season after season 1: 6 retentions (5 capped, 2 uncapped) at the slab prices, no RTM cards', async () => {
    const l = await league('Mega');
    for (let n = 2; n <= 4; n++) await next(l.leagueId, l.creator);
    const d = await detail(l.leagueId, l.creator);
    expect(d).toMatchObject({ seasonNo: 4, seasonKind: 'MEGA' });
    const own = squads[5] ?? [];
    const capped = own.filter((p) => p.capped).map((p) => p.id);
    const uncapped = own.filter((p) => !p.capped).map((p) => p.id);
    expect(capped.length).toBeGreaterThanOrEqual(5);
    expect(uncapped.length).toBeGreaterThanOrEqual(2);
    const put = (ids: number[]) =>
      call('PUT', `/api/seasons/${d.seasonId}/retention`, l.creator, { playerIds: ids });
    expect((await put([...capped.slice(0, 5), ...uncapped.slice(0, 2)])).body.error.code).toBe(
      'TOO_MANY_RETENTIONS',
    );
    expect(capped.length).toBeGreaterThanOrEqual(6);
    expect((await put(capped.slice(0, 6))).body.error.code).toBe('TOO_MANY_CAPPED');
    expect((await put(uncapped.slice(0, 3))).body.error.code).toBe('TOO_MANY_UNCAPPED');
    const ok = await put([...capped.slice(0, 5), uncapped[0] as number]);
    expect(ok.status).toBe(200);
    expect(ok.body.cost).toBe(1800 + 1400 + 1100 + 1800 + 1400 + 400);
    // The only human submitted: the window closed. Mega seasons have no RTM.
    const cards = await seasonRtmCards(app.db, d.seasonId);
    expect(cards.size).toBe(10);
    expect([...cards.values()].every((c) => c === 0)).toBe(true);
  });
});

describe('league settings', () => {
  it('the creator changes them; they apply from the next season, never to the current one', async () => {
    const l = await league('Settings');
    // Before season 1 starts: a mega auction every 2 seasons, a slower bid timer.
    const changed = await call('PATCH', `/api/leagues/${l.leagueId}/settings`, l.creator, {
      megaEvery: 2,
      bidTimerSeconds: 15,
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ megaEvery: 2, bidTimerSeconds: 15, miniMaxRetentions: 5 });
    const kinds = ['MEGA'];
    for (let n = 2; n <= 5; n++) kinds.push((await next(l.leagueId, l.creator)).kind);
    expect(kinds).toEqual(['MEGA', 'MINI', 'MEGA', 'MINI', 'MEGA']);
    // During season 5: every 4 seasons from now on, a bigger purse rise, fewer mini retentions.
    const during = await call('PATCH', `/api/leagues/${l.leagueId}/settings`, l.creator, {
      megaEvery: 4,
      purseGrowth: 1000,
      miniMaxRetentions: 3,
      rtmInMini: false,
      retentionDefault: 'NONE',
    });
    expect(during.status).toBe(200);
    const s5 = (
      await app.db.query<{ ruleset: { megaEvery: number } }>(
        'SELECT ruleset FROM league.seasons WHERE league_id = $1 AND season_no = 5',
        [l.leagueId],
      )
    ).rows[0];
    expect(s5?.ruleset.megaEvery).toBe(2); // season 5 keeps its frozen rules
    const later = [];
    for (let n = 6; n <= 9; n++) later.push(await next(l.leagueId, l.creator));
    expect(later.map((s) => s.kind)).toEqual(['MINI', 'MINI', 'MINI', 'MEGA']);
    expect(later[0]?.purse).toBe(12000 + 1000 * 5);
    expect(later[0]?.ruleset).toMatchObject({
      megaEvery: 4,
      miniMaxRetentions: 3,
      rtmInMini: false,
      retentionDefault: 'NONE',
      bidTimerSeconds: 15,
    });
    const view = (await call('GET', `/api/seasons/${later[0]?.seasonId}/retention`, l.creator))
      .body;
    expect(view).toMatchObject({ kind: 'MINI', maxRetentions: 3, rtmInMini: false });
    expect((await detail(l.leagueId, l.creator)).settings).toMatchObject({
      megaEvery: 4,
      purseGrowth: 1000,
    });
  });

  it('only the creator may change them, and only to values in range', async () => {
    const l = await league('Guarded');
    const friendCookie = await member('Guarded Friend');
    const code = (await detail(l.leagueId, l.creator)).roomCode;
    await call('POST', '/api/leagues/join', friendCookie, {
      roomCode: code,
      password: 'room password',
      franchiseId: 2,
    });
    // Members see the settings.
    expect((await detail(l.leagueId, friendCookie)).settings.megaEvery).toBe(3);
    const patch = (cookie: string, body: unknown) =>
      call('PATCH', `/api/leagues/${l.leagueId}/settings`, cookie, body);
    expect((await patch(friendCookie, { megaEvery: 4 })).body.error.code).toBe('NOT_CREATOR');
    for (const bad of [
      {},
      { megaEvery: 1 },
      { megaEvery: 11 },
      { bidTimerSeconds: 4 },
      { lotGapSeconds: 31 },
      { miniMaxRetentions: 11 },
      { retentionMinutes: 0 },
      { retentionDefault: 'SOME' },
      { purseBase: 999 },
      { purseGrowth: 5001 },
      { megaEvery: 2.5 },
      { unknown: true },
    ])
      expect((await patch(l.creator, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await detail(l.leagueId, l.creator)).settings.megaEvery).toBe(3);
  });
});
