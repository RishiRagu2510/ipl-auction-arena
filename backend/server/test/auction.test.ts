// The auction engine (ROADMAP P1-07 "done when": 10,000 pairs of bids 20 ms apart give exactly one
// winner each, and killing a worker loses no accepted bid). Real Valkey, a real PostgreSQL with the
// real player pool (data/input/players.csv). Users are throwaway accounts on the reserved example.test domain.
import { randomBytes, randomUUID } from 'node:crypto';
import { AuctionEngine, LedgerWriter } from '@arena/auction';
import { auctionPool } from '@arena/catalog';
import { ServerEvent } from '@arena/contracts';
import { createLeague } from '@arena/league';
import { auctionOrder, nextBid } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuctionWorker } from '../src/auction/worker';
import { type Db, openDb } from '../src/db/client';
import { pauseAuction, resumeAuction, startAuction } from '../src/services/auction';
import { openValkey, type ValkeyClient } from '../src/valkey/client';
import { RoomEvents } from '../src/ws/room-events';
import { type TestDatabase, testDatabase } from './support/postgres';
import { type Proc, start } from './support/process';

let tdb: TestDatabase;
let db: Db;
let valkey: ValkeyClient;
const prefix = `arena-test-${randomBytes(6).toString('hex')}`;
let events: RoomEvents;
let engine: AuctionEngine;
let worker: AuctionWorker | undefined;
const procs: Proc[] = [];

const engineFor = (p: string) => {
  const ev = new RoomEvents(valkey, p);
  return {
    ev,
    engine: new AuctionEngine(valkey, p, {
      stream: (id) => ev.stream(id),
      seq: (id) => ev.seqKey(id),
    }),
  };
};

beforeAll(async () => {
  tdb = await testDatabase();
  db = await openDb(tdb.url);
  valkey = await openValkey();
  ({ ev: events, engine } = engineFor(prefix));
}, 60_000);
afterAll(async () => {
  for (const p of procs) if (p.child.exitCode === null) p.child.kill('SIGKILL');
  await worker?.stop();
  for (const p of [prefix, `${prefix}-kill`]) {
    const keys = await valkey.keys(`${p}:*`);
    if (keys.length) await valkey.del(...keys);
  }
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
    [`bidder${++n}-${randomUUID().slice(0, 6)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}
/** A league with its creator, timer and lot gap, and its season-1 auction started. */
async function auction(o: { timer?: number; gap?: number; eng?: AuctionEngine } = {}) {
  const creator = await user();
  const { leagueId } = await createLeague({ db, attempts: noAttempts }, creator, {
    name: `Auction ${++n}`,
    password: 'room password',
    franchiseId: 1,
  });
  await db.query(
    'UPDATE league.leagues SET bid_timer_seconds = $2, lot_gap_seconds = $3 WHERE id = $1',
    [leagueId, o.timer ?? 60, o.gap ?? 3],
  );
  expect(await startAuction({ db, engine: o.eng ?? engine }, leagueId, creator)).toBe('started');
  // These tests check the bid arbiter alone: every franchise is run by a person (bots: bots.test.ts).
  const p = o.eng === undefined ? prefix : `${prefix}-kill`;
  await valkey.del(`${p}:auc:${leagueId}:bots`);
  return { leagueId, creator };
}
async function roomEvents(leagueId: string, ev = events) {
  const rows = (await valkey.xrange(ev.stream(leagueId), '-', '+')) as [string, string[]][];
  return rows.map(
    ([, f]) =>
      JSON.parse(f[1] as string) as { seq: number; type: string; payload: Record<string, unknown> },
  );
}
const waitFor = async (check: () => Promise<boolean>, ms = 20_000) => {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};
const st = (leagueId: string, p = prefix) => valkey.hgetall(`${p}:auc:${leagueId}:state`);
const ensureWorker = async () => {
  worker ??= await AuctionWorker.start(engine, valkey, db, { claimIdleMs: 1000, tickMs: 50 });
};
/** Ends the open lot now and opens the next one (test clock); returns the tick results. */
async function step(leagueId: string): Promise<string[]> {
  const out: string[] = [];
  const s = await st(leagueId);
  if (s.between === '0') {
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'deadline', '0');
    out.push(await engine.tick(leagueId));
  }
  out.push(await engine.tick(leagueId));
  return out;
}

describe('rules parity', () => {
  it("the Lua bid step equals shared/rules' for every price from 0 to ₹121 Cr", async () => {
    const prices = Array.from({ length: 12101 }, (_, i) => i);
    const lua = await engine.luaIncrements(prices);
    expect(lua.map((step, i) => i + step)).toEqual(prices.map((p) => nextBid(p)));
  });
});

describe('starting', () => {
  it('draws the real pool set by set from the stored seed, and moves the season to AUCTION', async () => {
    const { leagueId, creator } = await auction();
    const season = (
      await db.query<{
        status: string;
        ruleset: {
          seed: number;
          bidTimerSeconds: number;
          lotGapSeconds: number;
          ratingsVersion: string;
        };
      }>('SELECT status, ruleset FROM league.seasons WHERE league_id = $1', [leagueId])
    ).rows[0];
    expect(season?.status).toBe('AUCTION');
    expect(season?.ruleset).toMatchObject({
      bidTimerSeconds: 60,
      lotGapSeconds: 3,
      ratingsVersion: 'v1',
    });
    const lots = (
      await db.query<{ player_id: string; base_price: number }>(
        'SELECT l.player_id, l.base_price FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1 ORDER BY lot_no',
        [leagueId],
      )
    ).rows;
    const pool = await auctionPool(db);
    expect(lots).toHaveLength(pool.length);
    expect(lots.map((l) => Number(l.player_id))).toEqual(
      auctionOrder(
        pool.map((p) => ({ ...p, setCode: p.summary.setCode })),
        season?.ruleset.seed as number,
      ).map((p) => p.playerId),
    );
    expect(await startAuction({ db, engine }, leagueId, creator)).toBe('running'); // a second start changes nothing
    const member = await user();
    await expect(startAuction({ db, engine }, leagueId, member)).rejects.toMatchObject({
      code: 'NOT_CREATOR',
    });
  });
});

describe('bids', () => {
  it('refuses every wrong bid with its reason, and a repeated command gets the first answer', async () => {
    const { leagueId, creator } = await auction();
    expect(await engine.tick(leagueId)).toBe('opened');
    const s0 = await st(leagueId);
    const lotId = s0.lotId as string;
    const base = Number(s0.base);
    const seq0 = Number(s0.priceSeq);
    const bid = (
      franchiseId: number,
      amount: number,
      seenSeq: number,
      commandId = randomUUID(),
      lot = lotId,
    ) => engine.bid(leagueId, { franchiseId, amount, seenSeq, commandId, lotId: lot });
    const code = async (p: ReturnType<typeof bid>) => {
      const r = await p;
      return r.kind === 'accepted' ? 'accepted' : r.code;
    };

    expect(base).toBeGreaterThanOrEqual(30);
    expect(await code(bid(2, base - 5, seq0))).toBe('BELOW_BASE_PRICE');
    expect(await code(bid(2, base, seq0, randomUUID(), randomUUID()))).toBe('LOT_CLOSED');
    const first = randomUUID();
    const accepted = await bid(2, base, seq0, first);
    expect(accepted.kind).toBe('accepted');
    expect(await bid(2, base, seq0, first)).toEqual(accepted); // the same command again: same answer, no second bid
    // Any amount from the next step up is a bid (custom amounts); less than the step is not.
    expect(await code(bid(3, nextBid(base) - 1, Number((await st(leagueId)).priceSeq)))).toBe(
      'NOT_NEXT_INCREMENT',
    );
    expect(await code(bid(2, nextBid(base), Number((await st(leagueId)).priceSeq)))).toBe(
      'ALREADY_HIGHEST_BIDDER',
    );
    expect(await code(bid(3, nextBid(base), seq0))).toBe('STALE_BID');
    const stale = await bid(3, nextBid(base), seq0);
    expect(stale).toMatchObject({
      kind: 'rejected',
      current: { amount: base, seq: (accepted as { seq: number }).seq },
    });

    const seq1 = Number((await st(leagueId)).priceSeq);
    const fr = `${prefix}:auc:${leagueId}:fr`;
    await valkey.hset(fr, 'squad:4', 25); // test setup: a full squad
    expect(await code(bid(4, nextBid(base), seq1))).toBe('SQUAD_FULL');
    await valkey.hset(fr, 'squad:5', 10, 'purse:5', nextBid(base) + 30 * 6); // needs 7 more players after this one
    expect(await code(bid(5, nextBid(base), seq1))).toBe('ABOVE_MAX_BID');
    await valkey.hset(fr, 'purse:6', nextBid(base) - 5);
    expect(await code(bid(6, nextBid(base), seq1))).toBe('PURSE_EXCEEDED');
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'os', '1'); // treat this lot as overseas
    await valkey.hset(fr, 'os:7', 8);
    expect(await code(bid(7, nextBid(base), seq1))).toBe('OVERSEAS_LIMIT');
    expect(await code(bid(8, nextBid(base), seq1))).toBe('accepted');

    await pauseAuction({ db, engine }, leagueId, creator);
    expect(await code(bid(9, nextBid(nextBid(base)), Number((await st(leagueId)).priceSeq)))).toBe(
      'AUCTION_PAUSED',
    );
    await resumeAuction({ db, engine }, leagueId, creator);
    const evs = await roomEvents(leagueId);
    expect(evs.map((e) => e.type)).toEqual([
      'lot.opened',
      'bid.placed',
      'bid.placed',
      'auction.paused',
      'auction.resumed',
    ]);
    expect(evs.filter((e) => e.type === 'bid.placed').map((e) => e.payload.franchiseId)).toEqual([
      2, 8,
    ]);
  });

  it('10,000 pairs of bids up to 20 ms apart: exactly one winner each (P1-07 "done when")', async () => {
    const LEAGUES = 50;
    const PAIRS = 200;
    const rooms = await Promise.all(Array.from({ length: LEAGUES }, () => auction()));
    for (const r of rooms) await engine.tick(r.leagueId);
    const results = await Promise.all(
      rooms.map(async ({ leagueId }) => {
        const outcomes: string[] = [];
        let price = 0;
        for (let i = 0; i < PAIRS; i++) {
          const s = await st(leagueId);
          const leader = Number(s.leader);
          const amount = Number(s.price) === 0 ? Number(s.base) : nextBid(Number(s.price));
          const pick = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((f) => f !== leader);
          const a = pick[i % pick.length] as number;
          const b = pick[(i + 3) % pick.length] as number;
          const seen = Number(s.priceSeq);
          const lag = Math.floor(Math.random() * 21); // the second bid 0 to 20 ms after the first
          const [x, y] = await Promise.all([
            engine.bid(leagueId, {
              franchiseId: a,
              amount,
              seenSeq: seen,
              commandId: randomUUID(),
              lotId: s.lotId as string,
            }),
            new Promise((r) => setTimeout(r, lag)).then(() =>
              engine.bid(leagueId, {
                franchiseId: b,
                amount,
                seenSeq: seen,
                commandId: randomUUID(),
                lotId: s.lotId as string,
              }),
            ),
          ]);
          outcomes.push(
            [x.kind, y.kind].sort().join('+') +
              (x.kind === 'rejected' ? `:${x.code}` : y.kind === 'rejected' ? `:${y.code}` : ''),
          );
          price = amount;
        }
        return { leagueId, outcomes, price };
      }),
    );
    const all = results.flatMap((r) => r.outcomes);
    expect(all).toHaveLength(LEAGUES * PAIRS);
    expect(new Set(all)).toEqual(new Set(['accepted+rejected:STALE_BID']));
    for (const r of results) {
      const s = await st(r.leagueId);
      expect(Number(s.price)).toBe(r.price);
      const bids = (await roomEvents(r.leagueId)).filter((e) => e.type === 'bid.placed');
      expect(bids).toHaveLength(PAIRS); // one accepted bid per pair, no more
    }
  }, 120_000);
});

describe('a lot from opening to sale', () => {
  it('opens, goes once at 6 s left and twice at 3 s, sells to the highest bidder, then opens the next lot; every event fits the contract', async () => {
    await ensureWorker();
    const { leagueId } = await auction({ timer: 10, gap: 3 });
    await waitFor(async () => (await st(leagueId)).between === '0');
    const s = await st(leagueId);
    const bidAt = Date.now();
    const bidId = randomUUID();
    const r = await engine.bid(leagueId, {
      franchiseId: 3,
      amount: Number(s.base),
      seenSeq: Number(s.priceSeq),
      commandId: bidId,
      lotId: s.lotId as string,
    });
    expect(r.kind).toBe('accepted');
    await waitFor(
      async () =>
        (await roomEvents(leagueId)).some(
          (e) => e.type === 'lot.opened' && e.payload.lotId !== s.lotId,
        ),
      20_000,
    );
    const evs = await roomEvents(leagueId);
    for (const e of evs) expect(ServerEvent.safeParse(e).success).toBe(true);
    const first = evs.filter((e) => (e.payload.lotId ?? '') === s.lotId);
    expect(
      first.map((e) => (e.type === 'lot.going' ? `going.${e.payload.stage}` : e.type)),
    ).toEqual(['lot.opened', 'bid.placed', 'going.ONCE', 'going.TWICE', 'lot.sold']);
    const at = Object.fromEntries(
      first.map((e) => [
        e.type === 'lot.going' ? `going.${e.payload.stage}` : e.type,
        (e as { at?: number }).at ?? 0,
      ]),
    );
    const deadline = (first[1]?.payload.deadline as number) ?? 0;
    expect(Math.abs((at['going.ONCE'] as number) - (deadline - 6000))).toBeLessThan(400);
    expect(Math.abs((at['going.TWICE'] as number) - (deadline - 3000))).toBeLessThan(400);
    expect((at['lot.sold'] as number) - deadline).toBeGreaterThanOrEqual(0);
    expect((at['lot.sold'] as number) - deadline).toBeLessThan(400);
    expect(deadline - bidAt).toBeGreaterThan(9000); // the bid reset the clock to the full 10 s
    expect(first[4]?.payload).toMatchObject({
      playerId: Number(s.player),
      franchiseId: 3,
      price: Number(s.base),
      source: 'AUCTION',
    });
    const next = evs.find(
      (e) => e.type === 'lot.opened' && e.payload.lotId !== s.lotId,
    ) as unknown as { at: number };
    expect(next.at - (at['lot.sold'] as number)).toBeGreaterThanOrEqual(3000); // the 3 s gap

    // Valkey's purse and squad moved; the ledger reached PostgreSQL.
    const fr = await valkey.hgetall(`${prefix}:auc:${leagueId}:fr`);
    expect([Number(fr['purse:3']), Number(fr['squad:3'])]).toEqual([12000 - Number(s.base), 1]);
    await waitFor(
      async () =>
        (
          await db.query("SELECT 1 FROM auction.lots WHERE lot_id = $1 AND status = 'SOLD'", [
            s.lotId,
          ])
        ).rows.length === 1,
    );
    const lot = (
      await db.query('SELECT franchise_id, price FROM auction.lots WHERE lot_id = $1', [s.lotId])
    ).rows[0];
    expect(lot).toEqual({ franchise_id: 3, price: Number(s.base) });
    const ledgerBid = (
      await db.query('SELECT franchise_id, amount, room_seq FROM auction.bids WHERE id = $1', [
        bidId,
      ])
    ).rows;
    expect(ledgerBid).toEqual([
      { franchise_id: 3, amount: Number(s.base), room_seq: String((r as { seq: number }).seq) },
    ]);
    await engine.pause(leagueId);
  }, 40_000);

  it('a lot with no bid goes unsold', async () => {
    const { leagueId } = await auction({ timer: 5, gap: 0 });
    await waitFor(
      async () => (await roomEvents(leagueId)).some((e) => e.type === 'lot.unsold'),
      15_000,
    );
    const evs = await roomEvents(leagueId);
    expect(
      evs.slice(0, 3).map((e) => (e.type === 'lot.going' ? `going.${e.payload.stage}` : e.type)),
    ).toEqual(['lot.opened', 'going.TWICE', 'lot.unsold']); // 5 s: no "going once"
    await engine.pause(leagueId);
  }, 30_000);
});

describe('the ledger', () => {
  it('acknowledges and deletes each entry in one transaction, so a crash cannot strand it', async () => {
    // Found by the kill test: a worker that died between XACK and XDEL left an acknowledged entry
    // that no worker would ever claim, so the ledger never emptied. Both now go in one MULTI.
    // The writer's own Valkey calls are recorded (MONITOR would also see other tests' traffic).
    const key = `${prefix}:ledger-multi`;
    const conn = valkey.duplicate();
    await conn.connect();
    const calls: string[] = [];
    const record = <T extends object>(target: T, label: string): T =>
      new Proxy(target, {
        get(t, prop, receiver) {
          const v = Reflect.get(t, prop, receiver);
          if (typeof v !== 'function') return v;
          return (...args: unknown[]) => {
            if (['xack', 'xdel', 'exec', 'multi'].includes(String(prop)))
              calls.push(`${label}${String(prop)}`);
            const out = (v as (...a: unknown[]) => unknown).apply(t, args);
            // Calls on the MULTI pipeline are recorded too; the chain keeps returning the pipeline.
            return prop === 'multi' || (label === 'multi.' && out === t)
              ? record(out as object, 'multi.')
              : out;
          };
        },
      });
    const writer = new LedgerWriter(record(conn, ''), db, key, 'multi-test', 1000);
    await writer.start();
    // A real entry kind that is safe on any database: marking a room finished (no such room here).
    await valkey.xadd(
      key,
      '*',
      'kind',
      'finished',
      'room',
      randomUUID(),
      'at',
      String(Date.now()),
      'data',
      '{}',
    );
    await waitFor(async () => ((await valkey.xlen(key)) as number) === 0, 5000);
    await writer.stop();
    expect(calls).toEqual(['multi', 'multi.xack', 'multi.xdel', 'multi.exec']);
    await valkey.del(key);
  });

  it('killing a worker mid-way loses no accepted bid (P1-07 "done when")', async () => {
    const killPrefix = `${prefix}-kill`;
    const { engine: eng } = engineFor(killPrefix);
    const rooms = await Promise.all(Array.from({ length: 10 }, () => auction({ eng })));
    for (const r of rooms) await eng.tick(r.leagueId);
    const env = {
      DATABASE_URL: tdb.url,
      VALKEY_PREFIX: killPrefix,
      LEDGER_CLAIM_IDLE_SECONDS: '1',
      AUTH_URL: 'http://localhost:3000',
      AUTH_SECRET: randomBytes(32).toString('hex'),
    };
    const first = start('../../src/main.ts', ['--role=worker'], { ...env, WORKER_PORT: '3131' });
    procs.push(first);
    await first.waitFor(/listening on/);

    const accepted: string[] = [];
    const bidRound = async () => {
      await Promise.all(
        rooms.map(async ({ leagueId }) => {
          const s = await st(leagueId, killPrefix);
          const leader = Number(s.leader);
          const f = leader === 1 ? 2 : 1;
          const id = randomUUID();
          const r = await eng.bid(leagueId, {
            franchiseId: f,
            amount: Number(s.price) === 0 ? Number(s.base) : nextBid(Number(s.price)),
            seenSeq: Number(s.priceSeq),
            commandId: id,
            lotId: s.lotId as string,
          });
          if (r.kind === 'accepted') accepted.push(id);
        }),
      );
    };
    for (let i = 0; i < 60; i++) await bidRound();
    await waitFor(
      async () =>
        Number(
          (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM auction.bids')).rows[0]?.n,
        ) > 0,
    );
    // Kill it while bids keep coming: whatever it took and had not finished must be taken over.
    const killing = (async () => {
      await new Promise((r) => setTimeout(r, 30));
      first.child.kill('SIGKILL');
    })();
    for (let i = 0; i < 60; i++) await bidRound();
    await killing;
    await first.exit();
    const pendingAfterKill = (await valkey.xpending(eng.ledgerKey, 'ledger')) as [
      number,
      ...unknown[],
    ];

    const second = start('../../src/main.ts', ['--role=worker'], { ...env, WORKER_PORT: '3132' });
    procs.push(second);
    await second.waitFor(/listening on/);
    const ids = new Set(accepted);
    await waitFor(async () => {
      const { rows } = await db.query<{ id: string }>(
        'SELECT id FROM auction.bids WHERE id = ANY($1::uuid[])',
        [accepted],
      );
      return rows.length === ids.size;
    }, 30_000);
    expect(accepted.length).toBe(1200);
    expect(Number(pendingAfterKill[0])).toBeGreaterThan(0); // it died holding entries it had not finished
    // Everything copied and cleared. The worker clears an entry just after saving its row, so the
    // last one may still be on its way out when the last row appears.
    await waitFor(async () => ((await valkey.xlen(eng.ledgerKey)) as number) === 0, 5_000);
    expect((await valkey.xlen(eng.ledgerKey)) as number).toBe(0);
    second.child.kill('SIGTERM');
    await second.exit();
  }, 90_000);
});

describe('the accelerated round (P1-09)', () => {
  const lotsOf = async (leagueId: string) =>
    (
      await db.query<{
        lot_no: number;
        player_id: string;
        round: number;
        status: string;
        lot_id: string;
      }>(
        'SELECT l.lot_no, l.player_id, l.round, l.status, l.lot_id FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1 ORDER BY lot_no',
        [leagueId],
      )
    ).rows;

  it('offers every unsold player once more, in first order, with new lots; then finishes', async () => {
    await ensureWorker();
    const { leagueId } = await auction({ gap: 0 });
    await engine.pause(leagueId); // the worker must not move it; this test steps it by hand
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'status', 'RUNNING');
    await valkey.zrem(engine.dueKey, leagueId);
    const firstUnsold: string[] = [];
    let sold = 0;
    const total = (await auctionPool(db)).length; // the real pool (players.csv)
    for (let i = 1; i <= total; i++) {
      // The shared worker may have opened lot 1 in the moment before the pause: use it then.
      const now = await st(leagueId);
      if (!(now.between === '0' && Number(now.lot) === i)) await step(leagueId);
      const s = await st(leagueId);
      expect(Number(s.lot)).toBe(i);
      expect(s.between).toBe('0');
      if (i % 3 === 0) {
        const r = await engine.bid(leagueId, {
          franchiseId: (i % 10) + 1,
          amount: Number(s.base),
          seenSeq: Number(s.priceSeq),
          commandId: randomUUID(),
          lotId: s.lotId as string,
        });
        expect(r.kind).toBe('accepted');
        sold++;
      } else firstUnsold.push(s.player as string);
      await valkey.zrem(engine.dueKey, leagueId);
    }
    const end = await step(leagueId);
    expect(end).toEqual(['closed', 'accelerated']);
    const evs = await roomEvents(leagueId);
    expect(evs.filter((e) => e.type === 'auction.accelerated').map((e) => e.payload)).toEqual([
      { lots: total - sold },
    ]);

    const again: string[] = [];
    const secondLots = new Set<string>();
    for (;;) {
      const r = await step(leagueId);
      if (r.includes('finished')) break;
      const s = await st(leagueId);
      again.push(s.player as string);
      secondLots.add(s.lotId as string);
      await valkey.zrem(engine.dueKey, leagueId);
      if (again.length === 1) {
        // The lots are drawn at random, so a franchise may already have its 8 overseas players:
        // the first one that may still buy him bids.
        let bought = false;
        for (let f = 1; f <= 10 && !bought; f++) {
          const b = await engine.bid(leagueId, {
            franchiseId: f,
            amount: Number(s.base),
            seenSeq: Number(s.priceSeq),
            commandId: randomUUID(),
            lotId: s.lotId as string,
          });
          if (b.kind === 'rejected') expect(b.code).toBe('OVERSEAS_LIMIT');
          else bought = true;
        }
        expect(bought).toBe(true);
      }
    }
    expect(again).toEqual(firstUnsold); // all of them, in the same order, once
    const all = await roomEvents(leagueId);
    expect(all.at(-1)?.type).toBe('auction.finished');
    expect(all.filter((e) => e.type === 'auction.accelerated')).toHaveLength(1); // no third round
    for (const e of all) expect(ServerEvent.safeParse(e).success).toBe(true);

    // PostgreSQL: a second lot per re-offered player, numbered after the main sets.
    for (let i = 0; i < 100; i++) {
      const rows = await lotsOf(leagueId);
      if (rows.length === total + firstUnsold.length && rows.every((r) => r.status !== 'PENDING'))
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const rows = await lotsOf(leagueId);
    const round2 = rows.filter((r) => r.round === 2);
    expect(round2.map((r) => r.player_id)).toEqual(firstUnsold);
    expect(round2[0]?.lot_no).toBe(total + 1);
    expect(new Set(round2.map((r) => r.lot_id))).toEqual(secondLots);
    expect(round2.map((r) => r.status)).toEqual([
      'SOLD',
      ...Array(firstUnsold.length - 1).fill('UNSOLD'),
    ]);
    expect(
      rows.filter((r) => r.round === 1 && r.status === 'UNSOLD').map((r) => r.player_id),
    ).toEqual(firstUnsold);
  }, 60_000);

  it('with the setting off there is no accelerated round', async () => {
    const { leagueId } = await auction({ gap: 0 });
    await db.query('UPDATE league.leagues SET accelerated_round = false WHERE id = $1', [leagueId]);
    // The season froze the setting when its auction started (P2-05: a rebuild keeps the frozen
    // rules), so turn it off there too, then rebuild.
    await db.query(
      `UPDATE league.seasons SET ruleset = ruleset || '{"acceleratedRound": false}' WHERE league_id = $1`,
      [leagueId],
    );
    await valkey.del(...(await valkey.keys(`${prefix}:auc:${leagueId}:*`)));
    const creator = (
      await db.query<{ owner_id: string }>('SELECT owner_id FROM league.leagues WHERE id = $1', [
        leagueId,
      ])
    ).rows[0]?.owner_id as string;
    await startAuction({ db, engine }, leagueId, creator);
    await valkey.del(`${prefix}:auc:${leagueId}:bots`);
    await engine.pause(leagueId);
    await valkey.hset(`${prefix}:auc:${leagueId}:state`, 'status', 'RUNNING');
    let last: string[] = [];
    const total = (await auctionPool(db)).length;
    for (let i = 0; i < total + 10 && !last.includes('finished'); i++) {
      last = await step(leagueId);
      await valkey.zrem(engine.dueKey, leagueId);
    }
    expect(last).toContain('finished');
    expect((await roomEvents(leagueId)).some((e) => e.type === 'auction.accelerated')).toBe(false);
  }, 60_000);
});
