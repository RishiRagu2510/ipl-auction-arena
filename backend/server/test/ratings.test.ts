// League ratings at the rollover (ROADMAP P5-05 "done when"; docs/adr/0052, 0053): computed when
// the next season is created, from the season before's Arena record, with the approved rules;
// frozen; past seasons keep theirs; the same results give the same update on every run; the
// simulator plays with them; a player with no rating plays at his role's value. Season 1 squads are
// real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseRates, ratingsVersion, roleRatings } from '@arena/catalog';
import { seasonRatings, seasonStats } from '@arena/league';
import { RATING_RULES, seasonAverages, updateRatings } from '@arena/rules';
import { type BaseRates, calibrationTable } from '@arena/sim-engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { squads } from '../src/services/matches';
import { freezeSeasonRatings, leagueRatingOf } from '../src/services/ratings';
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
    ARCHIVE_DIR: mkdtempSync(join(tmpdir(), 'arena-ratings-')),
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

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y', role: c[5] as 'BAT' };
  });
const squadsOf = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 13, f * 13 + 13),
  ]);
})();

describe('league ratings at the rollover (P5-05)', () => {
  it('season 2 and 3 ratings come from the season before, frozen, within the limits', async () => {
    const creator = await httpClient(app.url, inbox).player(
      'ratings.creator@example.test',
      'Ratings Creator',
    );
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Ratings league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId } = made.body as { leagueId: string };
    await app.db.transaction(async (tx) => {
      for (let f = 1; f <= 10; f++)
        for (const p of squadsOf[f - 1] ?? [])
          await tx.query(
            `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
             VALUES ($1, $2, $3, 1, $4, 'AUCTION')`,
            [leagueId, f, p.id, p.base],
          );
      await tx.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
        leagueId,
      ]);
    });
    const version = (await ratingsVersion(app.db)) as string;
    const roles = (await roleRatings(app.db, version)) as NonNullable<
      Awaited<ReturnType<typeof roleRatings>>
    >;
    const seasonId = async (n: number) =>
      (
        await app.db.query<{ id: string }>(
          'SELECT id FROM league.seasons WHERE league_id = $1 AND season_no = $2',
          [leagueId, n],
        )
      ).rows[0]?.id as string;
    const table = calibrationTable((await baseRates(app.db))?.data as BaseRates);
    const roleOf = new Map(players.map((p) => [p.id, p.role]));
    /** The update worked out here from the stored season, independently of the server. */
    const expected = async (n: number) => {
      const stats = await seasonStats(app.db, await seasonId(n - 1));
      const before = await seasonRatings(app.db, leagueId, n - 1);
      const ids = [...new Set([...before.keys(), ...stats.map((s) => s.playerId)])];
      return updateRatings(
        ids.map((id) => ({
          playerId: id,
          start: roles[roleOf.get(id) as 'BAT'],
          adjustment: { bat: before.get(id)?.adjBat ?? 0, bowl: before.get(id)?.adjBowl ?? 0 },
          stats: stats.find((s) => s.playerId === id) ?? null,
        })),
        table,
        seasonAverages(stats),
        RATING_RULES,
      );
    };

    // Season 1 to its Final: no league ratings in season 1.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    expect((await seasonRatings(app.db, leagueId, 1)).size).toBe(0);

    // Season 2 is created: its ratings are frozen in the same step.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const two = await seasonRatings(app.db, leagueId, 2);
    const want2 = await expected(2);
    const played = (await seasonStats(app.db, await seasonId(1))).map((s) => s.playerId);
    expect([...two.keys()].sort((a, b) => a - b)).toEqual([...played].sort((a, b) => a - b));
    for (const c of want2) {
      const r = two.get(c.playerId);
      const start = roles[roleOf.get(c.playerId) as 'BAT'];
      expect(r).toEqual({
        playerId: c.playerId,
        bat: start.bat + c.bat,
        bowl: start.bowl + c.bowl,
        adjBat: c.bat,
        adjBowl: c.bowl,
        startVersion: version,
      });
      // From 0, one season moves at most 5.
      expect(Math.abs(c.bat)).toBeLessThanOrEqual(5);
      expect(Math.abs(c.bowl)).toBeLessThanOrEqual(5);
    }
    // Some move, some do not (under 30 balls faced or 24 bowled).
    const s1 = new Map((await seasonStats(app.db, await seasonId(1))).map((s) => [s.playerId, s]));
    expect(want2.some((c) => c.bat !== 0)).toBe(true);
    for (const c of want2) {
      const s = s1.get(c.playerId);
      if ((s?.ballsFaced ?? 0) < 30) expect(c.bat).toBe(0);
      if ((s?.ballsBowled ?? 0) < 24) expect(c.bowl).toBe(0);
    }
    const vs = await app.db.query<{ n: string }>(
      `SELECT count(*) AS n FROM league.league_player_ratings
        WHERE league_id = $1 AND (vs_pace <> bat OR vs_spin <> bat OR source <> 'ARENA_UPDATE')`,
      [leagueId],
    );
    expect(Number(vs.rows[0]?.n)).toBe(0);

    // Frozen: a second freeze changes nothing; an update is refused by the database.
    expect(await freezeSeasonRatings(app.db, leagueId, 2, version)).toBe(0);
    expect(await seasonRatings(app.db, leagueId, 2)).toEqual(two);
    await expect(
      app.db.query('UPDATE league.league_player_ratings SET bat = bat WHERE league_id = $1', [
        leagueId,
      ]),
    ).rejects.toThrow(/frozen/);

    // The simulator plays season 2 with them; a player with no rating is at his role's value.
    const rated = [...two.values()].find((r) => r.adjBat !== 0) as typeof two extends Map<
      number,
      infer V
    >
      ? V
      : never;
    const teams = await squads(app.db, leagueId, version);
    const inSquad = [...teams.values()].flat().find((p) => p.playerId === rated.playerId);
    expect(inSquad).toMatchObject({ bat: rated.bat, bowl: rated.bowl });
    const unrated = players.find(
      (p) => !two.has(p.id) && !played.includes(p.id),
    ) as (typeof players)[number];
    const of = await leagueRatingOf(app.db, leagueId, roles);
    expect(of(unrated.id, unrated.role)).toEqual(roles[unrated.role]);
    expect(of(rated.playerId, roleOf.get(rated.playerId) as 'BAT')).toEqual({
      bat: rated.bat,
      bowl: rated.bowl,
    });

    // Season 2 played, season 3 created: from season 2's record and adjustments (20% pull).
    const s2 = await seasonId(2);
    await app.db.query(
      `UPDATE league.seasons SET status = 'LEAGUE_STAGE', retention_closed_at = now() WHERE id = $1`,
      [s2],
    );
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const three = await seasonRatings(app.db, leagueId, 3);
    const want3 = await expected(3);
    expect([...three.values()].map((r) => [r.playerId, r.adjBat, r.adjBowl])).toEqual(
      expect.arrayContaining(want3.map((c) => [c.playerId, c.bat, c.bowl])),
    );
    expect(three.size).toBe(want3.length);
    for (const c of want3) {
      const old = two.get(c.playerId);
      expect(Math.abs(c.bat)).toBeLessThanOrEqual(15);
      // At most 5 from what was kept after the 20% pull.
      if (old)
        expect(Math.abs(c.bat - (old.adjBat - Math.trunc(old.adjBat / 5)))).toBeLessThanOrEqual(5);
    }
    // Season 2's ratings did not change.
    expect(await seasonRatings(app.db, leagueId, 2)).toEqual(two);
  }, 240_000);
});
