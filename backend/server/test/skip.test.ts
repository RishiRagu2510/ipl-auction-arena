// Skip set and Skip to tournament (owner decisions, 20 December 2026; docs/adr/0064): the creator
// skips the rest of the open lot's set, or every lot left. The open lot closes as usual; skipped
// players count as unsold (back in the unsold round after Skip set; none after Skip to
// tournament). Real Valkey, a real PostgreSQL with the real player pool (data/input/players.csv).
// Users are throwaway accounts on the reserved example.test domain.
import { randomBytes, randomUUID } from 'node:crypto';
import { AuctionEngine } from '@arena/auction';
import { auctionPool } from '@arena/catalog';
import { ServerEvent } from '@arena/contracts';
import { createLeague } from '@arena/league';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuctionWorker } from '../src/auction/worker';
import { type Db, openDb } from '../src/db/client';
import { HttpError } from '../src/http/errors';
import { skipAuction, startAuction } from '../src/services/auction';
import { openValkey, type ValkeyClient } from '../src/valkey/client';
import { RoomEvents } from '../src/ws/room-events';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let db: Db;
let valkey: ValkeyClient;
const prefix = `arena-test-${randomBytes(6).toString('hex')}`;
let events: RoomEvents;
let engine: AuctionEngine;
let worker: AuctionWorker | undefined;

beforeAll(async () => {
  tdb = await testDatabase();
  db = await openDb(tdb.url);
  valkey = await openValkey();
  events = new RoomEvents(valkey, prefix);
  engine = new AuctionEngine(valkey, prefix, {
    stream: (id) => events.stream(id),
    seq: (id) => events.seqKey(id),
  });
}, 60_000);
afterAll(async () => {
  await worker?.stop();
  const keys = await valkey.keys(`${prefix}:*`);
  if (keys.length) await valkey.del(...keys);
  valkey.disconnect();
  await db.close();
  await tdb.drop();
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
    [`skipper${++n}-${randomUUID().slice(0, 6)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}
/**
 * A league's season-1 auction, started and held still: every franchise run by a person (or `bots`), and no
 * worker moves it (the test steps it with engine.tick, as auction.test.ts does).
 */
async function auction(bots: number[] = []) {
  const creator = await user();
  const { leagueId } = await createLeague({ db, attempts: noAttempts }, creator, {
    name: `Skip ${++n}`,
    password: 'room password',
    franchiseId: 1,
  });
  await db.query(
    'UPDATE league.leagues SET bid_timer_seconds = 60, lot_gap_seconds = 0 WHERE id = $1',
    [leagueId],
  );
  expect(await startAuction({ db, engine }, leagueId, creator)).toBe('started');
  await valkey.del(`${prefix}:auc:${leagueId}:bots`);
  if (bots.length) await valkey.sadd(`${prefix}:auc:${leagueId}:bots`, ...bots.map(String));
  await valkey.zrem(engine.dueKey, leagueId);
  return { leagueId, creator };
}
const st = (leagueId: string) => valkey.hgetall(`${prefix}:auc:${leagueId}:state`);
const tick = async (leagueId: string) => {
  const r = await engine.tick(leagueId);
  await valkey.zrem(engine.dueKey, leagueId);
  return r;
};
async function roomEvents(leagueId: string) {
  const rows = (await valkey.xrange(events.stream(leagueId), '-', '+')) as [string, string[]][];
  return rows.map(
    ([, f]) =>
      JSON.parse(f[1] as string) as { seq: number; type: string; payload: Record<string, unknown> },
  );
}
const lotsOf = async (leagueId: string) =>
  (
    await db.query<{
      lot_no: number;
      auction_set: number;
      status: string;
      franchise_id: number | null;
    }>(
      `SELECT l.lot_no, l.auction_set, l.status, l.franchise_id FROM auction.lots l
         JOIN auction.rooms r ON r.id = l.room_id JOIN league.seasons s ON s.id = r.season_id
        WHERE s.league_id = $1 AND l.round = 1 ORDER BY lot_no`,
      [leagueId],
    )
  ).rows;
/** Copies the ledger to PostgreSQL: the auction is paused or over first, so the worker only writes. */
async function drain(
  leagueId: string,
  done: (rows: Awaited<ReturnType<typeof lotsOf>>) => boolean,
) {
  worker = await AuctionWorker.start(engine, valkey, db, { claimIdleMs: 1000, tickMs: 50 });
  try {
    for (let i = 0; i < 200; i++) {
      if (done(await lotsOf(leagueId))) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the ledger was not copied');
  } finally {
    // Stopped again, so it never ticks an auction another test is stepping by hand.
    await worker.stop();
    worker = undefined;
  }
}
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => 'accepted',
    (e) => (e instanceof HttpError ? e.code : String(e)),
  );

describe('Skip set', () => {
  it('sells the open lot as usual, then the rest of its set goes unsold, comes back in the unsold round, and the next set opens', async () => {
    const { leagueId, creator } = await auction();
    expect(await tick(leagueId)).toBe('opened');
    const s = await st(leagueId);
    expect(s.lot).toBe('1');
    const lots = await lotsOf(leagueId);
    const set = lots[0]?.auction_set;
    let setEnd = 1;
    while (lots[setEnd]?.auction_set === set) setEnd++;
    expect(setEnd).toBeGreaterThan(2); // the real first set has more than two players

    const bid = await engine.bid(leagueId, {
      franchiseId: 3,
      amount: Number(s.base),
      seenSeq: Number(s.priceSeq),
      commandId: randomUUID(),
      lotId: s.lotId as string,
    });
    expect(bid.kind).toBe('accepted');

    await skipAuction({ db, engine }, leagueId, creator, 'set');
    expect(Number((await st(leagueId)).deadline)).toBeLessThanOrEqual(Date.now());
    // A bid after the skip is too late: the lot is closing.
    const late = await engine.bid(leagueId, {
      franchiseId: 5,
      amount: Number(s.base) + 5,
      seenSeq: bid.kind === 'accepted' ? bid.seq : 0,
      commandId: randomUUID(),
      lotId: s.lotId as string,
    });
    expect(late).toMatchObject({ kind: 'rejected', code: 'LOT_CLOSED' });

    expect(await tick(leagueId)).toBe('closed'); // sold to franchise 3
    expect(await tick(leagueId)).toBe('opened');
    const after = await st(leagueId);
    expect(Number(after.lot)).toBe(setEnd + 1);
    expect(after.skipTo).toBeUndefined();

    const evs = await roomEvents(leagueId);
    for (const e of evs) expect(ServerEvent.safeParse(e).success).toBe(true);
    const tail = evs.slice(evs.findIndex((e) => e.type === 'lot.sold'));
    expect(tail.map((e) => e.type)).toEqual(['lot.sold', 'auction.skipped', 'lot.opened']);
    expect(tail[0]?.payload).toMatchObject({ lotId: s.lotId, franchiseId: 3 });
    expect(tail[1]?.payload).toEqual({ mode: 'set', lots: setEnd - 1 });
    const opened = tail[2]?.payload.player as { auctionSet: number } | undefined;
    expect(opened?.auctionSet).not.toBe(set);

    // Back in the unsold round, in their order.
    const unsold = await valkey.lrange(`${prefix}:auc:${leagueId}:unsold`, 0, -1);
    expect(unsold).toEqual(Array.from({ length: setEnd - 1 }, (_, i) => String(i + 2)));

    await engine.pause(leagueId);
    await drain(
      leagueId,
      (rows) => rows[0]?.status === 'SOLD' && rows[setEnd - 1]?.status === 'UNSOLD',
    );
    const rows = await lotsOf(leagueId);
    expect(rows[0]).toMatchObject({ status: 'SOLD', franchise_id: 3 });
    expect(rows.slice(1, setEnd).every((r) => r.status === 'UNSOLD')).toBe(true);
    expect(rows[setEnd]?.status).toBe('PENDING'); // the next set's first lot is open
  }, 60_000);

  it('a running right-to-match step keeps its own timer', async () => {
    const { leagueId, creator } = await auction();
    await tick(leagueId);
    const until = Date.now() + 60_000;
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, {
      rtm: 'OFFER',
      rtmFr: '2',
      deadline: String(until),
    });
    await skipAuction({ db, engine }, leagueId, creator, 'set');
    const s = await st(leagueId);
    expect(s.deadline).toBe(String(until));
    expect(s.skipMode).toBe('set');
    await engine.pause(leagueId);
  });
});

describe('the bots finish their bidding on a skipped player (docs/adr/0080)', () => {
  const BOTS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
  const bidEvents = async (leagueId: string) =>
    (await roomEvents(leagueId)).filter((e) => e.type === 'bid.placed').map((e) => e.payload);

  for (const mode of ['player', 'set', 'tournament'] as const) {
    it(`Skip ${mode}: a player nobody has bid for yet is sold above his base price`, async () => {
      const { leagueId, creator } = await auction(BOTS);
      await tick(leagueId);
      const base = Number((await st(leagueId)).base);
      await skipAuction({ db, engine }, leagueId, creator, mode);
      expect(await tick(leagueId)).toBe('closed');
      const sold = (await roomEvents(leagueId)).find((e) => e.type === 'lot.sold')?.payload as {
        franchiseId: number;
        price: number;
      };
      expect(BOTS).toContain(sold.franchiseId);
      expect(sold.price).toBeGreaterThan(base);
      // At most the runner-up's and the winner's bids are shown, and the winner's is the price.
      const bids = await bidEvents(leagueId);
      expect(bids.length).toBeLessThanOrEqual(2);
      expect(bids.at(-1)).toMatchObject({ franchiseId: sold.franchiseId, amount: sold.price });
      await engine.pause(leagueId);
    });
  }

  it('a person leading at base price does not get him for that: the bots answer first', async () => {
    const { leagueId, creator } = await auction(BOTS);
    await tick(leagueId);
    const s = await st(leagueId);
    await engine.bid(leagueId, {
      franchiseId: 1,
      amount: Number(s.base),
      seenSeq: Number(s.priceSeq),
      commandId: randomUUID(),
      lotId: s.lotId as string,
    });
    await skipAuction({ db, engine }, leagueId, creator, 'player');
    const after = await st(leagueId);
    expect(after.leader).not.toBe('1');
    expect(Number(after.price)).toBeGreaterThan(Number(s.base));
    await engine.pause(leagueId);
  });

  it('a person whose bid is above every bot keeps his player at that bid', async () => {
    const { leagueId, creator } = await auction(BOTS);
    await tick(leagueId);
    const s = await st(leagueId);
    await engine.bid(leagueId, {
      franchiseId: 1,
      amount: 5000,
      seenSeq: Number(s.priceSeq),
      commandId: randomUUID(),
      lotId: s.lotId as string,
    });
    await skipAuction({ db, engine }, leagueId, creator, 'player');
    expect(await st(leagueId)).toMatchObject({ leader: '1', price: '5000' });
    await engine.pause(leagueId);
  });

  it('a refused skip places no bids: paused, and Skip set in the unsold round', async () => {
    const { leagueId, creator } = await auction(BOTS);
    await tick(leagueId);
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, { round: '2' });
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'set'))).toBe(
      'SKIP_NOT_ALLOWED',
    );
    await engine.pause(leagueId);
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'player'))).toBe(
      'AUCTION_PAUSED',
    );
    expect(await bidEvents(leagueId)).toEqual([]);
  });
});

describe('Skip to tournament', () => {
  it('an open lot with no bid goes unsold, every lot left goes unsold, no unsold round, and the auction finishes', async () => {
    const { leagueId, creator } = await auction();
    expect(await tick(leagueId)).toBe('opened');
    const total = (await auctionPool(db)).length;
    await skipAuction({ db, engine }, leagueId, creator, 'tournament');
    expect(await tick(leagueId)).toBe('closed'); // lot 1, unsold
    expect(await tick(leagueId)).toBe('finished'); // not 'accelerated'

    const evs = await roomEvents(leagueId);
    for (const e of evs) expect(ServerEvent.safeParse(e).success).toBe(true);
    expect(evs.slice(-3).map((e) => e.type)).toEqual([
      'lot.unsold',
      'auction.skipped',
      'auction.finished',
    ]);
    expect(evs.at(-2)?.payload).toEqual({ mode: 'tournament', lots: total - 1 });
    expect(evs.some((e) => e.type === 'auction.accelerated')).toBe(false);

    await drain(
      leagueId,
      (rows) => rows.length === total && rows.every((r) => r.status !== 'PENDING'),
    );
    expect((await lotsOf(leagueId)).every((r) => r.status === 'UNSOLD')).toBe(true);
    const room = await db.query<{ finished: boolean }>(
      `SELECT r.finished_at IS NOT NULL AS finished FROM auction.rooms r
         JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1`,
      [leagueId],
    );
    expect(room.rows[0]?.finished).toBe(true);
  }, 60_000);

  it('between players, every lot left goes unsold at once', async () => {
    const { leagueId, creator } = await auction();
    expect((await st(leagueId)).between).toBe('1'); // no lot opened yet
    await skipAuction({ db, engine }, leagueId, creator, 'tournament');
    expect(await tick(leagueId)).toBe('finished');
    const total = (await auctionPool(db)).length;
    expect((await roomEvents(leagueId)).at(-2)?.payload).toEqual({
      mode: 'tournament',
      lots: total,
    });
  });
});

describe('refusals', () => {
  it('only the creator; not while paused; Skip set needs an open lot and is not offered in the unsold round; nothing after the end', async () => {
    const { leagueId, creator } = await auction();
    const other = await user();
    expect(await refusal(skipAuction({ db, engine }, leagueId, other, 'tournament'))).toBe(
      'NOT_CREATOR',
    );
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'set'))).toBe('LOT_CLOSED'); // between players
    await tick(leagueId);
    await engine.pause(leagueId);
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'set'))).toBe(
      'AUCTION_PAUSED',
    );
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'tournament'))).toBe(
      'AUCTION_PAUSED',
    );
    expect((await st(leagueId)).skipTo).toBeUndefined();

    await valkey.hset(`${prefix}:auc:${leagueId}:state`, { status: 'RUNNING', round: '2' });
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'set'))).toBe(
      'SKIP_NOT_ALLOWED',
    );
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, { status: 'FINISHED' });
    expect(await refusal(skipAuction({ db, engine }, leagueId, creator, 'tournament'))).toBe(
      'SKIP_NOT_ALLOWED',
    );
    await valkey.zrem(engine.dueKey, leagueId);
  });
});
