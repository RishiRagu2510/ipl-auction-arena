// The auction pool of later seasons (ROADMAP P2-05 "done when": nobody under contract is ever in
// the pool). Owner decisions 19 Dec 2026 (docs/adr/0034): new entrants come from the admin players
// import; any active, visible, non-reserve catalog player not under contract is offered; the
// creator starts the auction with a button once retention has closed. Season 1 squads are real
// players from players.csv at their real base prices, at most 8 overseas each.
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

/** Season 1 over (18 real players per franchise at base), then season 2 started: retention open. */
async function seasonTwo(label: string, setup?: (leagueId: string) => Promise<void>) {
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
  await setup?.(leagueId);
  await call('POST', `/api/leagues/${leagueId}/seasons/end-early`, creator);
  const s = await openSocket(app.url.replace('http', 'ws'), friend);
  const seat = await call('POST', `/api/leagues/${leagueId}/seat`, friend);
  s.send('room.enter', { seatToken: seat.body.seatToken });
  await s.nextOf('room.state');
  const started = await call('POST', `/api/leagues/${leagueId}/seasons`, creator);
  expect(started.status).toBe(201);
  const seasonId = (await call('GET', `/api/leagues/${leagueId}`, creator)).body.seasonId as string;
  return { leagueId, seasonId, creator, friend, socket: s };
}

const put = (cookie: string, seasonId: string, playerIds: number[]) =>
  call('PUT', `/api/seasons/${seasonId}/retention`, cookie, { playerIds });
const enter = async (cookie: string, leagueId: string) => {
  const s = await openSocket(app.url.replace('http', 'ws'), cookie);
  const seat = await call('POST', `/api/leagues/${leagueId}/seat`, cookie);
  s.send('room.enter', { seatToken: seat.body.seatToken });
  await s.nextOf('room.state');
  return s;
};

describe('the season 2 pool', () => {
  it('offers released, earlier unsold and newly imported players; never a kept, retired or hidden one', async () => {
    // Players nobody owns after season 1 (real records): one retired, one hidden by an admin, one
    // added later by the admin import (not on the 2027 list), and the rest went unsold.
    const owned = new Set(squads.flat().map((p) => p.id));
    const free = players.filter((p) => !owned.has(p.id));
    const [retired, hidden, entrant] = free.map((p) => p.id) as [number, number, number];
    const l = await seasonTwo('Pool', async () => {
      await app.db.query('UPDATE catalog.players SET is_active = false WHERE id = $1', [retired]);
      await app.db.query('UPDATE catalog.players SET hidden = true WHERE id = $1', [hidden]);
      await app.db.query('UPDATE catalog.players SET in_2027_pool = false WHERE id = $1', [
        entrant,
      ]);
    });
    const creatorSocket = await enter(l.creator, l.leagueId);
    // The auction waits for the retention window to close.
    creatorSocket.send('auction.start', {});
    expect((await creatorSocket.nextOf('error')).payload.code).toBe('FORBIDDEN');

    // Both owners opted in to usage analytics (P2-07).
    for (const c of [l.friend, l.creator])
      expect((await call('PUT', '/api/me/analytics-consent', c, { consent: true })).status).toBe(
        200,
      );
    const kept = (squads[1] ?? []).slice(0, 3).map((p) => p.id);
    expect((await put(l.friend, l.seasonId, kept)).status).toBe(200);
    expect((await put(l.creator, l.seasonId, [])).status).toBe(200);
    await l.socket.nextOf('retention.revealed');

    // Only the creator starts it.
    l.socket.send('auction.start', {});
    expect((await l.socket.nextOf('error')).payload.code).toBe('NOT_CREATOR');
    creatorSocket.send('auction.start', {});
    const phase = await l.socket.nextOf('season.phase');
    expect(phase.payload).toMatchObject({ seasonNo: 2, phase: 'AUCTION' });
    const usage = (
      await app.db.query<{ event: string; props: object }>(
        `SELECT event, props FROM identity.analytics_events
          WHERE event IN ('RETENTION_SUBMITTED', 'AUCTION_STARTED') ORDER BY id`,
      )
    ).rows;
    expect(usage).toEqual([
      { event: 'RETENTION_SUBMITTED', props: { seasonNo: 2, kept: 3 } },
      { event: 'RETENTION_SUBMITTED', props: { seasonNo: 2, kept: 0 } },
      { event: 'AUCTION_STARTED', props: { seasonNo: 2, kind: 'MINI' } },
    ]);

    const lots = (
      await app.db.query<{ player_id: string }>(
        `SELECT l.player_id FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id
          WHERE r.season_id = $1`,
        [l.seasonId],
      )
    ).rows.map((r) => Number(r.player_id));
    const underContract = new Set(
      (
        await app.db.query<{ player_id: string }>(
          'SELECT player_id FROM league.contracts WHERE league_id = $1 AND to_season IS NULL',
          [l.leagueId],
        )
      ).rows.map((r) => Number(r.player_id)),
    );
    // Done when: nobody under contract is in the pool.
    expect(underContract.size).toBeGreaterThanOrEqual(3);
    for (const id of kept) expect(underContract.has(id)).toBe(true);
    expect(lots.filter((id) => underContract.has(id))).toEqual([]);
    // Released players (the friend's 15 not kept), earlier unsold and the new entrant are offered.
    for (const p of (squads[1] ?? []).slice(3)) expect(lots).toContain(p.id);
    expect(lots).toContain(entrant);
    expect(lots).not.toContain(retired);
    expect(lots).not.toContain(hidden);
    // Exactly the eligible catalog: active, visible, not reserve, not under contract.
    const eligible = (
      await app.db.query<{ id: string }>(
        'SELECT id FROM catalog.players WHERE is_active AND NOT hidden AND NOT is_reserve',
      )
    ).rows
      .map((r) => Number(r.id))
      .filter((id) => !underContract.has(id));
    expect([...lots].sort((a, b) => a - b)).toEqual(eligible.sort((a, b) => a - b));
    expect(new Set(lots).size).toBe(lots.length);

    // The season keeps its frozen rules and gains the seed.
    const season = (
      await app.db.query<{ status: string; ruleset: Record<string, unknown> }>(
        'SELECT status, ruleset FROM league.seasons WHERE id = $1',
        [l.seasonId],
      )
    ).rows[0];
    expect(season?.status).toBe('AUCTION');
    expect(season?.ruleset).toMatchObject({ kind: 'MINI', purse: 12500, rtmInMini: true });
    expect(typeof season?.ruleset.seed).toBe('number');

    // The live auction has the RTM cards (5 minus 3 kept) and knows who released whom.
    const fr = await app.valkey.hgetall(`${env.VALKEY_PREFIX}:auc:${l.leagueId}:fr`);
    expect(fr['cards:2']).toBe('2');
    expect(fr[`rel:${(squads[1] ?? [])[5]?.id}`]).toBe('2');
    expect(fr[`rel:${kept[0]}`]).toBeUndefined();
    // Purses: the season purse less the kept players' prices.
    const keptCost = (squads[1] ?? []).slice(0, 3).reduce((t, p) => t + p.base, 0);
    expect(Number(fr['purse:2'])).toBe(12500 - keptCost);
    expect(fr['squad:2']).toBe('3');
    // A second start changes nothing.
    creatorSocket.send('auction.start', {});
    await new Promise((r) => setTimeout(r, 300));
    const again = await app.db.query(
      'SELECT count(*)::int AS n FROM auction.rooms WHERE season_id = $1',
      [l.seasonId],
    );
    expect(again.rows[0]).toEqual({ n: 1 });
    creatorSocket.ws.close();
    l.socket.ws.close();
  });
});
