// The retention window (ROADMAP P2-02 "done when": a human who goes offline does not stall the
// league). README: the window opens when the creator starts the next season and lasts
// retention_minutes (default 10) or until every owner has submitted; picks stay hidden until it
// closes, then are revealed together; a missed deadline applies retention_default (AUTO_TOP);
// bots keep automatically (good value only). Season 1 squads are real players from players.csv
// at their real base prices, at most 8 overseas each.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ratingsVersion, roleRatings } from '@arena/catalog';
import { seasonRatings } from '@arena/league';
import { autoTopRetentions, type Role, seasonPurse } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { closeDueRetentions } from '../src/services/retention';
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
    return {
      id: Number(c[0]),
      base: Number(c[12]),
      overseas: c[3] === 'Y',
      capped: c[4] === 'Y',
      role: c[5] as Role,
    };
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
const view = async (cookie: string, seasonId: string) =>
  (await call('GET', `/api/seasons/${seasonId}/retention`, cookie)).body;
const put = (cookie: string, seasonId: string, playerIds: number[]) =>
  call('PUT', `/api/seasons/${seasonId}/retention`, cookie, { playerIds });

describe('opening', () => {
  it("opens with season 2: a 10-minute deadline, the limits and each owner's own squad", async () => {
    const t0 = Date.now();
    const l = await seasonTwo('Open');
    const opened = await l.socket.nextOf('retention.opened');
    const deadline = opened.payload.deadline as number;
    expect(opened.payload).toMatchObject({ seasonNo: 2, maxRetentions: 6 });
    expect(deadline - t0).toBeGreaterThan(9.5 * 60_000);
    expect(deadline - t0).toBeLessThan(10.5 * 60_000);
    const v = await view(l.friend, l.seasonId);
    expect(v).toMatchObject({
      seasonNo: 2,
      kind: 'MINI',
      status: 'OPEN',
      deadline,
      maxRetentions: 6,
      rtmInMini: true,
      purse: 12500,
      submitted: 0,
      mine: null,
      revealed: null,
    });
    expect(v.squad.map((p: { playerId: number }) => p.playerId).sort()).toEqual(
      (squads[1] ?? []).map((p) => p.id).sort(),
    );
    l.socket.ws.close();
  });
});

describe('submitting', () => {
  it('an owner submits and may change picks; others see only how many have submitted', async () => {
    const l = await seasonTwo('Submit');
    const mine = (squads[1] ?? []).slice(0, 3).map((p) => p.id);
    const r = await put(l.friend, l.seasonId, mine);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      playerIds: mine,
      cost: 1800 + 1400 + 1100, // three capped players
    });
    expect((await l.socket.nextOf('retention.submitted')).payload).toEqual({ count: 1 });
    const other = await view(l.creator, l.seasonId);
    expect([other.submitted, other.mine, other.revealed]).toEqual([1, null, null]);
    // Hidden until the window closes: the creator sees only his own squad, no one else's picks.
    const creatorOwn = new Set((squads[5] ?? []).map((p) => p.id));
    expect(other.squad.every((p: { playerId: number }) => creatorOwn.has(p.playerId))).toBe(true);
    expect(other.squad.some((p: { playerId: number }) => mine.includes(p.playerId))).toBe(false);
    // A change before the window closes replaces the picks; the count stays the same.
    const changed = (squads[1] ?? []).slice(3, 5).map((p) => p.id);
    expect((await put(l.friend, l.seasonId, changed)).status).toBe(200);
    expect((await view(l.friend, l.seasonId)).mine).toEqual({
      playerIds: changed,
      cost: expect.any(Number),
    });
    expect((await view(l.creator, l.seasonId)).submitted).toBe(1);
    l.socket.ws.close();
  });

  it('refuses too many picks, a duplicate, a player from another squad and an outsider', async () => {
    const l = await seasonTwo('Refuse');
    const own = (squads[1] ?? []).map((p) => p.id);
    const code = async (cookie: string, ids: number[]) =>
      (await put(cookie, l.seasonId, ids)).body.error.code;
    // The creator's squad has both capped and uncapped players to spare.
    const capped = (squads[5] ?? []).filter((p) => p.capped).map((p) => p.id);
    const uncapped = (squads[5] ?? []).filter((p) => !p.capped).map((p) => p.id);
    expect(await code(l.creator, [...capped.slice(0, 5), ...uncapped.slice(0, 2)])).toBe(
      'TOO_MANY_RETENTIONS',
    );
    expect(await code(l.creator, capped.slice(0, 6))).toBe('TOO_MANY_CAPPED');
    expect(await code(l.creator, uncapped.slice(0, 3))).toBe('TOO_MANY_UNCAPPED');
    expect(await code(l.friend, [own[0] as number, own[0] as number])).toBe('DUPLICATE_PLAYER');
    expect(await code(l.friend, [(squads[0] ?? [])[0]?.id as number])).toBe('NOT_IN_SQUAD');
    const outsider = await member('Refuse Outsider');
    expect(await code(outsider, [own[0] as number])).toBe('NOT_A_MEMBER');
    expect((await view(l.creator, l.seasonId)).submitted).toBe(0);
    l.socket.ws.close();
  });
});

describe('closing', () => {
  it("closes as soon as every owner has submitted, then reveals everyone's picks together", async () => {
    const l = await seasonTwo('AllIn');
    const friendPicks = (squads[1] ?? []).slice(0, 2).map((p) => p.id);
    await put(l.friend, l.seasonId, friendPicks);
    const creatorPicks = (squads[5] ?? []).slice(0, 4).map((p) => p.id);
    await put(l.creator, l.seasonId, creatorPicks);
    await l.socket.nextOf('retention.closed');
    const revealed = (await l.socket.nextOf('retention.revealed')).payload as {
      picks: { franchiseId: number; players: { playerId: number; price: number }[] }[];
      rtmCards: { franchiseId: number; cards: number }[];
    };
    expect(revealed.picks).toHaveLength(10);
    const of = (f: number) => revealed.picks.find((p) => p.franchiseId === f)?.players ?? [];
    expect(of(2).map((p) => p.playerId)).toEqual(friendPicks);
    expect(of(6).map((p) => p.playerId)).toEqual(creatorPicks);
    // The fixed prices, in the order picked.
    expect(of(6).map((p) => p.price)).toEqual([1800, 1400, 1100, 1800]);
    // Bots kept up to 6 each, from their own squads; RTM cards = 6 minus players kept.
    for (const f of [1, 3, 4, 5, 7, 8, 9, 10]) {
      const own = new Set((squads[f - 1] ?? []).map((p) => p.id));
      expect(of(f).length).toBeLessThanOrEqual(6);
      expect(of(f).every((p) => own.has(p.playerId))).toBe(true);
    }
    for (const c of revealed.rtmCards) expect(c.cards).toBe(6 - of(c.franchiseId).length);
    const v = await view(l.friend, l.seasonId);
    expect(v.status).toBe('CLOSED');
    expect(v.revealed).toEqual(revealed.picks);
    expect((await put(l.friend, l.seasonId, friendPicks)).body.error.code).toBe('RETENTION_CLOSED');
    l.socket.ws.close();
  });

  it('an owner who stays away does not stall the league: at the deadline AUTO_TOP keeps for them', async () => {
    const l = await seasonTwo('Away');
    await put(l.creator, l.seasonId, []); // the creator keeps nobody; the friend never comes back
    expect((await view(l.creator, l.seasonId)).status).toBe('OPEN');
    expect(await closeDueRetentions({ db: app.db, events: app.roomEvents })).toBe(0); // not due yet
    await app.db.query(
      "UPDATE league.seasons SET retention_deadline = now() - interval '1 second' WHERE id = $1",
      [l.seasonId],
    );
    expect(await closeDueRetentions({ db: app.db, events: app.roomEvents })).toBe(1);
    const revealed = (await l.socket.nextOf('retention.revealed')).payload as {
      picks: { franchiseId: number; players: { playerId: number; price: number }[] }[];
    };
    const friend = revealed.picks.find((p) => p.franchiseId === 2)?.players.map((p) => p.playerId);
    // AUTO_TOP (docs/adr/0011, 0071): best league form first (season 2's frozen ratings, P5-05),
    // and only players worth their fixed price, as a bot of average appetite sees it.
    const roles = (await roleRatings(
      app.db,
      (await ratingsVersion(app.db)) as string,
    )) as NonNullable<Awaited<ReturnType<typeof roleRatings>>>;
    const rated = await seasonRatings(app.db, l.leagueId, 2);
    const best = autoTopRetentions(
      'MINI',
      (squads[1] ?? []).map((p) => ({
        playerId: p.id,
        role: p.role,
        isOverseas: p.overseas,
        isCapped: p.capped,
        basePrice: p.base,
        lastPrice: p.base,
        ...(rated.get(p.id) ?? roles[p.role]),
      })),
      { miniMaxRetentions: 6, hasPriorSquads: true, rtmInMini: true, purse: seasonPurse(2) },
      roles,
      Math.round(players.reduce((t, p) => t + p.base, 0) / players.length),
    );
    expect(friend).toEqual(best.map((p) => p.playerId));
    // Nowhere near the most he could be made to spend (5 capped and 1 uncapped: ₹79 Cr).
    const spent = revealed.picks
      .find((p) => p.franchiseId === 2)
      ?.players.reduce((t, p) => t + p.price, 0);
    expect(spent).toBeLessThan(4000);
    // Season 1 was played, so the order is no longer simply the most expensive.
    expect(rated.size).toBeGreaterThan(100);
    expect(revealed.picks.find((p) => p.franchiseId === 6)?.players).toEqual([]);
    expect(await closeDueRetentions({ db: app.db, events: app.roomEvents })).toBe(0); // once only
    l.socket.ws.close();
  });

  it('with retention_default NONE a missed deadline keeps nobody', async () => {
    const l = await seasonTwo('None', async (leagueId) => {
      await app.db.query(`UPDATE league.leagues SET retention_default = 'NONE' WHERE id = $1`, [
        leagueId,
      ]);
    });
    await put(
      l.creator,
      l.seasonId,
      (squads[5] ?? []).slice(0, 1).map((p) => p.id),
    );
    await app.db.query(
      "UPDATE league.seasons SET retention_deadline = now() - interval '1 second' WHERE id = $1",
      [l.seasonId],
    );
    await closeDueRetentions({ db: app.db, events: app.roomEvents });
    const revealed = (await l.socket.nextOf('retention.revealed')).payload as {
      picks: { franchiseId: number; players: unknown[] }[];
    };
    expect(revealed.picks.find((p) => p.franchiseId === 2)?.players).toEqual([]);
    l.socket.ws.close();
  });

  it('the close is also queued as a job at the deadline', async () => {
    const l = await seasonTwo('Job');
    const { rows } = await app.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM jobs.job WHERE name = 'retention.close' AND data->>'seasonId' = $1`,
      [l.seasonId],
    );
    expect(rows[0]?.n).toBe(1);
    l.socket.ws.close();
  });
});

describe('contracts and purses at the close (P2-03)', () => {
  const contracts = async (leagueId: string, f: number) =>
    (
      await app.db.query<{
        player_id: string;
        from_season: number;
        to_season: number | null;
        price: number;
        source: string;
      }>(
        `SELECT player_id, from_season, to_season, price, source FROM league.contracts
          WHERE league_id = $1 AND franchise_id = $2 ORDER BY from_season, player_id`,
        [leagueId, f],
      )
    ).rows.map((r) => ({ ...r, player_id: Number(r.player_id) }));

  it('kept players get a RETAINED contract at their price; the rest are released; purses pay for the kept', async () => {
    const l = await seasonTwo('Contracts');
    const keep = (squads[1] ?? []).slice(0, 3);
    await put(
      l.friend,
      l.seasonId,
      keep.map((p) => p.id),
    );
    await put(l.creator, l.seasonId, []);
    await l.socket.nextOf('retention.revealed');
    // The room is told the new purses straight after the reveal.
    const phase = await l.socket.nextOf('season.phase');
    const franchises = phase.payload.franchises as {
      franchiseId: number;
      purse: number;
      squadSize: number;
    }[];
    const cost = 1800 + 1400 + 1100; // three capped players
    expect(franchises.find((f) => f.franchiseId === 2)).toMatchObject({
      purse: 12500 - cost,
      squadSize: 3,
    });
    expect(franchises.find((f) => f.franchiseId === 6)).toMatchObject({
      purse: 12500,
      squadSize: 0,
    });

    const rows = await contracts(l.leagueId, 2);
    const open = rows.filter((r) => r.to_season === null);
    expect(open.map((r) => [r.player_id, r.from_season, r.price, r.source])).toEqual(
      keep
        .map((p, i) => [p.id, 2, [1800, 1400, 1100][i], 'RETAINED'])
        .sort((a, b) => (a[0] as number) - (b[0] as number)),
    );
    // Every season 1 contract ended with season 1, kept or not (the kept ones continue as RETAINED).
    expect(rows.filter((r) => r.from_season === 1).every((r) => r.to_season === 1)).toBe(true);
    expect(rows.filter((r) => r.from_season === 1)).toHaveLength(18);
    const squadsNow = await call('GET', `/api/leagues/${l.leagueId}/squads`, l.friend);
    expect(
      squadsNow.body.franchises.find((f: { franchiseId: number }) => f.franchiseId === 2).players,
    ).toHaveLength(3);
    l.socket.ws.close();
  });

  it('a cost over the purse is refused with PURSE_EXCEEDED', async () => {
    // A season whose purse is ₹40 Cr (set on the season itself): two capped players (₹18 and 14 Cr)
    // fit, a third (₹11 Cr) does not.
    const l = await seasonTwo('Purse');
    await app.db.query('UPDATE league.seasons SET purse = 4000 WHERE id = $1', [l.seasonId]);
    const dear = (squads[1] ?? []).filter((p) => p.capped).slice(0, 3);
    expect(dear).toHaveLength(3);
    const r = await put(
      l.friend,
      l.seasonId,
      dear.map((p) => p.id),
    );
    expect([r.status, r.body.error.code]).toEqual([400, 'PURSE_EXCEEDED']);
    expect(
      (
        await put(
          l.friend,
          l.seasonId,
          dear.slice(0, 2).map((p) => p.id),
        )
      ).status,
    ).toBe(200);
    l.socket.ws.close();
  });

  it('mega season: nobody is kept, and everyone kept before goes back into the pool', async () => {
    // mega_every 2: seasons 1, 3, 5 ... are mega auctions. Season 2 (mini) keeps three players.
    const l = await seasonTwo('Mega', async (leagueId) => {
      await app.db.query('UPDATE league.leagues SET mega_every = 2 WHERE id = $1', [leagueId]);
    });
    const kept = (squads[1] ?? []).slice(0, 3).map((p) => p.id);
    await put(l.friend, l.seasonId, kept);
    await put(l.creator, l.seasonId, []);
    await l.socket.nextOf('retention.revealed');
    // Test clock: season 2's auction and matches are not played here (its squads are only the
    // kept players), so the season is marked archived directly.
    await app.db.query(`UPDATE league.seasons SET status = 'ARCHIVED' WHERE id = $1`, [l.seasonId]);
    const three = await call('POST', `/api/leagues/${l.leagueId}/seasons`, l.creator);
    expect(three.body).toMatchObject({ seasonNo: 3, kind: 'MEGA' });
    const seasonId = (await call('GET', `/api/leagues/${l.leagueId}`, l.creator)).body
      .seasonId as string;
    const v = await view(l.friend, seasonId);
    expect([v.kind, v.maxRetentions, v.squad.length]).toEqual(['MEGA', 0, 3]);
    expect((await put(l.friend, seasonId, kept.slice(0, 1))).body.error.code).toBe(
      'TOO_MANY_RETENTIONS',
    );
    await put(l.friend, seasonId, []);
    await put(l.creator, seasonId, []);
    await l.socket.nextOf('retention.revealed');
    expect((await contracts(l.leagueId, 2)).filter((x) => x.to_season === null)).toEqual([]);
    l.socket.ws.close();
  });
});
