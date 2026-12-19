// The season rollover (ROADMAP P2-01 "done when": season 2 starts from season 1 squads with the
// right purses). README "Leagues, seasons and history": the next season gets its kind from
// seasonKind, its purse from seasonPurse and a frozen copy of the rules, then retention opens.
// Owner decision (18 December 2026): until matches exist (Phase 4), the creator may end a season
// in the league stage without matches. Season 1 squads below are real players from players.csv at
// their real base prices, as if bought at base.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient, openSocket } from './support/client';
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
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' };
  });
/** Legal season 1 squads: 18 real players each, at most 8 of them overseas (README limits). */
const squads: (typeof players)[] = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => {
    const os = overseas.slice(f * 6, f * 6 + 6); // 6 overseas each
    return [...os, ...home.slice(f * (18 - os.length), (f + 1) * (18 - os.length))];
  });
})();

/** A league whose season 1 auction is over: 18 real players per franchise at base price. */
async function afterSeasonOne(label: string) {
  const creator = await member(`${label} Creator`);
  const made = await call('POST', '/api/leagues', creator, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: 6,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  const friend = await member(`${label} Friend`);
  await call('POST', '/api/leagues/join', friend, {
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
  return { leagueId, creator, friend };
}

describe('simulating the rest of a season (P4-07)', () => {
  it('the creator has every match still to play simulated; the season is archived with its champion', async () => {
    const l = await afterSeasonOne('End');
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.friend)).body.error.code,
    ).toBe('NOT_CREATOR');
    const s = await openSocket(app.url.replace('http', 'ws'), l.creator);
    const seat = await call('POST', `/api/leagues/${l.leagueId}/seat`, l.creator);
    s.send('room.enter', { seatToken: seat.body.seatToken });
    await s.nextOf('room.state');
    const r = await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.creator);
    expect(r.status).toBe(204);
    const phases: string[] = [];
    while (!phases.includes('ARCHIVED'))
      phases.push(((await s.nextOf('season.phase')).payload as { phase: string }).phase);
    expect(phases).toEqual(['PLAYOFFS', 'COMPLETE', 'ARCHIVED']);
    s.ws.close();
    const row = await app.db.query<{ status: string; done: boolean; early: string | null }>(
      `SELECT status, completed_at IS NOT NULL AS done, ruleset->>'endedWithoutMatches' AS early
         FROM league.seasons WHERE league_id = $1 AND season_no = 1`,
      [l.leagueId],
    );
    expect(row.rows).toEqual([{ status: 'ARCHIVED', done: true, early: null }]);
    const played = await app.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM tournament.fixtures f JOIN tournament.tournaments t ON t.id = f.tournament_id
         JOIN league.seasons s ON s.id = t.season_id WHERE s.league_id = $1 AND f.status = 'PLAYED'`,
      [l.leagueId],
    );
    expect(played.rows[0]?.n).toBe(24);
    const awards = await app.db.query<{ award: string }>(
      `SELECT DISTINCT a.award FROM league.season_awards a JOIN league.seasons s ON s.id = a.season_id
        WHERE s.league_id = $1 ORDER BY a.award`,
      [l.leagueId],
    );
    expect(awards.rows.map((x) => x.award)).toEqual([
      'CHAMPION',
      'MOST_SIXES',
      'MVP',
      'ORANGE_CAP',
      'PURPLE_CAP',
      'RUNNER_UP',
    ]);
    // Once only: the season is over.
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.creator)).body.error.code,
    ).toBe('SEASON_NOT_OVER');
    // The old "End season without matches" is gone (P4-07).
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons/end-early`, l.creator)).status,
    ).toBe(404);
  }, 60_000);

  it('a season still in its auction (or set-up) cannot be finished', async () => {
    const creator = await member('Early Creator');
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Early league',
      password: 'room password',
      franchiseId: 1,
    });
    const id = made.body.leagueId as string;
    expect((await call('POST', `/api/leagues/${id}/seasons/finish`, creator)).body.error.code).toBe(
      'SEASON_NOT_OVER',
    );
    expect((await call('POST', `/api/leagues/${id}/seasons`, creator)).body.error.code).toBe(
      'SEASON_NOT_OVER',
    );
  });
});

describe('starting the next season (P2-01 "done when")', () => {
  it('season 2 starts from season 1 squads, with ₹125 Cr purses, a frozen ruleset, in retention', async () => {
    const l = await afterSeasonOne('Next');
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator)).body.error.code,
    ).toBe('SEASON_NOT_OVER'); // season 1 must be over first
    await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.creator);
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.friend)).body.error.code,
    ).toBe('NOT_CREATOR');

    const s = await openSocket(app.url.replace('http', 'ws'), l.friend);
    const seat = await call('POST', `/api/leagues/${l.leagueId}/seat`, l.friend);
    s.send('room.enter', { seatToken: seat.body.seatToken });
    await s.nextOf('room.state');
    const started = await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator);
    expect(started.status).toBe(201);
    expect(started.body).toEqual({ seasonNo: 2, kind: 'MINI', purse: 12500, phase: 'RETENTION' });

    // Everyone in the room is told, with the new purses: the full ₹125 Cr (season 1 prices are
    // not charged again; retained prices come off when retention closes).
    const phase = await s.nextOf('season.phase');
    expect(phase.payload).toMatchObject({ seasonNo: 2, phase: 'RETENTION' });
    const franchises = phase.payload.franchises as {
      franchiseId: number;
      purse: number;
      squadSize: number;
    }[];
    expect(franchises.map((f) => [f.purse, f.squadSize])).toEqual(Array(10).fill([12500, 18]));
    s.ws.close();

    // A fresh look at the room says the same: season 1 squads, season 2 purses.
    const again = await openSocket(app.url.replace('http', 'ws'), l.creator);
    const seat2 = await call('POST', `/api/leagues/${l.leagueId}/seat`, l.creator);
    again.send('room.enter', { seatToken: seat2.body.seatToken });
    const state = (await again.nextOf('room.state')).payload as {
      seasonNo: number;
      phase: string;
      franchises: { purse: number; squadSize: number }[];
      lot: null;
    };
    expect([state.seasonNo, state.phase, state.lot]).toEqual([2, 'RETENTION', null]);
    expect(state.franchises.every((f) => f.purse === 12500 && f.squadSize === 18)).toBe(true);
    again.ws.close();
    const squads = await call('GET', `/api/leagues/${l.leagueId}/squads`, l.friend);
    expect(squads.body.seasonNo).toBe(2);
    expect(
      squads.body.franchises.find((f: { franchiseId: number }) => f.franchiseId === 2).players,
    ).toHaveLength(18);

    // The frozen ruleset is the league's settings at this moment.
    const season = await app.db.query<{ ruleset: Record<string, unknown> }>(
      'SELECT ruleset FROM league.seasons WHERE league_id = $1 AND season_no = 2',
      [l.leagueId],
    );
    expect(season.rows[0]?.ruleset).toMatchObject({
      kind: 'MINI',
      purse: 12500,
      megaEvery: 3,
      miniMaxRetentions: 5,
      rtmInMini: true,
      retentionMinutes: 10,
      retentionDefault: 'AUTO_TOP',
      purseBase: 12000,
      purseGrowth: 500,
      bidTimerSeconds: 10,
      minSquad: 18,
      maxSquad: 25,
      maxOverseas: 8,
      minBasePrice: 30,
    });
    expect((await call('GET', `/api/leagues/${l.leagueId}`, l.creator)).body).toMatchObject({
      seasonNo: 2,
      phase: 'RETENTION',
      seasonKind: 'MINI',
    });
    // Not twice: season 2 is not over.
    expect(
      (await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator)).body.error.code,
    ).toBe('SEASON_NOT_OVER');
  });

  it('two presses at once make one season', async () => {
    const l = await afterSeasonOne('Twice');
    await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.creator);
    const both = await Promise.all(
      [1, 2].map(() => call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator)),
    );
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const count = await app.db.query(
      'SELECT count(*)::int AS n FROM league.seasons WHERE league_id = $1',
      [l.leagueId],
    );
    expect(count.rows[0]).toEqual({ n: 2 });
  });

  it('kinds and purses follow the cycle: 2 MINI ₹125 Cr, 3 MINI ₹130 Cr, 4 MEGA ₹135 Cr', async () => {
    const l = await afterSeasonOne('Cycle');
    const got: unknown[] = [];
    for (let season = 2; season <= 4; season++) {
      await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.creator);
      const r = await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator);
      got.push([r.body.seasonNo, r.body.kind, r.body.purse]);
      // Until retention and the auction exist for later seasons, move straight to the league stage.
      await app.db.query(
        `UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1 AND season_no = $2`,
        [l.leagueId, season],
      );
    }
    expect(got).toEqual([
      [2, 'MINI', 12500],
      [3, 'MINI', 13000],
      [4, 'MEGA', 13500],
    ]);
  });
});
