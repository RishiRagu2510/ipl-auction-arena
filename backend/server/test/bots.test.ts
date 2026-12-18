// Bots (ROADMAP P1-08 "done when": an auction with 1 human and 9 bots completes). The whole real
// real player pool (data/input/players.csv) is auctioned on a fast test clock; bots use the phase-0 policy from @arena/rules.
import { randomBytes, randomUUID } from 'node:crypto';
import { AuctionEngine } from '@arena/auction';
import { auctionPool } from '@arena/catalog';
import { ServerEvent } from '@arena/contracts';
import { createLeague, joinLeague, leaveLeague } from '@arena/league';
import { nextBid } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuctionWorker } from '../src/auction/worker';
import { type Db, openDb } from '../src/db/client';
import { startAuction } from '../src/services/auction';
import { openValkey, type ValkeyClient } from '../src/valkey/client';
import { RoomEvents } from '../src/ws/room-events';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let db: Db;
let valkey: ValkeyClient;
const prefix = `arena-test-${randomBytes(6).toString('hex')}`;
let events: RoomEvents;
const workers: AuctionWorker[] = [];

beforeAll(async () => {
  tdb = await testDatabase();
  db = await openDb(tdb.url);
  valkey = await openValkey();
  events = new RoomEvents(valkey, prefix);
}, 60_000);
afterAll(async () => {
  for (const w of workers) await w.stop();
  const keys = await valkey.keys(`${prefix}:*`);
  if (keys.length) await valkey.del(...keys);
  valkey.disconnect();
  await db.close();
  await tdb.drop();
});

const engineWith = (thinkMs?: () => number) =>
  new AuctionEngine(
    valkey,
    prefix,
    { stream: (id) => events.stream(id), seq: (id) => events.seqKey(id) },
    thinkMs ? { thinkMs } : {},
  );
const noAttempts = {
  isBlocked: async () => false,
  recordFailure: async () => {},
  clearAccount: async () => {},
};
let n = 0;
async function user(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO identity.users (email) VALUES ($1) RETURNING id',
    [`owner${++n}-${randomUUID().slice(0, 6)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}
const st = (leagueId: string) => valkey.hgetall(`${prefix}:auc:${leagueId}:state`);
const bots = async (leagueId: string) =>
  (await valkey.smembers(`${prefix}:auc:${leagueId}:bots`)).map(Number).sort((a, b) => a - b);
async function roomEvents(leagueId: string) {
  const rows = (await valkey.xrange(events.stream(leagueId), '-', '+')) as [string, string[]][];
  return rows.map(
    ([, f]) =>
      JSON.parse(f[1] as string) as {
        seq: number;
        at: number;
        type: string;
        payload: Record<string, unknown>;
      },
  );
}

describe('an auction with 1 human and 9 bots (P1-08 "done when")', () => {
  it('runs the whole real pool to auction.finished with legal squads; bots never bid for the human', async () => {
    const engine = engineWith(() => 0);
    workers.push(
      await AuctionWorker.start(engine, valkey, db, { claimIdleMs: 1000, tickMs: 5, botPollMs: 2 }),
    );
    const human = await user();
    const { leagueId } = await createLeague({ db, attempts: noAttempts }, human, {
      name: 'One human',
      password: 'room password',
      franchiseId: 4,
    });
    expect(
      await startAuction({ db, engine, timing: { timerMs: 150, gapMs: 0 } }, leagueId, human),
    ).toBe('started');
    expect(await bots(leagueId)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10]);

    // The human opens the bidding on every 12th player while there is room in the purse.
    const humanBids = new Set<string>();
    let seenLot = '';
    let lotsSeen = 0;
    for (;;) {
      const s = await st(leagueId);
      if (s.status === 'FINISHED') break;
      if (s.between === '0' && s.lotId !== seenLot) {
        seenLot = s.lotId as string;
        if (lotsSeen++ % 12 === 0 && Number(s.price) === 0) {
          const id = randomUUID();
          const r = await engine.bid(leagueId, {
            franchiseId: 4,
            amount: Number(s.base),
            seenSeq: Number(s.priceSeq),
            commandId: id,
            lotId: seenLot,
          });
          if (r.kind === 'accepted') humanBids.add(id);
        }
      }
      await new Promise((r) => setTimeout(r, 3));
    }

    // The live stream keeps the recent events (ADR 0019); every kept one fits the contract.
    const evs = await roomEvents(leagueId);
    expect(evs.at(-1)?.type).toBe('auction.finished');
    for (const e of evs) expect(ServerEvent.safeParse(e).success).toBe(true);
    const s = await st(leagueId);
    const total = (await auctionPool(db)).length;
    // Every player came up; the unsold ones once more in the accelerated round (P1-09).
    expect(Number(s.lot)).toBe(Number(s.total));
    expect(Number(s.total)).toBeGreaterThan(total);

    // Every bid for the human's franchise was the human's own.
    // The full record is in PostgreSQL once the ledger has caught up.
    const lotStatus = async () =>
      (
        await db.query<{ status: string; n: number }>(
          'SELECT l.round || l.status AS status, count(*)::int AS n FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1 GROUP BY 1',
          [leagueId],
        )
      ).rows;
    for (let i = 0; i < 100 && (await lotStatus()).some((r) => r.status.endsWith('PENDING')); i++)
      await new Promise((r) => setTimeout(r, 100));
    const byStatus = Object.fromEntries((await lotStatus()).map((r) => [r.status, r.n]));
    expect((byStatus['1SOLD'] ?? 0) + (byStatus['1UNSOLD'] ?? 0)).toBe(total);
    expect((byStatus['2SOLD'] ?? 0) + (byStatus['2UNSOLD'] ?? 0)).toBe(byStatus['1UNSOLD'] ?? 0);
    expect(byStatus['1PENDING'] ?? byStatus['2PENDING'] ?? 0).toBe(0);
    const soldCount = (byStatus['1SOLD'] ?? 0) + (byStatus['2SOLD'] ?? 0);
    const { rows: fourBids } = await db.query<{ id: string }>(
      'SELECT b.id FROM auction.bids b JOIN auction.rooms r ON r.id = b.room_id JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1 AND b.franchise_id = 4',
      [leagueId],
    );
    expect(fourBids.every((b) => humanBids.has(b.id))).toBe(true);

    // Legal squads, purses never below zero, by Valkey and by PostgreSQL.
    const fr = await valkey.hgetall(`${prefix}:auc:${leagueId}:fr`);
    for (let f = 1; f <= 10; f++) {
      expect(Number(fr[`squad:${f}`])).toBeLessThanOrEqual(25);
      expect(Number(fr[`os:${f}`])).toBeLessThanOrEqual(8);
      expect(Number(fr[`purse:${f}`])).toBeGreaterThanOrEqual(0);
    }
    const botSpend = [1, 2, 3, 5, 6, 7, 8, 9, 10].map((f) => 12000 - Number(fr[`purse:${f}`]));
    console.log(
      `[bots] sold ${soldCount}/${total}; bot squads ${[1, 2, 3, 5, 6, 7, 8, 9, 10].map((f) => fr[`squad:${f}`]).join(',')}; ` +
        `bot spend ${Math.min(...botSpend)}-${Math.max(...botSpend)} lakh; human squad ${fr['squad:4']}`,
    );
    expect(soldCount).toBeGreaterThan(150); // bots buy most of the pool
    await (workers.pop() as AuctionWorker).stop(); // no worker may touch the next tests' auctions
    expect(Math.min(...botSpend)).toBeGreaterThan(6000); // and spend most of their purse (P0-10: 85-95%)
  }, 170_000);
});

describe('a person takes over a bot franchise at a safe point', () => {
  it('a joiner bids only from the next lot; a leaver hands back to a bot at the next lot', async () => {
    const engine = engineWith(() => 600_000); // bots stay quiet: this test is about who may bid
    const creator = await user();
    const deps = { db, attempts: noAttempts };
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'Takeover',
      password: 'room password',
      franchiseId: 1,
    });
    await startAuction({ db, engine, timing: { timerMs: 60_000, gapMs: 0 } }, leagueId, creator);
    expect(await engine.tick(leagueId)).toBe('opened');
    const lot1 = await st(leagueId);

    const joiner = await user();
    await joinLeague(deps, joiner, '203.0.113.9', {
      roomCode,
      password: 'room password',
      franchiseId: 5,
    });
    expect(await engine.handover(leagueId, 5, 'human')).toBe('waiting');
    const humanBid = (s: Record<string, string>, amount: number) =>
      engine.bid(leagueId, {
        franchiseId: 5,
        amount,
        seenSeq: Number(s.priceSeq),
        commandId: randomUUID(),
        lotId: s.lotId as string,
      });
    expect(await humanBid(lot1, Number(lot1.base))).toMatchObject({
      kind: 'rejected',
      code: 'FORBIDDEN',
    }); // still the bot's lot
    expect(
      (
        await engine.bid(
          leagueId,
          {
            franchiseId: 5,
            amount: Number(lot1.base),
            seenSeq: Number(lot1.priceSeq),
            commandId: randomUUID(),
            lotId: lot1.lotId as string,
          },
          true,
        )
      ).kind,
    ).toBe('accepted');

    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'deadline', '0'); // test: end this lot now
    expect(await engine.tick(leagueId)).toBe('closed');
    expect(await engine.tick(leagueId)).toBe('opened');
    expect(await bots(leagueId)).toEqual([2, 3, 4, 6, 7, 8, 9, 10]); // 5 is the joiner's now
    const lot2 = await st(leagueId);
    expect((await humanBid(lot2, Number(lot2.base))).kind).toBe('accepted');
    const s2 = await st(leagueId);
    expect(
      (
        await engine.bid(
          leagueId,
          {
            franchiseId: 5,
            amount: nextBid(Number(s2.price)),
            seenSeq: Number(s2.priceSeq),
            commandId: randomUUID(),
            lotId: s2.lotId as string,
          },
          true,
        )
      ).kind,
    ).toBe('rejected'); // a bot may no longer bid for 5

    const { franchiseId } = await leaveLeague(deps, joiner, leagueId);
    expect(franchiseId).toBe(5);
    await engine.handover(leagueId, 5, 'bot');
    expect(await bots(leagueId)).not.toContain(5); // until the next lot
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'deadline', '0');
    await engine.tick(leagueId);
    await engine.tick(leagueId);
    expect(await bots(leagueId)).toContain(5);
    // The purse and squad stay with the franchise, whoever runs it.
    expect(Number(await valkey.hget(`${prefix}:auc:${leagueId}:fr`, 'squad:5'))).toBe(2);
  });
});

describe('bot pace (owner decision: random 1 to 2 s)', () => {
  it("schedules the bots' turn 1 to 2 s after a lot opens or a bid lands", async () => {
    const engine = engineWith(); // the real pace
    const creator = await user();
    const { leagueId } = await createLeague({ db, attempts: noAttempts }, creator, {
      name: 'Pace',
      password: 'room password',
      franchiseId: 1,
    });
    await startAuction({ db, engine, timing: { timerMs: 60_000, gapMs: 0 } }, leagueId, creator);
    const gaps: number[] = [];
    for (let i = 0; i < 20; i++) {
      await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'deadline', '0');
      await engine.tick(leagueId);
      if ((await st(leagueId)).between === '1') await engine.tick(leagueId);
      const opened = (await roomEvents(leagueId)).filter((e) => e.type === 'lot.opened').at(-1) as {
        at: number;
      };
      gaps.push(Number(await valkey.zscore(engine.botDueKey, leagueId)) - opened.at);
    }
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(2000);
    expect(new Set(gaps).size).toBeGreaterThan(5); // random, not fixed
    await valkey.zrem(engine.botDueKey, leagueId);
  });
});
