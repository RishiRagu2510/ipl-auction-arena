// The league stage, matchday by matchday (ROADMAP P4-03 "done when": a full season completes with
// two humans offline; docs/adr/0043). Lineups, the ready check and the AI cover run on real jobs
// (worker role) with short steps (DEV_LINEUP_MS, DEV_READY_MS). Season 1 squads are real players
// from players.csv at their real base prices, at most 8 overseas each.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MatchesView, MatchSummary } from '@arena/contracts';
import { standings } from '@arena/rules';
import { type MatchResult, scorecardProblems } from '@arena/sim-engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { matchSeed } from '../src/services/matches';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const LINEUP_MS = 3000;
const READY_MS = 2000;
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
    DEV_LINEUP_MS: String(LINEUP_MS),
    DEV_READY_MS: String(READY_MS),
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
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

/** A league in its season-1 league stage: the creator owns franchise 6, a friend franchise 2. */
async function leagueStage(label: string, friend = true) {
  const creator = await member(`${label} Creator`);
  const made = await call('POST', '/api/leagues', creator, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: 6,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  const other = friend ? await member(`${label} Friend`) : null;
  if (other)
    await call('POST', '/api/leagues/join', other, {
      roomCode,
      password: 'room password',
      franchiseId: 2,
    });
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
  return { leagueId, seasonId: d.seasonId, creator, friend: other };
}

const view = async (seasonId: string, cookie: string) => {
  const r = await call('GET', `/api/seasons/${seasonId}/matches`, cookie);
  expect(r.status).toBe(200);
  return r.body as MatchesView;
};
async function until(
  seasonId: string,
  cookie: string,
  ok: (v: MatchesView) => boolean,
  timeoutMs = 60_000,
): Promise<MatchesView> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await view(seasonId, cookie);
    if (ok(v)) return v;
    if (Date.now() > end)
      throw new Error(`timed out: ${JSON.stringify({ ...v, results: v.results.length })}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
const cards = async (seasonId: string) =>
  (
    await app.db.query<{
      match_no: number;
      seed: string;
      engine_version: string;
      card: MatchResult;
    }>(
      `SELECT r.match_no, r.seed, r.engine_version, r.card FROM tournament.results r
         JOIN tournament.tournaments t ON t.id = r.tournament_id WHERE t.season_id = $1 ORDER BY r.match_no`,
      [seasonId],
    )
  ).rows;

describe('the league stage with two humans offline (P4-03 "done when")', () => {
  it('runs every matchday on its own: AI lineups, AI cover, all 20 matches played and checked', async () => {
    const { seasonId, creator, friend } = await leagueStage('Offline');
    expect((await view(seasonId, creator)).status).toBe('NOT_STARTED');
    expect(
      (await call('POST', `/api/seasons/${seasonId}/matches/start`, friend as string)).status,
    ).toBe(403);
    expect((await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).status).toBe(
      204,
    );
    expect(
      (await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).body.error.code,
    ).toBe('MATCHES_ALREADY_STARTED');
    const done = await until(seasonId, creator, (v) => v.status === 'DONE', 110_000);
    expect(done.results).toHaveLength(20);
    expect(done.matchdays).toBe(5);
    const fixtures = await app.db.query<{ status: string }>(
      `SELECT f.status FROM tournament.fixtures f JOIN tournament.tournaments t ON t.id = f.tournament_id WHERE t.season_id = $1`,
      [seasonId],
    );
    expect(fixtures.rows.every((r) => r.status === 'PLAYED')).toBe(true);
    // Neither human did anything: their sides had AI lineups and were covered; bots are not "covered".
    const human = new Set([2, 6]);
    for (const r of done.results) {
      for (const [side, lineup, covered] of [
        [r.home, r.homeLineup, r.homeCovered],
        [r.away, r.awayLineup, r.awayCovered],
      ] as const) {
        expect(lineup).toBe('AI');
        expect(covered).toBe(human.has(side));
      }
    }
    expect(done.results.flatMap((r) => [r.home, r.away]).filter((f) => human.has(f))).toHaveLength(
      8,
    );
    // Every stored match passes the engine's checks, carries its seed and engine version, and its
    // summary agrees with the scorecard.
    const stored = await cards(seasonId);
    for (const c of stored) {
      expect(scorecardProblems(c.card)).toEqual([]);
      expect(Number(c.seed)).toBe(matchSeed(seasonId, c.match_no));
      expect(c.engine_version).toBe('2');
      const s = done.results.find((r) => r.matchNo === c.match_no) as MatchSummary;
      const inn = (id: number) => c.card.innings.find((i) => i.franchiseId === id);
      expect(s.homeScore.runs).toBe(inn(s.home)?.runs);
      expect(s.awayScore.wickets).toBe(inn(s.away)?.wickets);
      expect(s.winner).toBe(c.card.result.kind === 'NO_RESULT' ? null : c.card.result.winner);
    }
    // The results make a points table (P4-04 shows it): 2 points a win, net run rate from the innings.
    const results = (table: 'A' | 'B') =>
      done.results
        .filter((r) => r.table === table)
        .map((r) => ({
          home: r.home,
          away: r.away,
          homeBatting: r.homeScore,
          awayBatting: r.awayScore,
          winner: r.winner as number,
        }));
    for (const table of ['A', 'B'] as const) {
      const teams = [...new Set(results(table).flatMap((r) => [r.home, r.away]))];
      const rows = standings(teams, results(table), 1);
      expect(rows.reduce((s, r) => s + r.points, 0)).toBe(20);
      for (const r of rows) expect(r.played).toBe(4);
    }
  }, 130_000);
});

describe('an owner at the matchday (P4-03)', () => {
  it('own lineup, ready, then the last lineup reused and the AI covering when away; pause and continue', async () => {
    const { seasonId, creator } = await leagueStage('Present', false);
    expect((await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).status).toBe(
      204,
    );
    // The first matchday the creator plays (a matchday without a human plays at once).
    let v = await until(seasonId, creator, (x) => x.step === 'LINEUPS' && x.me?.fixture !== null);
    const md = v.matchday;
    expect(v.playing).toBe(1);
    expect(v.me?.lineup).toBeNull();
    const squad = v.me?.squad ?? [];
    expect(squad).toHaveLength(19);
    // Pause: the step keeps its time; nothing moves while paused.
    expect((await call('POST', `/api/seasons/${seasonId}/matches/pause`, creator)).status).toBe(
      204,
    );
    v = await view(seasonId, creator);
    expect([v.status, v.deadline, v.matchday]).toEqual(['PAUSED', null, md]);
    await new Promise((r) => setTimeout(r, LINEUP_MS + 1500));
    v = await view(seasonId, creator);
    expect([v.status, v.step, v.matchday]).toEqual(['PAUSED', 'LINEUPS', md]);
    expect(
      (await call('POST', `/api/seasons/${seasonId}/matches/pause`, creator)).body.error.code,
    ).toBe('MATCHES_NOT_RUNNING');
    // A lineup can be refused, then submitted (even while paused).
    const overseas = squad.filter((p) => p.isOverseas).map((p) => p.playerId);
    const domestic = squad.filter((p) => !p.isOverseas).map((p) => p.playerId);
    const tooMany = {
      battingOrder: [...overseas.slice(0, 5), ...domestic.slice(0, 6)],
      substitutes: [],
      captainId: domestic[0],
      keeperId: domestic[1],
    };
    let r = await call('PUT', `/api/seasons/${seasonId}/lineup`, creator, tooMany);
    expect(r.body.error.code).toBe('TOO_MANY_OVERSEAS');
    r = await call('PUT', `/api/seasons/${seasonId}/lineup`, creator, {
      ...tooMany,
      battingOrder: [...overseas.slice(0, 4), ...domestic.slice(0, 7)],
      captainId: domestic[10],
    });
    expect(r.body.error.code).toBe('CAPTAIN_NOT_IN_XI');
    const mine = {
      battingOrder: [...domestic.slice(0, 7), ...overseas.slice(0, 4)],
      substitutes: [...domestic.slice(7, 10), overseas[4] as number],
      captainId: overseas[0] as number,
      keeperId: domestic[3] as number,
    };
    r = await call('PUT', `/api/seasons/${seasonId}/lineup`, creator, mine);
    expect(r.status).toBe(200);
    expect((await call('POST', `/api/seasons/${seasonId}/ready`, creator)).body.error.code).toBe(
      'READY_CLOSED',
    );
    // Continue: the only human playing has submitted, so the ready check opens at once.
    expect((await call('POST', `/api/seasons/${seasonId}/matches/resume`, creator)).status).toBe(
      204,
    );
    v = await until(seasonId, creator, (x) => x.step === 'READY' && x.matchday === md, 5000);
    expect(v.me?.lineup).toEqual(mine);
    expect(v.me?.lineupSource).toBe('OWNER');
    expect(v.submitted).toBe(1);
    expect(
      (await call('PUT', `/api/seasons/${seasonId}/lineup`, creator, mine)).body.error.code,
    ).toBe('LINEUPS_CLOSED');
    // Ready: everyone playing is ready, so the matchday is played at once.
    expect((await call('POST', `/api/seasons/${seasonId}/ready`, creator)).status).toBe(204);
    v = await until(seasonId, creator, (x) => x.results.some((m) => m.matchday === md), 5000);
    const first = v.results.find(
      (m) => m.matchday === md && (m.home === 6 || m.away === 6),
    ) as MatchSummary;
    const side = first.home === 6 ? 'home' : 'away';
    expect([first[`${side}Lineup`], first[`${side}Covered`]]).toEqual(['OWNER', false]);
    const card = (await cards(seasonId)).find((c) => c.match_no === first.matchNo)
      ?.card as MatchResult;
    const inn = card.innings.find((i) => i.franchiseId === 6);
    // The owner's batting order: the opener is the owner's first batter (or the substitute for him).
    const swapped = card.impact.find((x) => x.franchiseId === 6);
    const opener = mine.battingOrder[0] === swapped?.out ? swapped?.in : mine.battingOrder[0];
    expect(inn?.batting[0]?.playerId).toBe(opener);
    // Away next time: the last lineup is used, and the AI covers the side in the ready check.
    const next = await until(
      seasonId,
      creator,
      (x) => x.results.some((m) => m.matchday > md && (m.home === 6 || m.away === 6)),
      40_000,
    );
    const later = next.results.find(
      (m) => m.matchday > md && (m.home === 6 || m.away === 6),
    ) as MatchSummary;
    const s2 = later.home === 6 ? 'home' : 'away';
    expect([later[`${s2}Lineup`], later[`${s2}Covered`]]).toEqual(['LAST', true]);
    const done = await until(seasonId, creator, (x) => x.status === 'DONE', 60_000);
    expect(done.results).toHaveLength(20);
    expect(done.me?.fixture).toBeNull();
  }, 130_000);

  it('a season ended early stops its matches', async () => {
    const { leagueId, seasonId, creator } = await leagueStage('Ended', false);
    expect((await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).status).toBe(
      204,
    );
    await until(seasonId, creator, (x) => x.step === 'LINEUPS' && x.me?.fixture !== null);
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/end-early`, creator)).status).toBe(
      204,
    );
    const v = await until(seasonId, creator, (x) => x.status === 'DONE', 70_000);
    expect(v.results.length).toBeLessThan(20);
  }, 90_000);
});
