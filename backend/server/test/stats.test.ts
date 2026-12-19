// The Arena record's write path (ROADMAP P5-01 "done when": career totals equal the sum of seasons
// and match the scorecards; docs/adr/0049). Two seasons are played to their Finals ("Simulate the
// rest"); every figure is checked against the scorecards read back from the archive files.
// Season 1 squads are real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addMatchStats, playerSeasons, seasonStats } from '@arena/league';
import { careerStats, matchStats, type PlayerStats } from '@arena/rules';
import { type MatchResult, matchLines } from '@arena/sim-engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { readSeasonArchive } from '../src/services/archive';
import { localStore } from '../src/storage/object-store';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
const archiveDir = mkdtempSync(join(tmpdir(), 'arena-stats-'));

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

/** Every match of a season as the archive file has it, with the lineups the server stored. */
async function played(seasonId: string) {
  const file = await readSeasonArchive(app.db, localStore(archiveDir), seasonId);
  if (!file) throw new Error('no archive');
  const lineups = await app.db.query<{
    matchday: number;
    franchise_id: number;
    batting_order: string[];
  }>(
    `SELECT l.matchday, l.franchise_id, l.batting_order FROM tournament.lineups l
       JOIN tournament.tournaments t ON t.id = l.tournament_id WHERE t.season_id = $1`,
    [seasonId],
  );
  return file.matches.map((m) => {
    const card = m.card as MatchResult;
    const matchday = (m.summary as { matchday: number }).matchday;
    const xi = (f: number) =>
      (
        lineups.rows.find((r) => r.matchday === matchday && r.franchise_id === f)?.batting_order ??
        []
      ).map(Number);
    return { card, xi };
  });
}

/** The record worked out from scratch: every appearance and every scorecard line, match by match. */
function fromScorecards(matches: Awaited<ReturnType<typeof played>>): Map<number, PlayerStats> {
  const out = new Map<number, PlayerStats[]>();
  for (const { card, xi } of matches) {
    const lines = new Map(matchLines(card).map((l) => [l.playerId, l]));
    for (const inn of card.innings) {
      const f = inn.franchiseId;
      const swap = card.impact.find((s) => s.franchiseId === f);
      for (const id of [...xi(f), ...(swap ? [swap.in] : [])]) {
        const list = out.get(id) ?? [];
        list.push(matchStats(id, f, lines.get(id)));
        out.set(id, list);
      }
    }
  }
  return new Map([...out].map(([id, ms]) => [id, careerStats(ms) as PlayerStats]));
}

describe('the Arena record (P5-01 "done when")', () => {
  it('two seasons: each season matches its scorecards, careers are the sum of seasons, a past season never changes', async () => {
    const creator = await member('Stats Creator');
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Stats league',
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

    // Season 1, to its Final.
    const s1 = await seasonOf();
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    const one = await seasonStats(app.db, s1);
    const want1 = fromScorecards(await played(s1));
    expect(one).toHaveLength(want1.size);
    for (const s of one) expect(s).toEqual(want1.get(s.playerId));
    // Independent totals: all runs off the bat in the season, all wickets to bowlers, all balls.
    const cards1 = (await played(s1)).map((m) => m.card);
    const sum = (f: (s: PlayerStats) => number) => one.reduce((t, s) => t + f(s), 0);
    expect(sum((s) => s.runs)).toBe(
      cards1.reduce(
        (t, c) => t + c.innings.reduce((u, i) => u + i.batting.reduce((v, b) => v + b.runs, 0), 0),
        0,
      ),
    );
    expect(sum((s) => s.wickets)).toBe(
      cards1.reduce(
        (t, c) =>
          t + c.innings.reduce((u, i) => u + i.bowling.reduce((v, b) => v + b.wickets, 0), 0),
        0,
      ),
    );
    expect(sum((s) => s.ballsBowled)).toBe(
      cards1.reduce((t, c) => t + c.innings[0].legalBalls + c.innings[1].legalBalls, 0),
    );
    // 24 matches, 11 or 12 players a side each (the Impact substitute who came on also played).
    expect(sum((s) => s.matches)).toBe(cards1.reduce((t, c) => t + 22 + c.impact.length, 0));
    const rule = (
      await app.db.query<{ asof: string | null }>(
        `SELECT ruleset->>'statsAsOf' AS asof FROM league.seasons WHERE id = $1`,
        [s1],
      )
    ).rows[0]?.asof;
    expect(rule).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);

    // Season 2 (its retention and auction are tested elsewhere; the squads carry over here).
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const s2 = await seasonOf();
    await app.db.query(
      `UPDATE league.seasons SET status = 'LEAGUE_STAGE', retention_closed_at = now() WHERE id = $1`,
      [s2],
    );
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    const two = await seasonStats(app.db, s2);
    const want2 = fromScorecards(await played(s2));
    for (const s of two) expect(s).toEqual(want2.get(s.playerId));

    // Season 1 did not change while season 2 was played, and cannot be written to any more.
    expect(await seasonStats(app.db, s1)).toEqual(one);
    await expect(addMatchStats(app.db, leagueId, s1, one.slice(0, 1))).rejects.toThrow(/fixed/);

    // Careers: the sum of the seasons, and the same as all 48 matches' scorecards together.
    const all = fromScorecards([...(await played(s1)), ...(await played(s2))]);
    for (const id of [...new Set([...one, ...two].map((s) => s.playerId))]) {
      const seasons = await playerSeasons(app.db, leagueId, id);
      expect(seasons.map((x) => x.seasonNo)).toEqual(
        [
          one.some((s) => s.playerId === id) ? 1 : null,
          two.some((s) => s.playerId === id) ? 2 : null,
        ].filter((x) => x !== null),
      );
      const career = careerStats(seasons.map((x) => x.stats));
      const want = all.get(id) as PlayerStats;
      expect(career).toEqual({ ...want, franchiseId: career?.franchiseId });
    }
  }, 120_000);
});
