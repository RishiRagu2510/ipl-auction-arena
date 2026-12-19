// Table A / Table B and the league-stage fixtures (ROADMAP P4-01; docs/adr/0041): a seeded draw
// when each season is created (the previous champion and runner-up apart, once a season has
// them), fixtures stored with 2 home and 2 away per team per meeting, and group_meetings 1 or 2.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { drawTables } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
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

type Fixture = { matchNo: number; matchday: number; table: 'A' | 'B'; home: number; away: number };
const stage = async (leagueId: string, cookie: string, seasonNo: number) => {
  const h = (await call('GET', `/api/leagues/${leagueId}/history/${seasonNo}`, cookie)).body;
  return { tables: h.tables as { A: number[]; B: number[] }, fixtures: h.fixtures as Fixture[] };
};
/** Every rule of the league stage for one meeting count. */
function checkStage(s: Awaited<ReturnType<typeof stage>>, meetings: 1 | 2) {
  const { tables, fixtures } = s;
  expect([...tables.A, ...tables.B].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(fixtures).toHaveLength(20 * meetings);
  expect(fixtures.map((f) => f.matchNo)).toEqual(fixtures.map((_, i) => i + 1));
  expect(new Set(fixtures.map((f) => f.matchday)).size).toBe(5 * meetings);
  for (const t of ['A', 'B'] as const) {
    const teams = tables[t];
    for (const team of teams) {
      const mine = fixtures.filter((f) => f.home === team || f.away === team);
      expect(mine).toHaveLength(4 * meetings);
      expect(mine.every((f) => f.table === t)).toBe(true);
      expect(mine.filter((f) => f.home === team)).toHaveLength(2 * meetings);
      // Every rival in the table, `meetings` times; never a team from the other table.
      for (const rival of teams.filter((x) => x !== team))
        expect(mine.filter((f) => f.home === rival || f.away === rival)).toHaveLength(meetings);
      // At most one match per matchday.
      const days = mine.map((f) => f.matchday);
      expect(new Set(days).size).toBe(days.length);
    }
  }
}

describe('the draw and fixtures', () => {
  it('season 1 gets its tables and 20 fixtures when the league is created, from a stored seed', async () => {
    const l = await league('Draw');
    const s = await stage(l.leagueId, l.creator, 1);
    checkStage(s, 1);
    const seed = (
      await app.db.query<{ seed: string }>(
        "SELECT ruleset->>'drawSeed' AS seed FROM league.seasons WHERE league_id = $1 AND season_no = 1",
        [l.leagueId],
      )
    ).rows[0]?.seed;
    // The stored seed gives the same draw again.
    expect(drawTables([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], Number(seed))).toEqual(s.tables);
    // Reading again changes nothing.
    expect(await stage(l.leagueId, l.creator, 1)).toEqual(s);
  });

  it('each new season draws again; meeting twice gives 40 fixtures; champion and runner-up go apart', async () => {
    const l = await league('Twice');
    expect(
      (await call('PATCH', `/api/leagues/${l.leagueId}/settings`, l.creator, { groupMeetings: 2 }))
        .body.groupMeetings,
    ).toBe(2);
    const s2 = await next(l.leagueId, l.creator);
    expect(s2.ruleset).toMatchObject({ groupMeetings: 2 });
    checkStage(await stage(l.leagueId, l.creator, 2), 2);
    // Season 1 kept its single meeting (the setting applies from the next season).
    checkStage(await stage(l.leagueId, l.creator, 1), 1);
    const seeds = (
      await app.db.query<{ seed: string }>(
        "SELECT ruleset->>'drawSeed' AS seed FROM league.seasons WHERE league_id = $1 ORDER BY season_no",
        [l.leagueId],
      )
    ).rows.map((r) => r.seed);
    expect(new Set(seeds).size).toBe(2);
    // Once a season has a champion and a runner-up (written by Phase 4's finals), the next draw
    // puts them in different tables, whatever the seed.
    for (const [champion, runnerUp] of [
      [3, 7],
      [1, 2],
      [9, 4],
    ]) {
      await app.db.query(
        `INSERT INTO league.season_awards (season_id, award, franchise_id) VALUES ($1, 'CHAMPION', $2), ($1, 'RUNNER_UP', $3)`,
        [(await detail(l.leagueId, l.creator)).seasonId, champion, runnerUp],
      );
      await next(l.leagueId, l.creator);
      const d = await detail(l.leagueId, l.creator);
      const { tables } = await stage(l.leagueId, l.creator, d.seasonNo);
      expect(tables.A.includes(champion as number)).toBe(!tables.A.includes(runnerUp as number));
    }
  });
});
