// History screens for matches (ROADMAP P4-08; docs/adr/0048): a played match's scorecard and
// ball-by-ball, from the season's archive file once archived; the trophy cabinet. Members only.
// Season 1 squads are real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MatchSummary, Scorecard, SeasonTable, TrophyCabinet } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { ballText, howOut } from '../src/services/scorecard';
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
    ARCHIVE_DIR: mkdtempSync(join(tmpdir(), 'arena-cards-')),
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

/** A league in its season-1 league stage; the creator owns franchise 6. */
async function leagueStage(label: string) {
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
    await tx.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
      leagueId,
    ]);
  });
  const d = (await call('GET', `/api/leagues/${leagueId}`, creator)).body as { seasonId: string };
  return { leagueId, seasonId: d.seasonId, creator };
}

describe('ball text and dismissals', () => {
  it('shows runs, W and extras as scorers write them', () => {
    const e = (over: object) =>
      ({
        innings: 1,
        over: 0,
        kind: 'LEGAL',
        batter: 1,
        nonStriker: 2,
        bowler: 3,
        batRuns: 0,
        extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
        freeHit: false,
        ...over,
      }) as Parameters<typeof ballText>[0];
    expect(ballText(e({ batRuns: 4 }))).toBe('4');
    expect(ballText(e({ wicket: { kind: 'lbw', playerOut: 1, bowlerCredited: true } }))).toBe('W');
    expect(
      ballText(e({ kind: 'WIDE', extras: { wides: 2, noballs: 0, byes: 0, legbyes: 0 } })),
    ).toBe('2wd');
    expect(
      ballText(
        e({ kind: 'NOBALL', batRuns: 4, extras: { wides: 0, noballs: 1, byes: 0, legbyes: 0 } }),
      ),
    ).toBe('4nb');
    expect(ballText(e({ extras: { wides: 0, noballs: 0, byes: 0, legbyes: 1 } }))).toBe('1lb');
    expect(howOut('bowled', 'Bumrah')).toBe('b Bumrah');
    expect(howOut('caught and bowled', 'Bumrah')).toBe('c & b Bumrah');
    expect(howOut('lbw', 'Bumrah')).toBe('lbw b Bumrah');
    expect(howOut('run out', 'Bumrah')).toBe('run out');
  });
});

describe('history screens for matches (P4-08)', () => {
  it('every played match has a scorecard that adds up, read from the archive; the trophy cabinet lists the awards', async () => {
    const { leagueId, seasonId, creator } = await leagueStage('Cards');
    const outsider = await member('Cards Outsider');
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    // Archived: the ball-by-ball is only in the archive file now.
    const inDb = await app.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM tournament.results r JOIN tournament.tournaments t ON t.id = r.tournament_id
        WHERE t.season_id = $1 AND r.card IS NOT NULL`,
      [seasonId],
    );
    expect(inDb.rows[0]?.n).toBe(0);
    const results = (await call('GET', `/api/seasons/${seasonId}/matches`, creator)).body
      .results as MatchSummary[];
    expect(results).toHaveLength(24);
    for (const m of results) {
      const r = await call('GET', `/api/seasons/${seasonId}/scorecard/${m.matchNo}`, creator);
      expect(r.status).toBe(200);
      const c = r.body as Scorecard;
      expect(c.summary).toEqual(m);
      expect(c.innings).toHaveLength(2);
      for (const inn of c.innings) {
        const ex = inn.extras;
        // The card adds up: batters' runs and extras make the total; bowlers' runs and byes too;
        // the overs' runs make the total; fair balls make the overs.
        expect(
          inn.batting.reduce((t, b) => t + b.runs, 0) +
            ex.wides +
            ex.noballs +
            ex.byes +
            ex.legbyes,
        ).toBe(inn.runs);
        expect(inn.bowling.reduce((t, b) => t + b.runs, 0) + ex.byes + ex.legbyes).toBe(inn.runs);
        expect(inn.overs.reduce((t, o) => t + o.runs, 0)).toBe(inn.runs);
        expect(inn.bowling.reduce((t, b) => t + b.balls, 0)).toBe(inn.balls);
        expect(inn.batting.filter((b) => b.out !== null)).toHaveLength(inn.wickets);
        expect(inn.fallOfWickets).toHaveLength(inn.wickets);
        // The XI, and the Impact substitute too when the player he replaced had already batted.
        const swap = c.impact.find((x) => x.franchiseId === inn.franchiseId);
        const both = swap && inn.batting.some((b) => b.playerId === swap.out.playerId) ? 1 : 0;
        expect(inn.batting.length + inn.didNotBat.length).toBe(11 + both);
        expect(inn.batting.every((b) => !b.name.startsWith('Player '))).toBe(true);
      }
      const score = (id: number) => c.innings.find((i) => i.franchiseId === id);
      expect(score(m.home)?.runs).toBe(m.homeScore.runs);
      expect(score(m.away)?.wickets).toBe(m.awayScore.wickets);
      expect(c.captains.every((x) => x.captain && x.keeper)).toBe(true);
      if (m.superOver) expect(c.superOvers.length).toBeGreaterThan(0);
    }
    // Members only; a match that was not played (or does not exist) is not found.
    expect((await call('GET', `/api/seasons/${seasonId}/scorecard/1`, outsider)).status).toBe(404);
    expect((await call('GET', `/api/seasons/${seasonId}/scorecard/44`, creator)).status).toBe(404);
    // The trophy cabinet: the season's awards and the champion's title.
    const t = (await call('GET', `/api/leagues/${leagueId}/trophies`, creator))
      .body as TrophyCabinet;
    const table = (await call('GET', `/api/seasons/${seasonId}/table`, creator))
      .body as SeasonTable;
    expect(t.seasons).toHaveLength(1);
    expect(t.seasons[0]?.awards).toEqual(table.awards);
    expect(t.titles).toContainEqual({ franchiseId: table.champion, champion: 1, runnerUp: 0 });
    expect(t.titles).toContainEqual({ franchiseId: table.runnerUp, champion: 0, runnerUp: 1 });
    expect((await call('GET', `/api/leagues/${leagueId}/trophies`, outsider)).status).toBe(404);
  }, 120_000);
});
