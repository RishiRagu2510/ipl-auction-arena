// Career pages (ROADMAP P5-03; docs/adr/0051): a player's career in the league is the sum of his
// seasons, the season being played included and marked until it is archived; each season shows
// the team, price and way he came; his awards are listed; the players list carries the same
// totals. Members only. Season 1 squads are real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LeaguePlayers, PlayerCareer } from '@arena/contracts';
import { playerSeasons } from '@arena/league';
import { careerStats, type PlayerStats } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { advance, type MatchesDeps, pauseMatches, startMatches } from '../src/services/matches';
import { localStore } from '../src/storage/object-store';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
const archiveDir = mkdtempSync(join(tmpdir(), 'arena-careers-'));

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    ARCHIVE_DIR: archiveDir,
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
const member = (name: string) =>
  httpClient(app.url, inbox).player(`${name.toLowerCase().replace(/\W/g, '')}@example.test`, name);

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' };
  });
const squads = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 13, f * 13 + 13),
  ]);
})();
const lineOf = (s: PlayerStats) => {
  const { playerId: _a, franchiseId: _b, ...rest } = s;
  return rest;
};

describe('career pages (P5-03)', () => {
  it('careers are the sum of seasons, the season being played is marked, squads and awards are shown', async () => {
    const creator = await member('Career Creator');
    const userId = ((await call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Career league',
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
      await tx.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
        leagueId,
      ]);
    });
    const seasonOf = async () =>
      ((await call('GET', `/api/leagues/${leagueId}`, creator)).body as { seasonId: string })
        .seasonId;
    const career = async (id: number) =>
      (await call('GET', `/api/leagues/${leagueId}/players/${id}/career`, creator))
        .body as PlayerCareer;

    // Before any match: no Arena record yet; the settled season-1 squad already shows his contract.
    const anyone = squads[0]?.[0]?.id as number;
    const before = await career(anyone);
    expect(before.career).toBeNull();
    expect(before.seasons).toEqual([]);
    expect(before.squads).toEqual([
      { seasonNo: 1, franchiseId: 1, price: squads[0]?.[0]?.base, source: 'AUCTION' },
    ]);

    // Season 1 to its Final (archived).
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );

    // Season 2: squads carry over; a few matchdays are played, the season is still running.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const s2 = await seasonOf();
    await app.db.query(
      `UPDATE league.seasons SET status = 'LEAGUE_STAGE', retention_closed_at = now() WHERE id = $1`,
      [s2],
    );
    const d: MatchesDeps = {
      db: app.db,
      events: app.roomEvents,
      boss: app.boss,
      store: localStore(archiveDir),
      timing: { lineupMs: 300, readyMs: 300, callMs: 300 },
    };
    await startMatches(d, userId, s2);
    const playedIn2 = async () =>
      Number(
        (
          await app.db.query<{ n: string }>(
            'SELECT count(*) AS n FROM league.league_player_season_stats WHERE season_id = $1',
            [s2],
          )
        ).rows[0]?.n,
      );
    for (let i = 0; i < 400 && (await playedIn2()) === 0; i++) {
      await new Promise((r) => setTimeout(r, 25));
      await advance(d, s2);
    }
    expect(await playedIn2()).toBeGreaterThan(0);
    // The creator pauses, so no match is stored while the pages are read.
    await pauseMatches(d, userId, s2, true);
    const status = async () =>
      (
        await app.db.query<{ status: string }>('SELECT status FROM league.seasons WHERE id = $1', [
          s2,
        ])
      ).rows[0]?.status;
    expect(await status()).toBe('LEAGUE_STAGE');

    const list = (await call('GET', `/api/leagues/${leagueId}/players`, creator))
      .body as LeaguePlayers;
    // Every player who played, once; none who did not.
    const ids = (
      await app.db.query<{ id: string }>(
        'SELECT DISTINCT player_id AS id FROM league.league_player_season_stats WHERE league_id = $1',
        [leagueId],
      )
    ).rows.map((r) => Number(r.id));
    expect(list.players.map((p) => p.playerId).sort((a, b) => a - b)).toEqual(
      ids.sort((a, b) => a - b),
    );

    let marked = 0;
    for (const id of ids.slice(0, 60)) {
      const c = await career(id);
      const seasons = await playerSeasons(app.db, leagueId, id);
      // The career is the sum of every season, the running one included.
      expect(c.career).toEqual(lineOf(careerStats(seasons.map((x) => x.stats)) as PlayerStats));
      expect(c.seasons.map((x) => [x.seasonNo, x.finished])).toEqual(
        seasons.map((x) => [x.seasonNo, x.seasonNo === 1]),
      );
      marked += c.seasons.filter((x) => !x.finished).length;
      // The list shows the same totals.
      const row = list.players.find((p) => p.playerId === id);
      expect(row).toMatchObject({
        matches: c.career?.matches,
        runs: c.career?.runs,
        wickets: c.career?.wickets,
        sixes: c.career?.sixes,
        mvpTenths: c.career?.mvpTenths,
        seasons: c.seasons.length,
        franchiseId: c.seasons.at(-1)?.franchiseId,
      });
      // His squads: the season-1 contract carries into season 2, at its price and source.
      const f = squads.findIndex((s) => s.some((p) => p.id === id)) + 1;
      const base = squads[f - 1]?.find((p) => p.id === id)?.base;
      expect(c.squads).toEqual(
        [1, 2].map((n) => ({ seasonNo: n, franchiseId: f, price: base, source: 'AUCTION' })),
      );
    }
    expect(marked).toBeGreaterThan(0);

    // Awards: season 1's Orange Cap, Purple Cap, Most Sixes and MVP holders see them on their page.
    const s1 = (
      await app.db.query<{ id: string }>(
        'SELECT id FROM league.seasons WHERE league_id = $1 AND season_no = 1',
        [leagueId],
      )
    ).rows[0]?.id;
    const awards = (
      await app.db.query<{ award: string; player_id: string; franchise_id: number }>(
        `SELECT award, player_id, franchise_id FROM league.season_awards
          WHERE season_id = $1 AND player_id IS NOT NULL`,
        [s1],
      )
    ).rows;
    expect(new Set(awards.map((a) => a.award))).toEqual(
      new Set(['ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']),
    );
    for (const a of awards) {
      const c = await career(Number(a.player_id));
      expect(c.awards).toContainEqual(
        expect.objectContaining({ seasonNo: 1, award: a.award, franchiseId: a.franchise_id }),
      );
    }
    // A team award (champion) is not a player's.
    for (const id of ids.slice(0, 20))
      for (const x of (await career(id)).awards)
        expect(['ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']).toContain(x.award);

    // Once season 2 is finished and archived, it is marked finished.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    expect(await status()).toBe('ARCHIVED');
    const later = await career(ids[0] as number);
    expect(later.seasons.every((x) => x.finished)).toBe(true);

    // Members only (a non-member is told not found, as for every league page); an unknown player too.
    const outsider = await member('Career Outsider');
    expect(
      (await call('GET', `/api/leagues/${leagueId}/players/${anyone}/career`, outsider)).status,
    ).toBe(404);
    expect((await call('GET', `/api/leagues/${leagueId}/players`, outsider)).status).toBe(404);
    expect(
      (await call('GET', `/api/leagues/${leagueId}/players/999999999/career`, creator)).status,
    ).toBe(404);
  }, 240_000);
});
