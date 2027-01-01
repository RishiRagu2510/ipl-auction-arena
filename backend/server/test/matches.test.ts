// The league stage, matchday by matchday, then the playoffs (ROADMAP P4-03 "done when": a full
// season completes with two humans offline; P4-04: table, caps and bracket; docs/adr/0043, 0044). Lineups, the ready check and the AI cover run on real jobs
// (worker role) with short steps (DEV_LINEUP_MS, DEV_READY_MS). Season 1 squads are real players
// from players.csv at their real base prices, at most 8 overseas each.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  HandView,
  LiveView,
  MatchesView,
  MatchSummary,
  Scorecard,
  SeasonTable,
  TimedView,
} from '@arena/contracts';
import { TimedView as TimedViewSchema } from '@arena/contracts';
import {
  formatNrr,
  mostSixes,
  mvp,
  mvpTenths,
  orangeCap,
  type PlayerTotals,
  playoffSeeds,
  purpleCap,
  standings,
} from '@arena/rules';
import { type MatchResult, matchLines, scorecardProblems } from '@arena/sim-engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { readSeasonArchive } from '../src/services/archive';
import { advance, matchSeed } from '../src/services/matches';
import { hashSeed } from '../src/services/table';
import { localStore } from '../src/storage/object-store';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const LINEUP_MS = 3000;
const READY_MS = 2000;
const CALL_MS = 1500;
let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
const archiveDir = mkdtempSync(join(tmpdir(), 'arena-archive-'));
const archived = async (seasonId: string) => {
  const end = Date.now() + 90_000;
  for (;;) {
    const f = await readSeasonArchive(app.db, localStore(archiveDir), seasonId);
    if (f) return f;
    if (Date.now() > end) throw new Error('no archive file');
    await new Promise((r) => setTimeout(r, 300));
  }
};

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
    DEV_CALL_MS: String(CALL_MS),
    ARCHIVE_DIR: archiveDir,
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

describe('a whole season with two humans offline (P4-03 and P4-04 "done when")', () => {
  it('league stage, table, playoffs and caps run on their own; the season archives and the next starts', async () => {
    const { leagueId, seasonId, creator, friend } = await leagueStage('Offline');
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
    const done = await until(seasonId, creator, (v) => v.status === 'DONE', 170_000);
    expect(done.results).toHaveLength(24);
    expect([done.leagueMatchdays, done.matchdays]).toEqual([5, 8]);
    const league = done.results.filter((r) => r.stage === 'LEAGUE');
    expect(league).toHaveLength(20);
    const fixtures = await app.db.query<{ status: string }>(
      `SELECT f.status FROM tournament.fixtures f JOIN tournament.tournaments t ON t.id = f.tournament_id WHERE t.season_id = $1`,
      [seasonId],
    );
    expect(fixtures.rows).toHaveLength(24);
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
    expect(league.flatMap((r) => [r.home, r.away]).filter((f) => human.has(f))).toHaveLength(8);
    // Every stored match passes the engine's checks, carries its seed and engine version, and its
    // summary agrees with the scorecard.
    // After the Final the season is archived at once (P4-06): the full scorecards are read from
    // its archive file, and the database keeps only the summaries.
    const file = await archived(seasonId);
    const stored = file.matches.map((m) => ({
      match_no: m.matchNo,
      seed: String(m.seed),
      engine_version: m.engineVersion,
      card: m.card as MatchResult,
    }));
    expect(stored).toHaveLength(24);
    expect((await cards(seasonId)).every((c) => c.card === null)).toBe(true);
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

    // The table: worked out again here from the scorecards with the rules package (all-out sides
    // count 120 balls, Super Overs left out), in the same order, with the same net run rate.
    const table = (await call('GET', `/api/seasons/${seasonId}/table`, friend as string))
      .body as SeasonTable;
    expect(table.leagueDone).toBe(true);
    const fromCards = (t: 'A' | 'B') => {
      const ms = stored.filter((c) => league.find((r) => r.matchNo === c.match_no)?.table === t);
      const teams = [...new Set(ms.flatMap((c) => c.card.innings.map((i) => i.franchiseId)))];
      return standings(
        teams,
        ms.map((c) => {
          const r = league.find((x) => x.matchNo === c.match_no) as MatchSummary;
          const inn = (id: number) => {
            const i = c.card.innings.find((x) => x.franchiseId === id);
            return { runs: i?.runs ?? 0, balls: i?.legalBalls ?? 0, wickets: i?.wickets ?? 0 };
          };
          return {
            home: r.home,
            away: r.away,
            homeBatting: inn(r.home),
            awayBatting: inn(r.away),
            winner: c.card.result.kind === 'NO_RESULT' ? 0 : c.card.result.winner,
          };
        }),
        hashSeed(`${seasonId}:lots:${t}`),
      );
    };
    const expected = { A: fromCards('A'), B: fromCards('B') };
    for (const t of ['A', 'B'] as const) {
      expect(table.tables?.[t].map((r) => [r.franchiseId, r.points, r.nrr, r.qualified])).toEqual(
        expected[t].map((r, i) => [r.franchiseId, r.points, formatNrr(r), i < 2]),
      );
      expect(table.tables?.[t].reduce((s, r) => s + r.points, 0)).toBe(20);
      for (const r of table.tables?.[t] ?? []) expect(r.played).toBe(4);
    }
    // The bracket: table winners #1 and #2, runners-up #3 and #4; Q1 and the Eliminator on matchday
    // 6, Qualifier 2 on 7, the Final on 8 (README "Playoffs").
    const seeds = playoffSeeds(expected.A, expected.B, hashSeed(`${seasonId}:seeds`));
    expect(table.seeds).toEqual(seeds);
    const po = (stage: string) => done.results.find((r) => r.stage === stage) as MatchSummary;
    expect([po('Q1').home, po('Q1').away, po('Q1').matchday]).toEqual([seeds[0], seeds[1], 6]);
    expect([po('ELIM').home, po('ELIM').away, po('ELIM').matchday]).toEqual([
      seeds[2],
      seeds[3],
      6,
    ]);
    const q1Loser = po('Q1').winner === seeds[0] ? seeds[1] : seeds[0];
    expect([po('Q2').home, po('Q2').away, po('Q2').matchday]).toEqual([
      q1Loser,
      po('ELIM').winner,
      7,
    ]);
    expect([po('FINAL').home, po('FINAL').away, po('FINAL').matchday]).toEqual([
      po('Q1').winner,
      po('Q2').winner,
      8,
    ]);
    // The caps from every match's lines (Super Overs excluded), as the rules decide them.
    const all = new Map<number, PlayerTotals>();
    for (const c of stored)
      for (const l of matchLines(c.card)) {
        const t = all.get(l.playerId) ?? {
          playerId: l.playerId,
          franchiseId: l.franchiseId,
          innings: 0,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          ballsBowled: 0,
          runsConceded: 0,
          wickets: 0,
          dots: 0,
        };
        t.innings += l.batted ? 1 : 0;
        t.runs += l.runs;
        t.balls += l.balls;
        t.fours += l.fours;
        t.sixes += l.sixes;
        t.ballsBowled += l.ballsBowled;
        t.runsConceded += l.runsConceded;
        t.wickets += l.wickets;
        t.dots += l.dots;
        all.set(l.playerId, t);
      }
    const orange = orangeCap([...all.values()]);
    const purple = purpleCap([...all.values()]);
    expect(table.orangeCap.map((p) => [p.playerId, p.runs, p.balls, p.holder])).toEqual(
      orange.leaders.map((p) => [p.playerId, p.runs, p.balls, orange.holders.includes(p.playerId)]),
    );
    expect(table.purpleCap.map((p) => [p.playerId, p.wickets, p.runsConceded, p.holder])).toEqual(
      purple.leaders.map((p) => [
        p.playerId,
        p.wickets,
        p.runsConceded,
        purple.holders.includes(p.playerId),
      ]),
    );
    expect(table.orangeCap[0]?.holder).toBe(true);
    expect(table.orangeCap[0]?.name).not.toMatch(/^Player /);

    // After the Final: COMPLETE, then the job archives it with the champion and runner-up.
    const status = async () =>
      (
        await app.db.query<{ status: string }>('SELECT status FROM league.seasons WHERE id = $1', [
          seasonId,
        ])
      ).rows[0]?.status;
    const until2 = Date.now() + 30_000;
    while ((await status()) !== 'ARCHIVED' && Date.now() < until2)
      await new Promise((r) => setTimeout(r, 200));
    expect(await status()).toBe('ARCHIVED');
    const awards = await app.db.query<{
      award: string;
      franchise_id: number;
      player_id: string | null;
      value: string | null;
    }>(
      `SELECT award, franchise_id, player_id, value FROM league.season_awards WHERE season_id = $1
        ORDER BY award, player_id`,
      [seasonId],
    );
    const final = po('FINAL');
    const runnerUp = final.winner === final.home ? final.away : final.home;
    // P4-06: every holder of each award, as the rules decide them from every match's lines.
    const totals = [...all.values()];
    const rows = (award: string, race: { holders: number[] }, value: (p: PlayerTotals) => number) =>
      race.holders.map((id) => {
        const p = all.get(id) as PlayerTotals;
        return {
          award,
          franchise_id: p.franchiseId,
          player_id: String(id),
          value: value(p).toFixed(1),
        };
      });
    const want = [
      { award: 'CHAMPION', franchise_id: final.winner, player_id: null, value: null },
      { award: 'RUNNER_UP', franchise_id: runnerUp, player_id: null, value: null },
      ...rows('ORANGE_CAP', orange, (p) => p.runs),
      ...rows('PURPLE_CAP', purple, (p) => p.wickets),
      ...rows('MOST_SIXES', mostSixes(totals), (p) => p.sixes),
      ...rows('MVP', mvp(totals), (p) => mvpTenths(p) / 10),
    ];
    const order = (x: { award: string; player_id: string | null }) =>
      `${x.award}:${x.player_id ?? ''}`;
    expect([...awards.rows].sort((a, b) => order(a).localeCompare(order(b)))).toEqual(
      want.sort((a, b) => order(a).localeCompare(order(b))),
    );
    // P4-06: the archive file (read back against its checksum) holds the season's every match,
    // each summary equal to the database's, and the (empty) auction ledger of this test league.
    expect(file.seasonNo).toBe(1);
    expect(file.engineVersion).toBe('2');
    for (const m of file.matches)
      expect(m.summary).toEqual(done.results.find((r) => r.matchNo === m.matchNo));
    expect(file.ledger).toEqual({ lots: [], bids: [] });
    const after = (await call('GET', `/api/seasons/${seasonId}/table`, creator))
      .body as SeasonTable;
    expect([after.champion, after.runnerUp]).toEqual([final.winner, runnerUp]);
    expect(after.orangeCap).toEqual(table.orangeCap);
    expect(after.awards.map((a) => a.award)).toContain('MVP');
    // The next season starts, and its draw puts the champion and runner-up in different tables.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const h = (await call('GET', `/api/leagues/${leagueId}/history/2`, creator)).body as {
      tables: { A: number[]; B: number[] };
    };
    expect(h.tables.A.includes(final.winner as number)).toBe(!h.tables.A.includes(runnerUp));
    // Gate G4: after the rollover, season 1's history is still viewable: its squads, its table,
    // and every match's scorecard, read back from the archive file (P4-08).
    expect((await call('GET', `/api/leagues/${leagueId}/history/1`, friend as string)).status).toBe(
      200,
    );
    const old = (await call('GET', `/api/seasons/${seasonId}/table`, friend as string))
      .body as SeasonTable;
    expect(old.champion).toBe(final.winner);
    for (const m of [1, 12, 24]) {
      const card = await call('GET', `/api/seasons/${seasonId}/scorecard/${m}`, friend as string);
      expect(card.status).toBe(200);
      expect(card.body.summary).toEqual(done.results.find((r) => r.matchNo === m));
    }
  }, 220_000);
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
    expect(
      (await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'QUICK' })).body.error
        .code,
    ).toBe('READY_CLOSED');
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
    expect(
      (await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'QUICK' })).status,
    ).toBe(204);
    v = await until(seasonId, creator, (x) => x.results.some((m) => m.matchday === md), 5000);
    const first = v.results.find(
      (m) => m.matchday === md && (m.home === 6 || m.away === 6),
    ) as MatchSummary;
    const side = first.home === 6 ? 'home' : 'away';
    expect([first[`${side}Lineup`], first[`${side}Covered`]]).toEqual(['OWNER', false]);
    const card = (await cards(seasonId)).find((c) => c.match_no === first.matchNo)
      ?.card as MatchResult;
    const inn = card.innings.find((i) => i.franchiseId === 6);
    // The owner's batting order. The AI swaps at the innings break: batting second, the player it
    // takes out is gone from the order and the substitute bats last.
    const swapped = card.impact.find((x) => x.franchiseId === 6);
    const batsSecond = card.innings[1].franchiseId === 6;
    const opener = mine.battingOrder.find((id) => !batsSecond || id !== swapped?.out);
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
    const done = await until(seasonId, creator, (x) => x.status === 'DONE', 100_000);
    expect(done.results).toHaveLength(24);
    expect(done.me?.fixture).toBeNull();
  }, 130_000);

  it('the creator simulates the rest mid-matchday: every match is played, the season archived', async () => {
    const { leagueId, seasonId, creator } = await leagueStage('Ended', false);
    expect((await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).status).toBe(
      204,
    );
    await until(seasonId, creator, (x) => x.step === 'LINEUPS' && x.me?.fixture !== null);
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    const v = await view(seasonId, creator);
    expect([v.status, v.results.length]).toEqual(['DONE', 24]);
    const file = await archived(seasonId);
    expect(file.matches).toHaveLength(24);
    const t = (await call('GET', `/api/seasons/${seasonId}/table`, creator)).body as SeasonTable;
    expect(t.champion).not.toBeNull();
    expect(t.awards.length).toBeGreaterThanOrEqual(6);
  }, 90_000);
});

describe('the tactical match center (P4-05)', () => {
  it("an owner plays over by over: calls change the over, wrong calls are refused, missed calls are the AI's", async () => {
    const { seasonId, creator, friend } = await leagueStage('Tactical');
    expect((await call('POST', `/api/seasons/${seasonId}/matches/start`, creator)).status).toBe(
      204,
    );
    let v = await until(
      seasonId,
      creator,
      (x) => x.step === 'READY' && x.me?.fixture !== null,
      60_000,
    );
    const md = v.matchday;
    const matchNo = v.me?.fixture?.matchNo as number;
    expect(
      (await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'TACTICAL' })).status,
    ).toBe(204);
    v = await until(seasonId, creator, (x) => x.step === 'PLAYING' || x.matchday !== md, 10_000);
    expect(v.step).toBe('PLAYING');
    expect(v.me?.mode).toBe('TACTICAL');
    expect(v.live.map((m) => m.matchNo)).toEqual([matchNo]);
    const live = async (cookie: string) => {
      const r = await call('GET', `/api/seasons/${seasonId}/live/${matchNo}`, cookie);
      expect(r.status).toBe(200);
      return r.body as LiveView;
    };
    let l = await live(creator);
    expect(l.window).toMatchObject({ innings: 1, over: 0 });
    expect(l.tactical).toEqual([6]);
    expect(l.me?.franchiseId).toBe(6);
    // A member watching sees the score, not anyone's options.
    expect((await live(friend as string)).me).toBeNull();
    const put = (cookie: string, body: object) =>
      call('PUT', `/api/seasons/${seasonId}/live/${matchNo}/call`, cookie, body);
    // Not his side's call, or not his match: refused.
    const wrong =
      l.me?.role === 'BAT'
        ? { innings: 1, over: 0, bowler: l.atCrease[0]?.playerId ?? 1 }
        : { innings: 1, over: 0, intent: 'ATTACK' };
    expect((await put(creator, wrong)).body.error.code).toBe('CALL_REFUSED');
    expect(
      (await put(friend as string, { innings: 1, over: 0, intent: 'ATTACK' })).body.error.code,
    ).toBe('CALL_REFUSED');
    // The first over: his call; he is the only tactical owner, so the over is played at once.
    let called: number | null = null;
    const first =
      l.me?.role === 'BAT'
        ? { innings: 1, over: 0, intent: 'ATTACK' }
        : (() => {
            const options = (l.me?.bowlers ?? []).filter((b) => b.allowed);
            called = (options.find((b) => b.playerId !== l.me?.aiBowler) ?? options[0])
              ?.playerId as number;
            return { innings: 1, over: 0, bowler: called };
          })();
    expect((await put(creator, first)).status).toBe(204);
    l = await live(creator);
    expect(l.window).toMatchObject({ innings: 1, over: 1 });
    expect(l.recent.at(-1)?.balls.length).toBeGreaterThanOrEqual(6);
    // Too late for over 1's window once it has moved on.
    expect((await put(creator, first)).body.error.code).toBe('CALL_CLOSED');
    // A bowler who bowled the last over is refused by the engine's laws.
    if (l.me?.role === 'BOWL') {
      const lastOver = (l.me.bowlers ?? []).find((b) => !b.allowed);
      expect(
        (await put(creator, { innings: 1, over: 1, bowler: lastOver?.playerId })).body.error.code,
      ).toBe('CALL_REFUSED');
    }
    // From here he makes no calls: each window ends at its deadline and the AI decides.
    v = await until(
      seasonId,
      creator,
      (x) => x.results.some((m) => m.matchNo === matchNo),
      120_000,
    );
    const done = await live(creator);
    expect(done.status).toBe('DONE');
    expect(done.window).toBeNull();
    const r = v.results.find((m) => m.matchNo === matchNo) as MatchSummary;
    const side = r.home === 6 ? 'home' : 'away';
    expect(r[`${side}Covered`]).toBe(false);
    const card = (await cards(seasonId)).find((c) => c.match_no === matchNo)?.card as MatchResult;
    expect(scorecardProblems(card)).toEqual([]);
    if (called !== null)
      expect(card.events.find((e) => e.innings === 1 && e.over === 0)?.bowler).toBe(called);
    expect(Number(card.seed)).toBe(matchSeed(seasonId, matchNo));
    // The matchday ends after the tactical match and the next one starts.
    await until(seasonId, creator, (x) => x.matchday > md || x.status === 'DONE', 20_000);
  }, 200_000);
});

describe('hand cricket', () => {
  it('the result played is the one stored, and the next matchday opens; an unsaved result is picked up', async () => {
    const { seasonId, creator } = await leagueStage('Hand', false);
    await call('POST', `/api/seasons/${seasonId}/matches/start`, creator);
    for (const how of ['pick', 'stuck'] as const) {
      const v = await until(
        seasonId,
        creator,
        (x) => x.step === 'READY' && Boolean(x.me?.fixture) && !x.me?.isReady,
        90_000,
      );
      const matchNo = v.me?.fixture?.matchNo as number;
      await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'TACTICAL' });
      const path = `/api/seasons/${seasonId}/hand/${matchNo}`;
      const hand = async () => (await call('GET', path, creator)).body as HandView;
      const row = (set: string) =>
        app.db.query(
          `UPDATE tournament.hand h SET ${set} FROM tournament.tournaments t
            WHERE t.id = h.tournament_id AND t.season_id = $1 AND h.match_no = $2`,
          [seasonId, matchNo],
        );
      let h = await hand();
      let over = { key: '', bowler: 0, last: 0 };
      // Changes during the match (docs/adr/0081): a new order, then the Impact Player.
      let [ordered, came] = [0, 0];
      let dangers = 0; // balls with my star bowler's bonus (docs/adr/0085)
      const code = (r: { body: unknown }) => (r.body as { error?: { code: string } }).error?.code;
      const team = (body: unknown) => call('POST', `${path}/team`, creator, body);
      for (let i = 0; h.status !== 'DONE'; i++) {
        // The last over's bowler is sent last, even once another is chosen for this over.
        if (h.next) {
          const n = h.next;
          const key = `${n.innings}:${n.over}`;
          if (key !== over.key)
            over = { key, bowler: 0, last: over.key.startsWith(`${n.innings}:`) ? over.bowler : 0 };
          over.bowler = n.bowler.playerId;
          if (over.last && h.innings.length === n.innings)
            expect(h.innings[n.innings - 1]?.bowling?.at(-1)?.playerId).toBe(over.last);
          const mine = h.team;
          if (mine && !ordered && mine.waiting.length > 3 && n.legalInOver === 3) {
            const ids = mine.waiting.map((p) => p.playerId);
            ordered = ids.at(-1) as number;
            expect((await team({ order: [ordered] })).status).toBe(204);
            h = await hand();
            expect(h.team?.waiting.map((p) => p.playerId)).toEqual([ordered, ...ids.slice(0, -1)]);
            // Not a batter still to come; and no swap in mid-over.
            expect(code(await team({ order: [999_999] }))).toBe('HAND_REFUSED');
            if (!h.team?.impact.options.length)
              expect(code(await team({ impact: { in: 1, out: 2 } }))).toBe('HAND_REFUSED');
            continue;
          }
          const o = mine?.impact.options[0];
          if (o && !came && n.over === 4) {
            const out = o.outs.at(-1)?.playerId as number;
            came = o.in.playerId;
            expect((await team({ impact: { in: came, out } })).status).toBe(204);
            h = await hand();
            expect(h.team?.impact.used).toMatchObject({ in: { playerId: came } });
            expect(code(await team({ impact: { in: came, out } }))).toBe('HAND_REFUSED');
            continue;
          }
          const other = n.bowlerOptions.find((o) => o.playerId !== n.bowler.playerId);
          if (h.myTurn === 'BOWL' && other && n.over === 2 && !n.bowlerCalled) {
            await call('POST', `${path}/bowler`, creator, { bowler: other.playerId });
            h = await hand();
            expect(h.next?.bowler.playerId).toBe(other.playerId);
            continue;
          }
        }
        if (i > 900) throw new Error('the match did not finish');
        if (h.myTurn === 'CALL') await call('POST', `${path}/toss`, creator, { call: 'HEADS' });
        else if (h.myTurn === 'CHOOSE')
          await call('POST', `${path}/toss`, creator, { choseTo: 'BAT' });
        else {
          const allowed = h.next?.allowed ?? [];
          const pick = allowed[i % allowed.length];
          const danger = h.next?.danger === true;
          if (!danger)
            expect(
              code(
                await call('POST', `${path}/pick`, creator, { ball: h.ball, pick, danger: true }),
              ),
            ).toBe('HAND_REFUSED');
          // Against a bot there is no clock: a late look costs nothing.
          if (i % 10 === 5) {
            await row("deadline = now() - interval '1 second'");
            const same = await hand();
            expect([same.ball, same.deadline]).toEqual([h.ball, null]);
          }
          const r = await call('POST', `${path}/pick`, creator, { ball: h.ball, pick, danger });
          expect(r.status).toBe(204);
          if (danger) {
            dangers++;
            const bowler = h.next?.bowler.playerId;
            const now = await hand();
            expect(now.lastBall?.danger).toBe(true);
            expect(now.stars.find((x) => x.playerId === bowler)?.used).toBe(true);
          }
        }
        h = await hand();
      }
      if (how === 'stuck') {
        // As left by the version before this fix: over, but the result was never stored.
        const t = `(SELECT id FROM tournament.tournaments WHERE season_id = $1)`;
        for (const table of ['results', 'player_lines'])
          await app.db.query(
            `DELETE FROM tournament.${table} WHERE tournament_id = ${t} AND match_no = $2`,
            [seasonId, matchNo],
          );
        await app.db.query(
          `UPDATE tournament.live SET status = 'LIVE', innings = 1, over = 3, batting = 6, fielding = 1,
                  deadline = now() WHERE tournament_id = ${t} AND match_no = $2`,
          [seasonId, matchNo],
        );
        await app.db.query(
          `UPDATE tournament.stage SET status = 'RUNNING', matchday = $2, step = 'PLAYING',
                  deadline = now() + interval '1 hour' WHERE tournament_id = ${t}`,
          [seasonId, v.matchday],
        );
        await advance({ db: app.db, events: app.roomEvents, boss: app.boss }, seasonId);
      }
      const after = await until(seasonId, creator, (x) => x.matchday > v.matchday, 5_000);
      const r = after.results.find((x) => x.matchNo === matchNo) as MatchSummary;
      for (const inn of h.innings) {
        const side = inn.franchiseId === r.home ? r.homeScore : r.awayScore;
        expect(side).toEqual({ runs: inn.runs, wickets: inn.wickets, balls: inn.legalBalls });
      }
      expect([r.homeCovered, r.awayCovered]).toEqual([false, false]);
      expect([ordered, came].every(Boolean)).toBe(true);
      const card = (await call('GET', `/api/seasons/${seasonId}/scorecard/${matchNo}`, creator))
        .body as Scorecard;
      // Three dear players a side at least; every danger ball of mine is on the scorecard.
      expect(h.stars.filter((x) => x.kind === 'PRICE')).toHaveLength(6);
      const used = (card.bonuses ?? []).filter((b) => b.kind === 'DANGER');
      expect(used.length).toBeGreaterThanOrEqual(dangers);
      expect(card.impact.map((x) => x.in.playerId)).toContain(came);
    }
  }, 170_000);

  it('a match being played is not overwritten by the simulator, however long it takes', async () => {
    const { seasonId, creator } = await leagueStage('Slow hand', false);
    await call('POST', `/api/seasons/${seasonId}/matches/start`, creator);
    const v = await until(
      seasonId,
      creator,
      (x) => x.step === 'READY' && Boolean(x.me?.fixture),
      60_000,
    );
    const matchNo = v.me?.fixture?.matchNo as number;
    await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'TACTICAL' });
    await call('GET', `/api/seasons/${seasonId}/hand/${matchNo}`, creator);
    await app.db.query(
      `UPDATE tournament.stage SET deadline = now() - interval '1 second'
        WHERE tournament_id = (SELECT id FROM tournament.tournaments WHERE season_id = $1)`,
      [seasonId],
    );
    const d = { db: app.db, events: app.roomEvents, boss: app.boss };
    await advance(d, seasonId);
    let now = await view(seasonId, creator);
    expect([now.matchday, now.step]).toEqual([v.matchday, 'PLAYING']);
    // Left alone for five minutes: the simulator finishes it, so the league never stalls.
    await app.db.query(
      `UPDATE tournament.hand SET deadline = now() - interval '6 minutes'
        WHERE tournament_id = (SELECT id FROM tournament.tournaments WHERE season_id = $1)`,
      [seasonId],
    );
    await advance(d, seasonId);
    now = await view(seasonId, creator);
    expect(now.matchday).toBeGreaterThan(v.matchday);
  }, 90_000);

  /** What an owner sends when it is his turn in a 3D match. */
  const sends = (v: TimedView, n: number) => ({
    ball: v.played.length,
    ...(v.myTurn === 'BOWL'
      ? {
          bowl: {
            kind: 'SPIN',
            length: 'GOOD',
            at: { x: 5, len: 540 + (n % 3) * 60 },
            kph: 84,
            much: 100,
          },
        }
      : {}),
    ...(v.myTurn === 'BAT'
      ? { bat: { shot: 'BIG', way: 'RIGHT', deltaMs: ((n * 41) % 200) - 100, aim: (n * 13) % 90 } }
      : {}),
    ...(v.myTurn === 'NEXT'
      ? { comes: v.sides.find((x) => x.franchiseId === v.myFranchise)?.bat.at(-1)?.id }
      : {}),
    review: n % 2 === 0,
  });

  it('a match in 3D counts: 5 overs a side, in the results, the table and the records', async () => {
    const { seasonId, creator } = await leagueStage('Three D', false);
    await call('POST', `/api/seasons/${seasonId}/matches/start`, creator);
    const v = await until(
      seasonId,
      creator,
      (x) => x.step === 'READY' && Boolean(x.me?.fixture),
      60_000,
    );
    const matchNo = v.me?.fixture?.matchNo as number;
    await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'THREED' });
    const now = await view(seasonId, creator);
    expect(now.me?.mode).toBe('THREED');
    expect(now.live).toMatchObject([{ matchNo, game: 'THREED' }]);
    const path = `/api/seasons/${seasonId}/timed/${matchNo}`;
    const see = async () => {
      const r = await call('GET', path, creator);
      expect(r.status).toBe(200);
      return TimedViewSchema.parse(r.body);
    };
    let t = await see();
    expect(t.sides.every((x) => x.bat.length === 11 && x.bowl.length >= 5)).toBe(true);
    // The substitutes of the matchday's list, for the Impact Player; and nobody knows the coin yet.
    expect(t.sides.some((x) => (x.subs?.length ?? 0) > 0)).toBe(true);
    expect([t.myTurn, t.toss.coin, t.seed]).toEqual(['CALL', null, 0]);
    // Paused, and on again.
    const stop = (paused: boolean) => call('POST', `${path}/pause`, creator, { paused });
    expect((await stop(true)).status).toBe(204);
    t = await see();
    expect(t.pause?.by).toBe(t.myFranchise);
    expect((await stop(false)).status).toBe(204);
    t = await see();
    expect(t.pause).toBeNull();
    for (let n = 0; t.status !== 'DONE'; n++) {
      if (n > 300) throw new Error('never over');
      const r =
        t.myTurn === 'CALL' || t.myTurn === 'TOSS'
          ? await call(
              'POST',
              `${path}/toss`,
              creator,
              t.myTurn === 'CALL' ? { call: 'HEADS' } : { choseTo: 'BAT' },
            )
          : await call('POST', `${path}/move`, creator, sends(t, n));
      expect(r.status).toBe(204);
      // The same ball again: refused, and nothing is played twice.
      if (n === 4)
        expect((await call('POST', `${path}/move`, creator, sends(t, n))).body).toMatchObject({
          error: { code: 'HAND_CLOSED' },
        });
      t = await see();
    }
    const after = await until(seasonId, creator, (x) => x.matchday > v.matchday, 5_000);
    const r = after.results.find((x) => x.matchNo === matchNo) as MatchSummary;
    expect([r.overs, r.winner]).toEqual([5, t.winner]);
    expect([r.homeCovered, r.awayCovered]).toEqual([false, false]);
    for (const other of after.results.filter((x) => x.matchNo !== matchNo))
      expect(other.overs).toBeUndefined();
    const card = (await cards(seasonId)).find((c) => c.match_no === matchNo)?.card as MatchResult;
    expect(scorecardProblems(card)).toEqual([]);
    const sheet = await call('GET', `/api/seasons/${seasonId}/scorecard/${matchNo}`, creator);
    expect(sheet.status).toBe(200);
    const table = (await call('GET', `/api/seasons/${seasonId}/table`, creator)).body as {
      tables: { A: { franchiseId: number; played: number }[]; B: { franchiseId: number }[] };
    };
    expect([...table.tables.A, ...table.tables.B]).toHaveLength(10);
  }, 120_000);

  it('a 3D match left alone is finished by the computer, from where it stands', async () => {
    const { seasonId, creator } = await leagueStage('Left 3D', false);
    await call('POST', `/api/seasons/${seasonId}/matches/start`, creator);
    const v = await until(
      seasonId,
      creator,
      (x) => x.step === 'READY' && Boolean(x.me?.fixture),
      60_000,
    );
    const matchNo = v.me?.fixture?.matchNo as number;
    await call('POST', `/api/seasons/${seasonId}/ready`, creator, { mode: 'THREED' });
    const d = { db: app.db, events: app.roomEvents, boss: app.boss };
    await app.db.query(
      `UPDATE tournament.stage SET deadline = now() - interval '1 second'
        WHERE tournament_id = (SELECT id FROM tournament.tournaments WHERE season_id = $1)`,
      [seasonId],
    );
    await advance(d, seasonId);
    expect((await view(seasonId, creator)).matchday).toBe(v.matchday);
    await app.db.query(
      `UPDATE tournament.timed SET touched_at = now() - interval '6 minutes'
        WHERE tournament_id = (SELECT id FROM tournament.tournaments WHERE season_id = $1)`,
      [seasonId],
    );
    await advance(d, seasonId);
    const now = await view(seasonId, creator);
    expect(now.matchday).toBeGreaterThan(v.matchday);
    expect(now.results.find((x) => x.matchNo === matchNo)?.overs).toBe(5);
  }, 90_000);

  /** A match between two owners, both in it: the creator (6) and a friend with his first opponent. */
  async function twoOwners(
    label: string,
    friendMode: 'TACTICAL' | 'QUICK' | 'THREED' = 'TACTICAL',
    myMode: 'TACTICAL' | 'THREED' = 'TACTICAL',
  ) {
    const { leagueId, seasonId, creator } = await leagueStage(label, false);
    await call('POST', `/api/seasons/${seasonId}/matches/start`, creator);
    const v = await until(
      seasonId,
      creator,
      (x) => x.step === 'READY' && Boolean(x.me?.fixture),
      60_000,
    );
    const matchNo = v.me?.fixture?.matchNo as number;
    const rival = v.me?.fixture?.opponent as number;
    const friend = await member(`${label} Rival`);
    const { roomCode } = (await call('GET', `/api/leagues/${leagueId}`, creator)).body as {
      roomCode: string;
    };
    const joined = await call('POST', '/api/leagues/join', friend, {
      roomCode,
      password: 'room password',
      franchiseId: rival,
    });
    expect(joined.status).toBe(200);
    for (const [who, mode] of [
      [friend, friendMode],
      [creator, myMode],
    ] as const)
      expect((await call('POST', `/api/seasons/${seasonId}/ready`, who, { mode })).status).toBe(
        204,
      );
    const path = `/api/seasons/${seasonId}/hand/${matchNo}`;
    const see = async (who: string) => (await call('GET', path, who)).body as HandView;
    const expire = () =>
      app.db.query(
        `UPDATE tournament.hand SET deadline = now() - interval '1 second'
          WHERE match_no = $2 AND tournament_id = (SELECT id FROM tournament.tournaments WHERE season_id = $1)`,
        [seasonId, matchNo],
      );
    return { seasonId, matchNo, rival, creator, friend, path, see, expire, matchday: v.matchday };
  }

  it('two owners play each other in 3D when both choose it, each his own half of every ball', async () => {
    const m = await twoOwners('Both 3D', 'THREED', 'THREED');
    const path = `/api/seasons/${m.seasonId}/timed/${m.matchNo}`;
    const see = async (who: string) => TimedViewSchema.parse((await call('GET', path, who)).body);
    let v = await see(m.creator);
    expect(v.humans).toHaveLength(2);
    for (let n = 0; v.status !== 'DONE'; n++) {
      if (n > 500) throw new Error('never over');
      const [a, b] = [await see(m.creator), await see(m.friend)];
      expect([a.myTurn, b.myTurn].filter(Boolean)).toHaveLength(1);
      const [who, his] = a.myTurn ? [m.creator, a] : [m.friend, b];
      const r =
        his.myTurn === 'CALL' || his.myTurn === 'TOSS'
          ? await call(
              'POST',
              `${path}/toss`,
              who,
              his.myTurn === 'CALL' ? { call: 'TAILS' } : { choseTo: 'BOWL' },
            )
          : await call('POST', `${path}/move`, who, sends(his, n));
      expect(r.status).toBe(204);
      v = await see(m.creator);
    }
    const after = await until(m.seasonId, m.creator, (x) => x.matchday > m.matchday, 5_000);
    expect(after.results.find((x) => x.matchNo === m.matchNo)).toMatchObject({
      overs: 5,
      winner: v.winner,
    });
  }, 120_000);

  it('two owners who chose differently play hand cricket', async () => {
    const m = await twoOwners('Mixed', 'THREED', 'TACTICAL');
    expect((await view(m.seasonId, m.creator)).live[0]?.game).toBeUndefined();
    expect((await m.see(m.friend)).status).toBe('TOSS_CALL');
    const r = await call('GET', `/api/seasons/${m.seasonId}/timed/${m.matchNo}`, m.creator);
    expect(r.status).toBe(404);
  }, 90_000);

  it('two owners: picks at the same moment both count, picks stay hidden, and only fair picks are taken', async () => {
    const m = await twoOwners('Pair');
    const both = [m.creator, m.friend];
    // Both open the match at the same moment: one toss.
    await Promise.all(both.map(m.see));
    let views = await Promise.all(both.map(m.see));
    expect(views.filter((v) => v.myTurn === 'CALL')).toHaveLength(1);
    let refused = 0;
    for (let i = 0; views[0]?.status !== 'DONE'; i++) {
      if (i > 700) throw new Error('the match did not finish');
      const [a, b] = views as [HandView, HandView];
      expect(a.ball).toBe(b.ball);
      const caller = both[a.myTurn === 'CALL' || a.myTurn === 'CHOOSE' ? 0 : 1] as string;
      if (a.status === 'TOSS_CALL') await call('POST', `${m.path}/toss`, caller, { call: 'TAILS' });
      else if (a.status === 'TOSS_CHOICE')
        await call('POST', `${m.path}/toss`, caller, { choseTo: 'BOWL' });
      else {
        const pickOf = (v: HandView, k: number) => v.next?.allowed[(i + k) % v.next.allowed.length];
        if (i % 9 === 0) {
          const five = await call('POST', `${m.path}/pick`, m.creator, { ball: a.ball, pick: 5 });
          expect(five.body.error.code).toBe('HAND_REFUSED');
          refused++;
          await call('POST', `${m.path}/pick`, m.creator, { ball: a.ball, pick: pickOf(a, 0) });
          const other = await m.see(m.friend);
          expect(other.myPick).toBeNull(); // his own pick, none yet: mine is not shown
          expect(other.ball).toBe(a.ball);
          await call('POST', `${m.path}/pick`, m.friend, { ball: a.ball, pick: pickOf(b, i % 3) });
        } else {
          const sent = await Promise.all([
            call('POST', `${m.path}/pick`, m.creator, { ball: a.ball, pick: pickOf(a, 0) }),
            call('POST', `${m.path}/pick`, m.friend, { ball: a.ball, pick: pickOf(b, i % 3) }),
          ]);
          expect(sent.map((r) => r.status)).toEqual([204, 204]);
        }
        expect((await m.see(m.creator)).ball).toBe(a.ball + 1);
      }
      views = await Promise.all(both.map(m.see));
    }
    expect(refused).toBeGreaterThan(0);
    const after = await until(m.seasonId, m.creator, (x) => x.matchday > m.matchday, 5_000);
    const r = after.results.find((x) => x.matchNo === m.matchNo) as MatchSummary;
    for (const inn of views[0]?.innings ?? []) {
      const side = inn.franchiseId === r.home ? r.homeScore : r.awayScore;
      expect(side).toEqual({ runs: inn.runs, wickets: inn.wickets, balls: inn.legalBalls });
    }
    expect([r.homeCovered, r.awayCovered]).toEqual([false, false]);
  }, 170_000);

  it('two owners: when one stops answering, the computer takes over after two balls, until he is back', async () => {
    const m = await twoOwners('Gone');
    let v = await m.see(m.creator);
    expect(v.deadline).not.toBeNull();
    for (let i = 0; v.status !== 'PLAYING'; i++) {
      if (i > 4) throw new Error('the toss did not finish');
      await m.expire();
      v = await m.see(m.creator);
    }
    const pick = (who: string, x: HandView, k = 0) =>
      call('POST', `${m.path}/pick`, who, { ball: x.ball, pick: x.next?.allowed[k] });
    // Two balls missed: each waits for the clock, and two looks at the same moment play one ball.
    for (const ball of [0, 1]) {
      await pick(m.creator, v);
      expect((await m.see(m.creator)).ball).toBe(ball);
      await m.expire();
      await Promise.all([m.see(m.creator), m.see(m.creator)]);
      v = await m.see(m.creator);
      expect(v.ball).toBe(ball + 1);
      expect(v.computerFor).toEqual(ball === 0 ? undefined : [m.rival]);
    }
    // From now on my pick plays the ball at once.
    await pick(m.creator, v);
    v = await m.see(m.creator);
    expect(v.ball).toBe(3);
    // He comes back a moment late: that ball stands, the next one is his.
    const late = await call('POST', `${m.path}/pick`, m.friend, { ball: 2, pick: 1 });
    expect(late.status).toBe(204);
    v = await m.see(m.creator);
    expect([v.ball, v.computerFor]).toEqual([3, undefined]);
    await pick(m.creator, v);
    expect((await m.see(m.creator)).ball).toBe(3); // waiting for him again
    expect((await pick(m.friend, await m.see(m.friend))).status).toBe(204);
    v = await m.see(m.creator);
    expect(v.ball).toBe(4);
    // A late pick from an owner who is not away is still refused.
    const old = await call('POST', `${m.path}/pick`, m.friend, { ball: 3, pick: 1 });
    expect(old.body.error.code).toBe('HAND_CLOSED');
    // He leaves for good: only the clock's two balls, then my picks alone finish the match.
    let waits = 0;
    for (let i = 0; v.status !== 'DONE'; i++) {
      if (i > 700) throw new Error('the match did not finish');
      const { ball } = v;
      await pick(m.creator, v, i % 3);
      v = await m.see(m.creator);
      if (v.ball === ball) {
        waits++;
        await m.expire();
        v = await m.see(m.creator);
      }
    }
    expect(waits).toBe(2);
    const best = v.playerOfMatch;
    expect(best).toBeDefined();
    await until(m.seasonId, m.creator, (x) => x.matchday > m.matchday, 5_000);
    const card = (await call('GET', `/api/seasons/${m.seasonId}/scorecard/${m.matchNo}`, m.creator))
      .body as { playerOfMatch?: unknown };
    expect(card.playerOfMatch).toEqual(best);
  }, 170_000);

  it('a friend who chose a quick simulation is played by the server, and cannot pick', async () => {
    const m = await twoOwners('Quick', 'QUICK');
    let v = await m.see(m.creator);
    expect([v.myTurn, v.deadline]).toEqual(['CALL', null]);
    await call('POST', `${m.path}/toss`, m.creator, { call: 'HEADS' });
    v = await m.see(m.creator);
    if (v.myTurn === 'CHOOSE') await call('POST', `${m.path}/toss`, m.creator, { choseTo: 'BAT' });
    v = await m.see(m.creator);
    expect((await m.see(m.friend)).myTurn).toBeNull();
    const no = await call('POST', `${m.path}/pick`, m.friend, { ball: 0, pick: 1 });
    expect(no.body.error.code).toBe('HAND_REFUSED');
    await call('POST', `${m.path}/pick`, m.creator, { ball: 0, pick: 1 });
    expect((await m.see(m.creator)).ball).toBe(1);
  }, 90_000);
});
