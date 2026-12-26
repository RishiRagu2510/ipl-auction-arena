// The trade window (owner decisions, 20 December 2026; docs/adr/0065): after each season's auction,
// when two or more franchises have a human owner, the season waits in TRADES. Owners offer players
// for players to another human owner, who accepts or declines; each player keeps his contract
// price, so purses move by the difference; the creator starts the season, or it starts by itself
// 48 hours after opening. Squads are real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { closeDueTrades, openTradesIfAny, TRADE_WINDOW_MS } from '../src/services/trades';
import { httpClient, openSocket, type Socket } from './support/client';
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
/** 18 real players per franchise (6 overseas, 12 Indian), at their base prices. */
const squads = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 12, f * 12 + 12),
  ]);
})();
const CREATOR = 6;
const FRIEND = 2;
const THIRD = 3;

/** A league whose season-1 auction just finished: three human owners, squads under contract. */
async function afterAuction(label: string, opts: { humans?: 1 | 3; open?: boolean } = {}) {
  const creator = await member(`${label} Creator`);
  const made = await call('POST', '/api/leagues', creator, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: CREATOR,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  const join = async (name: string, franchiseId: number) => {
    const c = await member(name);
    await call('POST', '/api/leagues/join', c, {
      roomCode,
      password: 'room password',
      franchiseId,
    });
    return c;
  };
  const friend = opts.humans === 1 ? '' : await join(`${label} Friend`, FRIEND);
  const third = opts.humans === 1 ? '' : await join(`${label} Third`, THIRD);
  const seasonId = (await call('GET', `/api/leagues/${leagueId}`, creator)).body.seasonId as string;
  let deadline: number | null = null;
  await app.db.transaction(async (tx) => {
    for (let f = 1; f <= 10; f++)
      for (const p of squads[f - 1] ?? [])
        await tx.query(
          `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
           VALUES ($1, $2, $3, 1, $4, 'AUCTION')`,
          [leagueId, f, p.id, p.base],
        );
    await tx.query(`UPDATE league.seasons SET status = 'AUCTION' WHERE id = $1`, [seasonId]);
    if (opts.open !== false) deadline = await openTradesIfAny(tx, leagueId, seasonId);
  });
  return { leagueId, seasonId, creator, friend, third, deadline: deadline as number | null };
}

const view = async (cookie: string, seasonId: string) =>
  (await call('GET', `/api/seasons/${seasonId}/trades`, cookie)).body;
const offer = (cookie: string, seasonId: string, to: number, give: number[], take: number[]) =>
  call('POST', `/api/seasons/${seasonId}/trades`, cookie, { toFranchiseId: to, give, take });
const answer = (cookie: string, tradeId: string, a: 'ACCEPT' | 'DECLINE' | 'WITHDRAW') =>
  call('POST', `/api/trades/${tradeId}/answer`, cookie, { answer: a });
const id = (f: number, i: number) => squads[f - 1]?.[i]?.id as number;
const price = (f: number, i: number) => squads[f - 1]?.[i]?.base as number;
const status = async (seasonId: string) =>
  (
    await app.db.query<{ status: string }>('SELECT status FROM league.seasons WHERE id = $1', [
      seasonId,
    ])
  ).rows[0]?.status;
const contract = async (leagueId: string, playerId: number) =>
  (
    await app.db.query<{
      franchise_id: number;
      price: number;
      source: string;
      traded_from: number | null;
      from_season: number;
    }>(
      `SELECT franchise_id, price, source, traded_from, from_season FROM league.contracts
        WHERE league_id = $1 AND player_id = $2 AND to_season IS NULL`,
      [leagueId, playerId],
    )
  ).rows[0];

async function roomSocket(leagueId: string, cookie: string): Promise<Socket> {
  const s = await openSocket(app.url.replace('http', 'ws'), cookie);
  const seat = await call('POST', `/api/leagues/${leagueId}/seat`, cookie);
  s.send('room.enter', { seatToken: seat.body.seatToken });
  await s.nextOf('room.state');
  return s;
}

describe('the trade window (docs/adr/0065)', () => {
  it('opens after the auction for 48 hours, also with one human owner', async () => {
    const before = Date.now();
    const many = await afterAuction('Opens');
    expect(await status(many.seasonId)).toBe('TRADES');
    expect(many.deadline).toBeGreaterThanOrEqual(before + TRADE_WINDOW_MS);
    expect(TRADE_WINDOW_MS).toBe(48 * 3600 * 1000);
    const alone = await afterAuction('Alone', { humans: 1 });
    expect(alone.deadline).toBeGreaterThanOrEqual(before + TRADE_WINDOW_MS);
    expect(await status(alone.seasonId)).toBe('TRADES');
  });

  it('shows every squad and purses; a swap moves contracts and purses', async () => {
    const t = await afterAuction('Swap');
    const v = await view(t.creator, t.seasonId);
    expect(v.status).toBe('OPEN');
    expect(v.myFranchise).toBe(CREATOR);
    expect(v.squads.map((s: { franchiseId: number }) => s.franchiseId)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    const purseOf = (vv: typeof v, f: number) =>
      vv.squads.find((s: { franchiseId: number }) => s.franchiseId === f).purse as number;
    const spent = (f: number) => (squads[f - 1] ?? []).reduce((s, p) => s + p.base, 0);
    expect(purseOf(v, CREATOR)).toBe(v.seasonPurse - spent(CREATOR));

    const socket = await roomSocket(t.leagueId, t.third);
    // The creator offers his 7th player (Indian) for the friend's 7th; the friend accepts.
    const made = await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)]);
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ from: CREATOR, to: FRIEND, status: 'PENDING' });
    expect((await socket.nextOf('trade.offered')).payload).toMatchObject({
      from: CREATOR,
      to: FRIEND,
    });
    // The third owner sees no one else's open offer.
    expect((await view(t.third, t.seasonId)).trades).toEqual([]);
    expect((await view(t.friend, t.seasonId)).trades).toHaveLength(1);

    const ok = await answer(t.friend, made.body.tradeId, 'ACCEPT');
    expect(ok.body).toEqual({ status: 'ACCEPTED' });
    const done = await socket.nextOf('trade.done');
    expect(done.payload).toMatchObject({
      from: CREATOR,
      to: FRIEND,
      give: [id(CREATOR, 6)],
      take: [id(FRIEND, 6)],
    });
    expect(Array.isArray(done.payload.franchises)).toBe(true);
    expect(await contract(t.leagueId, id(CREATOR, 6))).toEqual({
      franchise_id: FRIEND,
      price: price(CREATOR, 6),
      source: 'TRADE',
      traded_from: CREATOR,
      from_season: 1,
    });
    expect((await contract(t.leagueId, id(FRIEND, 6)))?.franchise_id).toBe(CREATOR);
    const after = await view(t.third, t.seasonId);
    const diff = price(CREATOR, 6) - price(FRIEND, 6);
    expect(purseOf(after, CREATOR)).toBe(purseOf(v, CREATOR) + diff);
    expect(purseOf(after, FRIEND)).toBe(purseOf(v, FRIEND) - diff);
    // Everyone sees the completed trade.
    expect(after.trades).toHaveLength(1);
    expect(after.trades[0]).toMatchObject({ status: 'ACCEPTED', from: CREATOR, to: FRIEND });
    socket.ws.close();
  });

  it('a bot answers at once; refuses the same team, players not in the squads, and squads outside 18 to 25', async () => {
    const t = await afterAuction('Refuse');
    const code = async (r: Promise<{ status: number; body: { error: { code: string } } }>) =>
      (await r).body.error.code;
    // A bot takes a fair swap and refuses to lose value: its dearest player for my cheapest, and
    // the other way round.
    const by = (f: number) =>
      (squads[f - 1] ?? []).filter((p) => !p.overseas).sort((a, b) => a.base - b.base);
    const [bot, me] = [by(9), by(CREATOR)];
    const low = me[0]?.id as number;
    const high = bot.at(-1)?.id as number;
    expect(bot.at(-1)?.base).toBeGreaterThan(me[0]?.base as number);
    expect((await offer(t.creator, t.seasonId, 9, [low], [high])).body).toMatchObject({
      status: 'DECLINED',
    });
    const mine = me.at(-1);
    const theirs = bot.find((p) => p.base <= (mine?.base ?? 0));
    expect(
      (await offer(t.creator, t.seasonId, 9, [mine?.id as number], [theirs?.id as number])).body,
    ).toMatchObject({ status: 'ACCEPTED' });
    expect(
      await code(offer(t.creator, t.seasonId, CREATOR, [id(CREATOR, 6)], [id(CREATOR, 7)])),
    ).toBe('TRADE_SAME_TEAM');
    expect(await code(offer(t.creator, t.seasonId, FRIEND, [id(FRIEND, 6)], [id(FRIEND, 7)]))).toBe(
      'TRADE_PLAYER_GONE',
    );
    // Two for one would leave the creator with 17.
    expect(
      await code(
        offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6), id(CREATOR, 7)], [id(FRIEND, 6)]),
      ),
    ).toBe('TRADE_SQUAD_SIZE');
    // An Indian for an overseas player: the creator would hold 7 overseas, which is fine; but a
    // purse that cannot take the dearer player is refused.
    const dear = [...(squads[FRIEND - 1] ?? [])].sort((a, b) => b.base - a.base)[0];
    const cheap = [...(squads[CREATOR - 1] ?? [])].sort((a, b) => a.base - b.base)[0];
    const spentCreator = (squads[CREATOR - 1] ?? []).reduce((s, p) => s + p.base, 0);
    await app.db.query('UPDATE league.seasons SET purse = $2 WHERE id = $1', [
      t.seasonId,
      spentCreator + ((dear?.base ?? 0) - (cheap?.base ?? 0)) - 1,
    ]);
    expect(
      await code(offer(t.creator, t.seasonId, FRIEND, [cheap?.id as number], [dear?.id as number])),
    ).toBe('TRADE_PURSE');
  });

  it('waiting for Gemini never holds the season (docs/adr/0072), and Gemini may refuse', async () => {
    const t = await afterAuction('Slow');
    const by = (f: number) =>
      (squads[f - 1] ?? []).filter((p) => !p.overseas).sort((x, y) => x.base - y.base);
    const mine = by(CREATOR).at(-1);
    const theirs = by(9).find((p) => p.base <= (mine?.base ?? 0));
    const real = globalThis.fetch;
    let free: boolean | null = null;
    process.env.GEMINI_API_KEY = 'test-only';
    globalThis.fetch = async (url, init) => {
      if (!String(url).includes('generativelanguage')) return real(url, init);
      // While Gemini thinks, the season's row can be locked by anyone else.
      free = await app.db
        .transaction((tx) =>
          tx.query('SELECT 1 FROM league.seasons WHERE id = $1 FOR UPDATE NOWAIT', [t.seasonId]),
        )
        .then(
          () => true,
          () => false,
        );
      return Response.json({ candidates: [{ content: { parts: [{ text: 'REJECT' }] } }] });
    };
    try {
      const r = await offer(t.creator, t.seasonId, 9, [mine?.id as number], [theirs?.id as number]);
      expect(r.body).toMatchObject({ status: 'DECLINED' });
      expect(free).toBe(true);
    } finally {
      globalThis.fetch = real;
      delete process.env.GEMINI_API_KEY;
    }
  });

  it('decline, withdraw, only the right owner answers, and an answered offer stays answered', async () => {
    const t = await afterAuction('Answer');
    const a = (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)])).body;
    expect((await answer(t.creator, a.tradeId, 'ACCEPT')).body.error.code).toBe('FORBIDDEN');
    expect((await answer(t.third, a.tradeId, 'DECLINE')).status).toBe(403);
    expect((await answer(t.friend, a.tradeId, 'DECLINE')).body).toEqual({ status: 'DECLINED' });
    expect((await answer(t.friend, a.tradeId, 'ACCEPT')).body.error.code).toBe('TRADE_NOT_OPEN');
    const b = (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)])).body;
    expect((await answer(t.friend, b.tradeId, 'WITHDRAW')).status).toBe(403);
    expect((await answer(t.creator, b.tradeId, 'WITHDRAW')).body).toEqual({ status: 'WITHDRAWN' });
    expect((await contract(t.leagueId, id(CREATOR, 6)))?.franchise_id).toBe(CREATOR);
  });

  it('a trade made lapses the other open offers with the same players; a stale offer is refused', async () => {
    const t = await afterAuction('Lapse');
    const socket = await roomSocket(t.leagueId, t.creator);
    const toFriend = (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)]))
      .body;
    const toThird = (await offer(t.creator, t.seasonId, THIRD, [id(CREATOR, 6)], [id(THIRD, 6)]))
      .body;
    expect((await answer(t.third, toThird.tradeId, 'ACCEPT')).body).toEqual({ status: 'ACCEPTED' });
    expect((await socket.nextOf('trade.updated')).payload).toEqual({
      tradeId: toFriend.tradeId,
      status: 'VOID',
    });
    expect((await answer(t.friend, toFriend.tradeId, 'ACCEPT')).body.error.code).toBe(
      'TRADE_NOT_OPEN',
    );
    socket.ws.close();
  });

  it('a player under contract from an earlier season: that contract ends, a TRADE one begins', async () => {
    const t = await afterAuction('Earlier');
    await app.db.query('UPDATE league.seasons SET season_no = 2 WHERE id = $1', [t.seasonId]);
    const made = (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)]))
      .body;
    await answer(t.friend, made.tradeId, 'ACCEPT');
    const rows = (
      await app.db.query<{
        franchise_id: number;
        from_season: number;
        to_season: number | null;
        source: string;
      }>(
        `SELECT franchise_id, from_season, to_season, source FROM league.contracts
          WHERE league_id = $1 AND player_id = $2 ORDER BY from_season`,
        [t.leagueId, id(CREATOR, 6)],
      )
    ).rows;
    expect(rows).toEqual([
      { franchise_id: CREATOR, from_season: 1, to_season: 1, source: 'AUCTION' },
      { franchise_id: FRIEND, from_season: 2, to_season: null, source: 'TRADE' },
    ]);
  });

  it('the creator starts the season: open offers lapse; nothing more is traded', async () => {
    const t = await afterAuction('Close');
    const socket = await roomSocket(t.leagueId, t.friend);
    const open = (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 6)], [id(FRIEND, 6)]))
      .body;
    expect(
      (await call('POST', `/api/seasons/${t.seasonId}/trades/close`, t.friend)).body.error.code,
    ).toBe('NOT_CREATOR');
    expect((await call('POST', `/api/seasons/${t.seasonId}/trades/close`, t.creator)).status).toBe(
      204,
    );
    expect((await socket.nextOf('season.phase')).payload).toMatchObject({ phase: 'LEAGUE_STAGE' });
    expect(await status(t.seasonId)).toBe('LEAGUE_STAGE');
    expect((await view(t.friend, t.seasonId)).trades[0]).toMatchObject({
      tradeId: open.tradeId,
      status: 'VOID',
    });
    expect((await answer(t.friend, open.tradeId, 'ACCEPT')).body.error.code).toBe('TRADE_NOT_OPEN');
    expect(
      (await offer(t.creator, t.seasonId, FRIEND, [id(CREATOR, 7)], [id(FRIEND, 7)])).body.error
        .code,
    ).toBe('TRADES_CLOSED');
    expect(
      (await call('POST', `/api/seasons/${t.seasonId}/trades/close`, t.creator)).body.error.code,
    ).toBe('TRADES_CLOSED');
    socket.ws.close();
  });

  it('48 hours on, the sweep starts the season by itself', async () => {
    const t = await afterAuction('Sweep');
    const events = { publish: async () => {} } as never;
    expect(await closeDueTrades({ db: app.db, events })).toBe(0);
    await app.db.query(
      `UPDATE league.seasons SET trade_deadline = now() - interval '1 second' WHERE id = $1`,
      [t.seasonId],
    );
    expect(await closeDueTrades({ db: app.db, events })).toBe(1);
    expect(await status(t.seasonId)).toBe('LEAGUE_STAGE');
  });
});
