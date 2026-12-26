// League history (ROADMAP P3-02): squads by season, who bought whom and at what price, retention
// and RTM prices; members only (docs/adr/0038). Season 1 squads are real players from players.csv
// at their real base prices; season 2's auction results are written to its lots directly (the
// auction itself is tested elsewhere).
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
  await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator);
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

const history = (cookie: string, leagueId: string, seasonNo?: number) =>
  call('GET', `/api/leagues/${leagueId}/history${seasonNo ? `/${seasonNo}` : ''}`, cookie);
const byId = new Map(players.map((p) => [p.id, p]));

describe('league history', () => {
  it('season 1 squads, then season 2 retentions (revealed only after the close), lots and RTM', async () => {
    const l = await seasonTwo('History');
    // The seasons so far.
    expect((await history(l.friend, l.leagueId)).body).toEqual({
      seasons: [
        { seasonNo: 1, kind: 'MEGA', phase: 'ARCHIVED', purse: 12000 },
        { seasonNo: 2, kind: 'MINI', phase: 'RETENTION', purse: 12500 },
      ],
    });
    // Season 1: every squad with what each player cost; no retention in season 1.
    const s1 = (await history(l.friend, l.leagueId, 1)).body;
    expect(s1).toMatchObject({
      seasonNo: 1,
      kind: 'MEGA',
      phase: 'ARCHIVED',
      purse: 12000,
      lots: [],
    });
    for (const f of s1.franchises) {
      const squad = squads[f.franchiseId - 1] ?? [];
      expect(f.players.map((p: { playerId: number }) => p.playerId).sort()).toEqual(
        squad.map((p) => p.id).sort(),
      );
      expect(f.spent).toBe(squad.reduce((t, p) => t + p.base, 0));
      expect(f.retention).toBeNull();
      for (const p of f.players) {
        expect(p).toMatchObject({ price: byId.get(p.playerId)?.base, source: 'AUCTION' });
        expect(p.name.length).toBeGreaterThan(0);
      }
    }
    // While the window is open, nobody's picks show, not even one's own.
    const kept = (squads[1] ?? []).slice(0, 3);
    expect(
      (
        await put(
          l.friend,
          l.seasonId,
          kept.map((p) => p.id),
        )
      ).status,
    ).toBe(200);
    const open = (await history(l.creator, l.leagueId, 2)).body;
    expect(open.franchises.every((f: { retention: unknown }) => f.retention === null)).toBe(true);
    expect((await history(l.friend, l.leagueId, 2)).body.franchises[1].retention).toBeNull();

    // The creator submits: the window closes, picks are revealed with prices and RTM cards.
    expect((await put(l.creator, l.seasonId, [])).status).toBe(200);
    await l.socket.nextOf('retention.revealed');
    const s2 = (await history(l.creator, l.leagueId, 2)).body;
    const friend = s2.franchises[1];
    expect(friend.retention).toEqual({
      kept: kept.map((p, i) => ({
        playerId: p.id,
        name: expect.any(String),
        role: expect.any(String),
        isOverseas: p.overseas,
        price: [1800, 1400, 1100][i], // three capped players at the fixed prices
      })),
      by: 'OWNER',
      rtmCards: 3,
    });
    expect(friend.players.map((p: { source: string }) => p.source)).toEqual([
      'RETAINED',
      'RETAINED',
      'RETAINED',
    ]);
    expect(friend.spent).toBe(1800 + 1400 + 1100);
    const creator = s2.franchises[5];
    expect(creator.retention).toMatchObject({ kept: [], by: 'OWNER', rtmCards: 6 });
    expect(s2.franchises[0].retention.by).toBe('BOT');

    // The auction starts: every lot in order; then some results (written as the ledger would).
    const creatorSocket = await enter(l.creator, l.leagueId);
    creatorSocket.send('auction.start', {});
    while ((await l.socket.nextOf('season.phase')).payload.phase !== 'AUCTION');
    const lots = (await history(l.friend, l.leagueId, 2)).body.lots;
    expect(lots.length).toBeGreaterThan(100);
    expect(lots.every((x: { status: string }) => x.status === 'PENDING')).toBe(true);
    expect(lots.map((x: { lotNo: number }) => x.lotNo)).toEqual(
      lots.map((_: unknown, i: number) => i + 1),
    );
    const room = (
      await app.db.query<{ id: string }>('SELECT id FROM auction.rooms WHERE season_id = $1', [
        l.seasonId,
      ])
    ).rows[0]?.id;
    await app.db.query(
      `UPDATE auction.lots SET status = 'SOLD', franchise_id = 6, price = base_price + 20, rtm = false WHERE room_id = $1 AND lot_no = 1`,
      [room],
    );
    await app.db.query(
      `UPDATE auction.lots SET status = 'SOLD', franchise_id = 2, price = base_price, rtm = true WHERE room_id = $1 AND lot_no = 2`,
      [room],
    );
    await app.db.query(
      `UPDATE auction.lots SET status = 'UNSOLD' WHERE room_id = $1 AND lot_no = 3`,
      [room],
    );
    const after = (await history(l.friend, l.leagueId, 2)).body;
    expect(after.lots.slice(0, 3)).toEqual([
      expect.objectContaining({ lotNo: 1, status: 'SOLD', franchiseId: 6, rtm: false }),
      expect.objectContaining({ lotNo: 2, status: 'SOLD', franchiseId: 2, rtm: true }),
      expect.objectContaining({ lotNo: 3, status: 'UNSOLD', franchiseId: null, price: null }),
    ]);
    expect(after.franchises[1].rtmUsed).toBe(1);
    // Season 1 is unchanged by everything that happened in season 2.
    expect((await history(l.friend, l.leagueId, 1)).body).toEqual(s1);
    creatorSocket.ws.close();
    l.socket.ws.close();
  });

  it('members only; an unknown season is not found', async () => {
    const l = await seasonTwo('Private');
    const outsider = await member('Outsider');
    for (const path of ['', '/1'])
      expect(
        (await call('GET', `/api/leagues/${l.leagueId}/history${path}`, outsider)).body.error.code,
      ).toBe('NOT_A_MEMBER');
    expect((await call('GET', `/api/leagues/${l.leagueId}/history/1`)).status).toBe(401);
    expect((await history(l.friend, l.leagueId, 3)).status).toBe(404);
    expect((await call('GET', `/api/leagues/${l.leagueId}/history/0`, l.friend)).status).toBe(400);
    l.socket.ws.close();
  });
});
