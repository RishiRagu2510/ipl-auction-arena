// Finishing the auction (ROADMAP P1-10 "done when": ten franchises finish with legal squads that
// match the ledger exactly). The first test runs the whole path as production does: a real auction
// of the real pool, the ledger, the finish job through pg-boss, contracts and the season's move.
import { randomBytes, randomUUID } from 'node:crypto';
import { AuctionEngine, roomOfSeason } from '@arena/auction';
import { createLeague } from '@arena/league';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { AuctionWorker } from '../src/auction/worker';
import { serverSettings } from '../src/config/env';
import { type Db, openDb } from '../src/db/client';
import { appHandlers } from '../src/jobs/handlers';
import { skipAuction, startAuction } from '../src/services/auction';
import { finishAuction, requestFinish } from '../src/services/finish';
import { roomState } from '../src/services/room-state';
import { RoomEvents } from '../src/ws/room-events';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let server: Running;
let db: Db;
const prefix = `arena-test-${randomBytes(6).toString('hex')}`;
const manualPrefix = `${prefix}-manual`;
let manual: { engine: AuctionEngine; events: RoomEvents; worker: AuctionWorker };

beforeAll(async () => {
  tdb = await testDatabase();
  const env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: prefix,
    LEDGER_CLAIM_IDLE_SECONDS: '1',
  };
  server = await startServer(
    { ...serverSettings(env, ['worker']), port: 0 },
    { env, logger: false, botThinkMs: () => 0, auctionWorker: { tickMs: 5, botPollMs: 2 } },
  );
  db = await openDb(tdb.url);
  // A second engine whose auctions the tests step by hand; its worker only copies the ledger.
  const events = new RoomEvents(server.valkey, manualPrefix);
  const engine = new AuctionEngine(server.valkey, manualPrefix, {
    stream: (id) => events.stream(id),
    seq: (id) => events.seqKey(id),
  });
  manual = {
    engine,
    events,
    worker: await AuctionWorker.start(engine, server.valkey, db, {
      claimIdleMs: 1000,
      tickMs: 3_600_000,
      botPollMs: 3_600_000,
    }),
  };
}, 60_000);
afterAll(async () => {
  await manual?.worker.stop();
  for (const p of [prefix, manualPrefix]) {
    const keys = await server.valkey.keys(`${p}:*`);
    if (keys.length) await server.valkey.del(...keys);
  }
  await db?.close();
  await server?.stop();
  await tdb?.drop();
});

const noAttempts = {
  isBlocked: async () => false,
  recordFailure: async () => {},
  clearAccount: async () => {},
};
let n = 0;
async function user(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO identity.users (email) VALUES ($1) RETURNING id',
    [`finisher${++n}-${randomUUID().slice(0, 6)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}
const season = async (leagueId: string) =>
  (
    await db.query<{ id: string; status: string; held: unknown }>(
      'SELECT id, status, held FROM league.seasons WHERE league_id = $1',
      [leagueId],
    )
  ).rows[0] as {
    id: string;
    status: string;
    held: unknown;
  };
const contracts = async (leagueId: string) =>
  (
    await db.query<{
      franchise_id: number;
      player_id: string;
      price: number;
      source: string;
      is_overseas: boolean;
      traded_from: number | null;
    }>(
      'SELECT c.franchise_id, c.player_id, c.price, c.source, c.traded_from, p.is_overseas FROM league.contracts c JOIN catalog.players p ON p.id = c.player_id WHERE c.league_id = $1 AND c.to_season IS NULL',
      [leagueId],
    )
  ).rows;
const until = async (check: () => Promise<boolean>, ms: number) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('a whole auction to the league stage (P1-10 "done when")', () => {
  it('ten legal squads whose contracts match the ledger exactly; the season moves on', async () => {
    const human = await user();
    // The owner opted in to usage analytics (P2-07): the finish records AUCTION_FINISHED for them.
    await db.query(
      `INSERT INTO identity.user_profiles (user_id, display_name, age_confirmed_at, terms_version, terms_accepted_at,
                                          analytics_consent_at, analytics_id, privacy_version, privacy_seen_at)
       VALUES ($1, 'Finisher', now(), '0.1', now(), now(), gen_random_uuid(), '0.1', now())`,
      [human],
    );
    const { leagueId } = await createLeague({ db, attempts: noAttempts }, human, {
      name: 'Finish line',
      password: 'room password',
      franchiseId: 7,
    });
    await startAuction(
      { db, engine: server.engine, timing: { timerMs: 150, gapMs: 0 } },
      leagueId,
      human,
    );
    // The human (franchise 7) only opens the bidding now and then; bots run the other nine.
    let lastLot = '';
    let k = 0;
    while ((await season(leagueId)).status === 'AUCTION') {
      const s = await server.valkey.hgetall(`${prefix}:auc:${leagueId}:state`);
      if (s.status === 'RUNNING' && s.between === '0' && s.lotId !== lastLot) {
        lastLot = s.lotId as string;
        if (k++ % 15 === 0 && Number(s.price) === 0) {
          await server.engine.bid(leagueId, {
            franchiseId: 7,
            amount: Number(s.base),
            seenSeq: Number(s.priceSeq),
            commandId: randomUUID(),
            lotId: lastLot,
          });
        }
      }
      await new Promise((r) => setTimeout(r, 3));
      if (k > 2000) throw new Error('runaway');
    }
    const se = await season(leagueId);
    expect([se.status, se.held]).toEqual(['TRADES', null]);

    const cs = await contracts(leagueId);
    const roomId = (await roomOfSeason(db, se.id)) as string;
    // Sales: exactly the auction's sold lots, each at its highest bid, by the same franchise.
    const top = (
      await db.query<{ player_id: string; franchise_id: number; price: number; round: number }>(
        `SELECT l.player_id, b.franchise_id, b.amount AS price, l.round
           FROM auction.lots l
           JOIN LATERAL (SELECT franchise_id, amount FROM auction.bids WHERE room_id = l.room_id AND lot_no = l.lot_no ORDER BY amount DESC LIMIT 1) b ON true
          WHERE l.room_id = $1 AND l.status = 'SOLD'`,
        [roomId],
      )
    ).rows.map(
      (r) =>
        `${r.player_id}:${r.franchise_id}:${r.price}:${r.round === 2 ? 'ACCELERATED' : 'AUCTION'}`,
    );
    // Bots' own trades when the window opens: at most two swaps; undone here to check the sales.
    const swapped = cs.filter((c) => c.source === 'TRADE');
    expect([0, 2, 4]).toContain(swapped.length);
    const soldIds = new Set(top.map((x) => x.split(':')[0]));
    const sales = cs
      .filter((c) => soldIds.has(c.player_id))
      .map((c) => `${c.player_id}:${c.traded_from ?? c.franchise_id}:${c.price}`);
    expect(sales.sort()).toEqual(top.map((x) => x.split(':').slice(0, 3).join(':')).sort());
    // Fills: real players nobody bought, never below base price (docs/adr/0080).
    const fills = cs.filter((c) => !soldIds.has(c.player_id));
    for (const f of fills) {
      const lot = (
        await db.query<{ status: string; base_price: number }>(
          'SELECT status, base_price FROM auction.lots WHERE room_id = $1 AND player_id = $2 ORDER BY round DESC LIMIT 1',
          [roomId, f.player_id],
        )
      ).rows[0];
      expect(lot).toMatchObject({ status: 'UNSOLD' });
      expect(f.price).toBeGreaterThanOrEqual(lot?.base_price as number);
    }
    // Ten legal squads.
    for (let f = 1; f <= 10; f++) {
      const mine = cs.filter((c) => c.franchise_id === f);
      expect(mine.length).toBeGreaterThanOrEqual(18);
      expect(mine.length).toBeLessThanOrEqual(25);
      expect(mine.filter((c) => c.is_overseas).length).toBeLessThanOrEqual(8);
      expect(mine.reduce((t, c) => t + c.price, 0)).toBeLessThanOrEqual(12000);
    }
    console.log(
      `[finish] ${sales.length} sold, ${fills.length} filled; squads ${[...Array(10).keys()].map((i) => cs.filter((c) => c.franchise_id === i + 1).length).join(',')}`,
    );

    // The room now shows the league stage from the contracts; the live auction is gone from Valkey.
    // The finish tells the room, clears Valkey and records usage just after the season moves.
    await until(
      async () => (await server.valkey.exists(`${prefix}:auc:${leagueId}:state`)) === 0,
      10_000,
    );
    const state = await roomState(db, leagueId, server.engine);
    expect(state?.phase).toBe('TRADES');
    expect(state?.franchises.map((f) => f.squadSize)).toEqual(
      [...Array(10).keys()].map((i) => cs.filter((c) => c.franchise_id === i + 1).length),
    );
    const tail = (
      (await server.valkey.xrevrange(server.roomEvents.stream(leagueId), '+', '-', 'COUNT', 3)) as [
        string,
        string[],
      ][]
    ).map(([, f]) => JSON.parse(f[1] as string).type);
    expect(tail.slice(0, 2)).toEqual(['trades.opened', 'season.phase']);
    await until(
      async () => (await db.query('SELECT 1 FROM identity.analytics_events')).rows.length > 0,
      10_000,
    );
    const usage = await db.query<{ event: string; props: object }>(
      `SELECT e.event, e.props FROM identity.analytics_events e
         JOIN identity.user_profiles p ON p.analytics_id::text = e.pseudo_user WHERE p.user_id = $1`,
      [human],
    );
    expect(usage.rows).toEqual([{ event: 'AUCTION_FINISHED', props: { seasonNo: 1 } }]);

    // Finishing again changes nothing.
    expect(
      await finishAuction({ db, engine: server.engine, roomEvents: server.roomEvents }, roomId),
    ).toBe('not-in-auction');
    expect((await contracts(leagueId)).length).toBe(cs.length);
  }, 170_000);
});

describe('edge cases (auctions stepped by hand)', () => {
  /** Runs a whole auction with no bids at all (everyone unsold) and waits for its ledger. */
  async function emptyAuction() {
    const creator = await user();
    const { leagueId } = await createLeague({ db, attempts: noAttempts }, creator, {
      name: `Edge ${++n}`,
      password: 'room password',
      franchiseId: 1,
    });
    await startAuction(
      { db, engine: manual.engine, timing: { timerMs: 60_000, gapMs: 0 } },
      leagueId,
      creator,
    );
    const S = `${manualPrefix}:auc:${leagueId}:state`;
    for (let i = 0; i < 3000; i++) {
      if ((await server.valkey.hget(S, 'between')) === '0')
        await server.valkey.hset(S, 'deadline', '0');
      if ((await manual.engine.tick(leagueId)) === 'finished') break;
    }
    const roomId = (await roomOfSeason(db, (await season(leagueId)).id)) as string;
    await until(
      async () =>
        (
          await db.query('SELECT 1 FROM auction.rooms WHERE id = $1 AND finished_at IS NOT NULL', [
            roomId,
          ])
        ).rows.length === 1,
      20_000,
    );
    return { leagueId, creator, roomId };
  }
  const deps = () => ({ db, engine: manual.engine, roomEvents: manual.events });

  it('Skip to tournament with nobody sold: the squads are filled and the trade window opens', async () => {
    const creator = await user();
    const { leagueId } = await createLeague({ db, attempts: noAttempts }, creator, {
      name: `Skip ${++n}`,
      password: 'room password',
      franchiseId: 1,
    });
    // As in production: the server's own worker, ledger and finish job. A short gap: when the first
    // lot is up already, the auction ends one gap after it closes.
    const d = { db, engine: server.engine, timing: { timerMs: 60_000, gapMs: 200 } };
    await startAuction(d, leagueId, creator);
    await skipAuction(d, leagueId, creator, 'tournament');
    await until(async () => (await season(leagueId)).status === 'TRADES', 30_000);
    const cs = await contracts(leagueId);
    for (let f = 1; f <= 10; f++) expect(cs.filter((c) => c.franchise_id === f)).toHaveLength(18);
    // Franchise 1 is a person's: it never bid. Nobody's player came at his base price (docs/adr/0080).
    expect(cs.filter((c) => c.franchise_id === 1).every((c) => c.source === 'FILL')).toBe(true);
    const { rows } = await db.query<{ id: string; base: number }>(
      'SELECT player_id AS id, base_price AS base FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1',
      [leagueId],
    );
    const base = new Map(rows.map((r) => [String(r.id), r.base]));
    for (const c of cs) expect(c.price).toBeGreaterThan(base.get(String(c.player_id)) as number);
    expect((await roomState(db, leagueId, server.engine))?.phase).toBe('TRADES');
  }, 60_000);

  it('Continue to trade window: a finish that gave up is asked for again; then it says ready', async () => {
    const { leagueId } = await emptyAuction();
    expect(await requestFinish(db, server.boss, leagueId)).toBe(false);
    await until(() => requestFinish(db, server.boss, leagueId), 20_000);
    expect((await season(leagueId)).status).toBe('TRADES');
  }, 60_000);

  it('an auction left unfinished (its job ran out of retries): the room says it is over, and the retry finishes it', async () => {
    const { leagueId } = await emptyAuction();
    expect(await season(leagueId)).toMatchObject({ status: 'AUCTION', held: null });
    const stuck = await roomState(db, leagueId, manual.engine);
    expect(stuck).toMatchObject({ phase: 'AUCTION', finished: true, lot: null });
    await appHandlers(deps())['auction.retry-held']?.([]);
    expect((await season(leagueId)).status).toBe('TRADES');
    expect(await roomState(db, leagueId, manual.engine)).not.toHaveProperty('finished');
  }, 60_000);

  it('a lot the ledger has not written yet: the finish waits (fails, to be retried)', async () => {
    const { leagueId, roomId } = await emptyAuction();
    await db.query(
      "UPDATE auction.lots SET status = 'PENDING', closed_at = NULL WHERE room_id = $1 AND lot_no = 1",
      [roomId],
    ); // as if still in the ledger
    await expect(finishAuction(deps(), roomId)).rejects.toThrow(/not written every lot/);
    expect((await season(leagueId)).status).toBe('AUCTION');
    expect(await contracts(leagueId)).toEqual([]);
  }, 60_000);

  it('a result that does not match the bid ledger is refused', async () => {
    const { leagueId, roomId } = await emptyAuction();
    // Tamper: claim lot 1 was sold although nobody bid.
    await db.query(
      "UPDATE auction.lots SET status = 'SOLD', franchise_id = 3, price = base_price WHERE room_id = $1 AND lot_no = 1",
      [roomId],
    );
    await expect(finishAuction(deps(), roomId)).rejects.toThrow(
      /does not match its bid ledger: lot 1/,
    );
    expect(await contracts(leagueId)).toEqual([]);
  }, 60_000);

  it('squads still short after the fill play the season when they can field an XI (D1, 20 Dec 2026)', async () => {
    const { leagueId, roomId } = await emptyAuction();
    // Test setup: only 125 real Indian players were unsold, so the fill cannot reach 18 anywhere.
    await db.query(
      `DELETE FROM auction.lots WHERE room_id = $1 AND lot_no NOT IN (
         SELECT l.lot_no FROM auction.lots l JOIN catalog.players p ON p.id = l.player_id
         WHERE l.room_id = $1 AND NOT p.is_overseas ORDER BY l.lot_no LIMIT 125)`,
      [roomId],
    );
    expect(await finishAuction(deps(), roomId)).toBe('finished');
    const now = await season(leagueId);
    expect([now.status, now.held]).toEqual(['TRADES', null]);
    const cs = await contracts(leagueId);
    const sizes = [...Array(10).keys()].map(
      (i) => cs.filter((c) => c.franchise_id === i + 1).length,
    );
    expect(sizes).toEqual([13, 13, 13, 13, 13, 12, 12, 12, 12, 12]);
    const evs = (
      (await server.valkey.xrange(manual.events.stream(leagueId), '-', '+')) as [string, string[]][]
    ).map(([, f]) => JSON.parse(f[1] as string));
    const filled = evs.find((e) => e.type === 'auction.filled');
    expect(filled.payload.fills).toHaveLength(125);
    expect(filled.payload.short).toEqual(
      sizes.map((size, i) => ({ franchiseId: i + 1, missing: 18 - size })),
    );
    expect(evs.some((e) => e.type === 'season.held')).toBe(false);
  }, 60_000);

  it('squads that cannot field an XI hold the season, naming them; the hourly retry finishes it later', async () => {
    const { leagueId } = await emptyAuction();
    const se = await season(leagueId);
    // Test setup: a purse too small for 18 players at even ₹30L, and no reserve list loaded.
    await db.query('UPDATE league.seasons SET purse = 500 WHERE id = $1', [se.id]);
    expect(await finishAuction(deps(), (await roomOfSeason(db, se.id)) as string)).toBe('held');
    const held = await season(leagueId);
    expect(held.status).toBe('AUCTION');
    expect(held.held).toEqual(
      [...Array(10).keys()].map((i) => ({ franchiseId: i + 1, missing: expect.any(Number) })),
    );
    const evs = (
      (await server.valkey.xrange(manual.events.stream(leagueId), '-', '+')) as [string, string[]][]
    ).map(([, f]) => JSON.parse(f[1] as string));
    expect(evs.at(-1)).toMatchObject({ type: 'season.held' });

    // Later the money is there (in real life: the reserve list is loaded); the hourly job finishes it.
    await db.query('UPDATE league.seasons SET purse = 12000 WHERE id = $1', [se.id]);
    await appHandlers({ db, engine: manual.engine, roomEvents: manual.events })[
      'auction.retry-held'
    ]?.([]);
    expect((await season(leagueId)).status).toBe('TRADES');
    const cs = await contracts(leagueId);
    for (let f = 1; f <= 10; f++) expect(cs.filter((c) => c.franchise_id === f).length).toBe(18);
    expect(cs.every((c) => c.source === 'FILL' || c.source === 'TRADE')).toBe(true);
  }, 60_000);
});
