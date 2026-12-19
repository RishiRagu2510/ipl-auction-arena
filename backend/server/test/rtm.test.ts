// Right to match in the live auction (ROADMAP P2-04; owner decision 19 Dec 2026: the official IPL
// steps, 10 s per step = the league's bid timer; docs/adr/0033). Real Valkey and PostgreSQL with
// the real player pool. A league's season-1 room is started, then its live state is rebuilt as a
// mini auction: players released by franchise 2, which holds RTM cards (the pool builder, P2-05,
// will start mini auctions for real). Users are throwaway accounts on example.test.
import { randomBytes, randomUUID } from 'node:crypto';
import {
  AuctionEngine,
  type AuctionSetup,
  asBotPlayer,
  auctionOutcome,
  type BotState,
  decideBotRtm,
  LedgerWriter,
  roomRecord,
} from '@arena/auction';
import { auctionPool, ratingsVersion, roleRatings } from '@arena/catalog';
import { createLeague } from '@arena/league';
import {
  botAppetitePct,
  botUsesRtm,
  botValue,
  maxBid,
  nextBid,
  type RoleRatings,
} from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/client';
import { startAuction } from '../src/services/auction';
import { roomState } from '../src/services/room-state';
import { openValkey, type ValkeyClient } from '../src/valkey/client';
import { RoomEvents } from '../src/ws/room-events';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let db: Db;
let valkey: ValkeyClient;
let events: RoomEvents;
let engine: AuctionEngine;
let writer: LedgerWriter;
let roles: RoleRatings;
const prefix = `arena-rtm-${randomBytes(6).toString('hex')}`;

beforeAll(async () => {
  tdb = await testDatabase();
  db = await openDb(tdb.url);
  valkey = await openValkey();
  events = new RoomEvents(valkey, prefix);
  engine = new AuctionEngine(valkey, prefix, {
    stream: (id) => events.stream(id),
    seq: (id) => events.seqKey(id),
  });
  const own = valkey.duplicate();
  await own.connect();
  writer = new LedgerWriter(own, db, engine.ledgerKey, 'rtm-test', 1000);
  await writer.start();
  roles = (await roleRatings(db, (await ratingsVersion(db)) as string)) as RoleRatings;
}, 60_000);
afterAll(async () => {
  await writer.stop();
  const keys = await valkey.keys(`${prefix}:*`);
  if (keys.length) await valkey.del(...keys);
  valkey.disconnect();
  await db.close();
  await tdb.drop();
});

let n = 0;
async function user(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO identity.users (email) VALUES ($1) RETURNING id',
    [`rtm${++n}-${randomUUID().slice(0, 6)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}

const HOLDER = 2;
const WINNER = 3;
type Purses = Partial<Record<number, number>>;

/**
 * A league whose live auction is a mini auction: the first `released` lots' players were released
 * by franchise 2, which has `cards` RTM cards. Every franchise is run by a person unless `bots`.
 */
async function miniAuction(
  o: { cards?: number; released?: number; purses?: Purses; bots?: number[]; rtmMs?: number } = {},
) {
  const creator = await user();
  const { leagueId } = await createLeague(
    {
      db,
      attempts: {
        isBlocked: async () => false,
        recordFailure: async () => {},
        clearAccount: async () => {},
      },
    },
    creator,
    { name: `RTM ${++n}`, password: 'room password', franchiseId: 1 },
  );
  await db.query('UPDATE league.leagues SET bid_timer_seconds = 60 WHERE id = $1', [leagueId]);
  expect(await startAuction({ db, engine }, leagueId, creator)).toBe('started');
  const seasonId = (
    await db.query<{ id: string }>('SELECT id FROM league.seasons WHERE league_id = $1', [leagueId])
  ).rows[0]?.id as string;
  const record = (await roomRecord(db, seasonId)) as NonNullable<
    Awaited<ReturnType<typeof roomRecord>>
  >;
  const summaries = new Map((await auctionPool(db)).map((p) => [p.playerId, p.summary]));
  const lots = record.lots.map((l) => ({
    lotId: l.lotId,
    accId: randomUUID(),
    player: summaries.get(l.playerId) as NonNullable<ReturnType<typeof summaries.get>>,
  }));
  const setup: AuctionSetup = {
    seasonNo: 2,
    roomId: record.roomId,
    timerMs: 60_000,
    gapMs: 0,
    ...(o.rtmMs ? { rtmTimerMs: o.rtmMs } : {}),
    lotsClosed: 0,
    seed: record.seed,
    accelerated: false,
    round: 1,
    unsoldLots: [],
    franchises: Array.from({ length: 10 }, (_, i) => ({
      franchiseId: i + 1,
      purse: o.purses?.[i + 1] ?? 12500,
      squad: 0,
      overseas: 0,
      isBot: (o.bots ?? []).includes(i + 1),
      players: [],
      rtmCards: i + 1 === HOLDER ? (o.cards ?? 2) : 0,
    })),
    released: lots
      .slice(0, o.released ?? 6)
      .map((l) => ({ playerId: l.player.playerId, franchiseId: HOLDER })),
    lots,
  };
  await engine.clear(leagueId);
  expect(await engine.init(leagueId, setup)).toBe('started');
  return { leagueId, roomId: record.roomId, lots };
}

const stKey = (leagueId: string) => `${prefix}:auc:${leagueId}:state`;
const st = (leagueId: string) => valkey.hgetall(stKey(leagueId));
/** Runs out the current timer now (test clock) and ticks once. */
async function expire(leagueId: string): Promise<string> {
  await valkey.hset(stKey(leagueId), 'deadline', '0');
  return engine.tick(leagueId);
}
/** Opens the next lot and gets one bid on it from `franchiseId` at `amount` (default: base). */
async function bidOn(leagueId: string, franchiseId: number, amount?: number) {
  expect(await engine.tick(leagueId)).toBe('opened');
  const s = await st(leagueId);
  const r = await engine.bid(leagueId, {
    franchiseId,
    amount: amount ?? Number(s.base),
    seenSeq: Number(s.priceSeq),
    commandId: randomUUID(),
    lotId: s.lotId as string,
  });
  expect(r.kind).toBe('accepted');
  return { lotId: s.lotId as string, price: amount ?? Number(s.base) };
}
const rtm = (
  leagueId: string,
  lotId: string,
  franchiseId: number,
  action: 'use' | 'pass' | 'raise',
  amount?: number,
) =>
  engine
    .rtm(leagueId, {
      franchiseId,
      lotId,
      commandId: randomUUID(),
      action,
      ...(amount === undefined ? {} : { amount }),
    })
    .then((r) => (r.kind === 'accepted' ? 'accepted' : r.code));
async function roomEvents(leagueId: string, from = 0) {
  const rows = (await valkey.xrange(events.stream(leagueId), '-', '+')) as [string, string[]][];
  return rows
    .map(
      ([, f]) =>
        JSON.parse(f[1] as string) as {
          seq: number;
          type: string;
          payload: Record<string, unknown>;
        },
    )
    .filter((e) => e.seq > from);
}
const lastSeq = async (leagueId: string) => Number(await valkey.get(events.seqKey(leagueId)));
const purseOf = async (leagueId: string, f: number) =>
  Number(await valkey.hget(`${prefix}:auc:${leagueId}:fr`, `purse:${f}`));
const cardsOf = async (leagueId: string, f: number) =>
  Number(await valkey.hget(`${prefix}:auc:${leagueId}:fr`, `cards:${f}`));
const waitFor = async (check: () => Promise<boolean>, ms = 20_000) => {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe('the RTM steps', () => {
  it('pass, claim with no raise, raise and match, raise and decline; cards and purses follow', async () => {
    const { leagueId, roomId } = await miniAuction({ cards: 2 });
    const types = async (from: number) => (await roomEvents(leagueId, from)).map((e) => e.type);

    // Lot 1: the holder passes, the winner buys at his bid.
    let seq = await lastSeq(leagueId);
    const a = await bidOn(leagueId, WINNER);
    expect(await expire(leagueId)).toBe('rtm');
    const offered = (await roomEvents(leagueId, seq)).find((e) => e.type === 'rtm.offered');
    expect(offered?.payload).toMatchObject({
      lotId: a.lotId,
      franchiseId: HOLDER,
      winnerId: WINNER,
      price: a.price,
    });
    expect(await rtm(leagueId, a.lotId, HOLDER, 'pass')).toBe('accepted');
    expect(await types(seq)).toEqual([
      'lot.opened',
      'bid.placed',
      'rtm.offered',
      'rtm.decided',
      'lot.sold',
    ]);
    const sold1 = (await roomEvents(leagueId, seq)).at(-1);
    expect(sold1?.payload).toMatchObject({
      franchiseId: WINNER,
      price: a.price,
      source: 'AUCTION',
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(2);

    // Lot 2: the holder claims, the winner does not raise: the holder buys at the bid with a card.
    seq = await lastSeq(leagueId);
    const b = await bidOn(leagueId, WINNER);
    expect(await expire(leagueId)).toBe('rtm');
    expect(await rtm(leagueId, b.lotId, HOLDER, 'use')).toBe('accepted');
    expect((await st(leagueId)).rtm).toBe('RAISE');
    expect(await rtm(leagueId, b.lotId, WINNER, 'raise', 0)).toBe('accepted');
    expect(await types(seq)).toEqual([
      'lot.opened',
      'bid.placed',
      'rtm.offered',
      'rtm.claimed',
      'rtm.decided',
      'lot.sold',
    ]);
    expect((await roomEvents(leagueId, seq)).at(-1)?.payload).toMatchObject({
      franchiseId: HOLDER,
      price: b.price,
      source: 'RTM',
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(1);

    // Lot 3: claim, a raise of ₹1 Cr, the holder matches: it buys at the raise with its last card.
    seq = await lastSeq(leagueId);
    const c = await bidOn(leagueId, WINNER);
    await expire(leagueId);
    expect(await rtm(leagueId, c.lotId, HOLDER, 'use')).toBe('accepted');
    const raised = c.price + 100;
    expect(await rtm(leagueId, c.lotId, WINNER, 'raise', raised)).toBe('accepted');
    expect((await st(leagueId)).rtm).toBe('MATCH');
    expect(await rtm(leagueId, c.lotId, HOLDER, 'use')).toBe('accepted');
    expect(await types(seq)).toEqual([
      'lot.opened',
      'bid.placed',
      'rtm.offered',
      'rtm.claimed',
      'rtm.raised',
      'rtm.decided',
      'lot.sold',
    ]);
    expect((await roomEvents(leagueId, seq)).at(-1)?.payload).toMatchObject({
      franchiseId: HOLDER,
      price: raised,
      source: 'RTM',
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(0);

    // Lot 4: released by the holder, but it has no card left: no offer, the winner buys.
    seq = await lastSeq(leagueId);
    const d = await bidOn(leagueId, WINNER);
    expect(await expire(leagueId)).toBe('closed');
    expect(await types(seq)).toEqual(['lot.opened', 'bid.placed', 'lot.sold']);

    expect(await purseOf(leagueId, HOLDER)).toBe(12500 - b.price - raised);
    expect(await purseOf(leagueId, WINNER)).toBe(12500 - a.price - d.price);

    // PostgreSQL agrees: the RTM lots, the raise as the lot's last bid, and no mismatch.
    await waitFor(async () => (await valkey.xlen(engine.ledgerKey)) === 0);
    const lots = (
      await db.query<{ lot_no: number; franchise_id: number; price: number; rtm: boolean }>(
        "SELECT lot_no, franchise_id, price, rtm FROM auction.lots WHERE room_id = $1 AND status = 'SOLD' ORDER BY lot_no",
        [roomId],
      )
    ).rows;
    expect(lots).toEqual([
      { lot_no: 1, franchise_id: WINNER, price: a.price, rtm: false },
      { lot_no: 2, franchise_id: HOLDER, price: b.price, rtm: true },
      { lot_no: 3, franchise_id: HOLDER, price: raised, rtm: true },
      { lot_no: 4, franchise_id: WINNER, price: d.price, rtm: false },
    ]);
    const raise = (
      await db.query<{ franchise_id: number; amount: number }>(
        'SELECT franchise_id, amount FROM auction.bids WHERE room_id = $1 AND lot_no = 3 ORDER BY amount DESC LIMIT 1',
        [roomId],
      )
    ).rows[0];
    expect(raise).toEqual({ franchise_id: WINNER, amount: raised });
    const outcome = await auctionOutcome(db, roomId);
    expect(outcome?.mismatches).toEqual([]);
    expect(outcome?.sold.map((s) => s.source)).toEqual(['AUCTION', 'RTM', 'RTM', 'AUCTION']);
  });

  it('a declined raise goes to the winner and the card is kept', async () => {
    const { leagueId } = await miniAuction({ cards: 1 });
    const a = await bidOn(leagueId, WINNER);
    await expire(leagueId);
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('accepted');
    expect(await rtm(leagueId, a.lotId, WINNER, 'raise', a.price + 100)).toBe('accepted');
    expect(await rtm(leagueId, a.lotId, HOLDER, 'pass')).toBe('accepted');
    const sold = (await roomEvents(leagueId)).at(-1);
    expect(sold?.payload).toMatchObject({
      franchiseId: WINNER,
      price: a.price + 100,
      source: 'AUCTION',
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(1);
  });

  it('each step has its own timer: no answer passes, no raise lets the holder buy', async () => {
    const { leagueId } = await miniAuction({ cards: 3 });
    // Offer unanswered: the winner buys.
    const a = await bidOn(leagueId, WINNER);
    expect(await expire(leagueId)).toBe('rtm');
    const deadline = Number((await st(leagueId)).deadline);
    expect(deadline).toBeGreaterThan(Date.now() + 50_000); // the league's bid timer (60 s here)
    expect(await expire(leagueId)).toBe('closed');
    expect((await roomEvents(leagueId)).at(-1)?.payload).toMatchObject({
      franchiseId: WINNER,
      price: a.price,
    });
    // Claimed, the winner never raises: the holder buys at the bid.
    const b = await bidOn(leagueId, WINNER);
    await expire(leagueId);
    await rtm(leagueId, b.lotId, HOLDER, 'use');
    expect(await expire(leagueId)).toBe('closed');
    expect((await roomEvents(leagueId)).at(-1)?.payload).toMatchObject({
      franchiseId: HOLDER,
      price: b.price,
      source: 'RTM',
    });
    // Raised, the holder never matches: the winner buys at the raise.
    const c = await bidOn(leagueId, WINNER);
    await expire(leagueId);
    await rtm(leagueId, c.lotId, HOLDER, 'use');
    await rtm(leagueId, c.lotId, WINNER, 'raise', c.price + 100);
    expect(await expire(leagueId)).toBe('closed');
    expect((await roomEvents(leagueId)).at(-1)?.payload).toMatchObject({
      franchiseId: WINNER,
      price: c.price + 100,
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(2);
  });

  it('refuses every wrong step with its reason', async () => {
    const { leagueId } = await miniAuction({ cards: 2, purses: { [WINNER]: 1000 } });
    const a = await bidOn(leagueId, WINNER);
    // Before the RTM steps there is nothing to decide.
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('RTM_NOT_ALLOWED');
    await expire(leagueId);
    const s = await st(leagueId);
    // Bidding is over.
    const late = await engine.bid(leagueId, {
      franchiseId: 4,
      amount: nextBid(a.price),
      seenSeq: Number(s.priceSeq),
      commandId: randomUUID(),
      lotId: a.lotId,
    });
    expect(late).toMatchObject({ kind: 'rejected', code: 'LOT_CLOSED' });
    expect(await rtm(leagueId, a.lotId, WINNER, 'use')).toBe('RTM_NOT_ALLOWED'); // not the holder
    expect(await rtm(leagueId, a.lotId, HOLDER, 'raise', 300)).toBe('RTM_NOT_ALLOWED'); // not the raise step
    expect(await rtm(leagueId, randomUUID(), HOLDER, 'use')).toBe('LOT_CLOSED');
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('accepted');
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('RTM_NOT_ALLOWED'); // the winner's turn
    expect(await rtm(leagueId, a.lotId, WINNER, 'raise', a.price)).toBe('NOT_NEXT_INCREMENT');
    const cap = maxBid({ purse: 1000, squadSize: 0 });
    expect(await rtm(leagueId, a.lotId, WINNER, 'raise', cap + 5)).toBe('ABOVE_MAX_BID');
    // A person may not take a bot's step, nor a bot a person's.
    expect(
      (
        await engine.rtm(
          leagueId,
          {
            franchiseId: WINNER,
            lotId: a.lotId,
            commandId: randomUUID(),
            action: 'raise',
            amount: 0,
          },
          true,
        )
      ).kind,
    ).toBe('rejected');
    // The room shows the step on entry.
    const state = await roomState(db, leagueId, engine);
    expect(state?.lot?.rtm).toEqual({
      step: 'RAISE',
      holderId: HOLDER,
      winnerId: WINNER,
      price: a.price,
    });
    expect(state?.franchises.find((f) => f.franchiseId === HOLDER)).toMatchObject({ rtmCards: 2 });
    // A repeated command gets the first answer and does nothing more.
    const id = randomUUID();
    const once = await engine.rtm(leagueId, {
      franchiseId: WINNER,
      lotId: a.lotId,
      commandId: id,
      action: 'raise',
      amount: cap,
    });
    expect(once.kind).toBe('accepted');
    expect(
      await engine.rtm(leagueId, {
        franchiseId: WINNER,
        lotId: a.lotId,
        commandId: id,
        action: 'raise',
        amount: cap,
      }),
    ).toEqual(once);
    expect((await st(leagueId)).price).toBe(String(cap));
  });

  it('no offer when the holder could not pay; a raise beyond its reach goes straight to the winner', async () => {
    const { leagueId } = await miniAuction({ cards: 2 });
    // The holder (0 players) may pay at most its purse less ₹30L for each of 17 more slots.
    const holderCanPay = (top: number) =>
      valkey.hset(`${prefix}:auc:${leagueId}:fr`, `purse:${HOLDER}`, String(top + 17 * 30));
    // A winning bid one step above what the holder could pay: no offer at all.
    const a = await bidOn(leagueId, WINNER);
    await holderCanPay(a.price - 5);
    expect(maxBid({ purse: a.price - 5 + 17 * 30, squadSize: 0 })).toBe(a.price - 5);
    expect(await expire(leagueId)).toBe('closed');
    expect((await roomEvents(leagueId)).at(-1)?.payload).toMatchObject({
      franchiseId: WINNER,
      source: 'AUCTION',
    });
    // A bid it can pay is offered; the winner's raise beyond the holder's reach ends the lot at once.
    const b = await bidOn(leagueId, WINNER);
    await holderCanPay(b.price + 50);
    expect(await expire(leagueId)).toBe('rtm');
    await rtm(leagueId, b.lotId, HOLDER, 'use');
    const seq = await lastSeq(leagueId);
    expect(await rtm(leagueId, b.lotId, WINNER, 'raise', b.price + 55)).toBe('accepted');
    expect((await roomEvents(leagueId, seq)).map((e) => e.type)).toEqual([
      'rtm.raised',
      'rtm.decided',
      'lot.sold',
    ]);
    expect((await roomEvents(leagueId)).at(-1)?.payload).toMatchObject({
      franchiseId: WINNER,
      price: b.price + 55,
    });
    expect(await cardsOf(leagueId, HOLDER)).toBe(2);
  });

  it('a step lasts the auction’s own RTM time when one is set (development clock)', async () => {
    const { leagueId } = await miniAuction({ cards: 1, rtmMs: 5000 });
    await bidOn(leagueId, WINNER);
    const before = Date.now();
    expect(await expire(leagueId)).toBe('rtm');
    const left = Number((await st(leagueId)).deadline) - before;
    expect(left).toBeGreaterThan(4000);
    expect(left).toBeLessThan(6500);
  });

  it('pausing keeps the step and its time left', async () => {
    const { leagueId } = await miniAuction({ cards: 1 });
    const a = await bidOn(leagueId, WINNER);
    await expire(leagueId);
    expect(await engine.pause(leagueId)).toBe('paused');
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('AUCTION_PAUSED');
    expect(await engine.resume(leagueId)).toBe('resumed');
    const s = await st(leagueId);
    expect(s.rtm).toBe('OFFER');
    expect(Number(s.deadline)).toBeGreaterThan(Date.now() + 50_000);
    expect(await rtm(leagueId, a.lotId, HOLDER, 'use')).toBe('accepted');
  });
});

describe('bots and RTM', () => {
  it('a bot holder uses its card when the price is within its value; a person’s step gets no bot move', async () => {
    const { leagueId } = await miniAuction({ cards: 2, bots: [HOLDER, WINNER] });
    await bidOn(leagueId, 4); // person 4 wins the bidding on a player bot 2 released
    await expire(leagueId);
    const state = (await engine.botState(leagueId)) as BotState;
    const offer = { step: 'OFFER' as const, holderId: HOLDER, winnerId: 4, price: state.lot.price };
    expect(state.lot.rtm).toEqual(offer);
    const holder = state.franchises.find((f) => f.franchiseId === HOLDER);
    const view = {
      purse: holder?.purse ?? 0,
      squad: [],
      lot: asBotPlayer(state.lot.player, roles),
      appetitePct: botAppetitePct(state.seed, HOLDER),
      roles,
      poolAverageBase: state.poolAverageBase,
    };
    expect(decideBotRtm(state, roles)).toEqual({
      franchiseId: HOLDER,
      action: botUsesRtm({ ...view, price: state.lot.price }) ? 'use' : 'pass',
    });
    // The raise is person 4's to make: no bot decision.
    expect(
      decideBotRtm({ ...state, lot: { ...state.lot, rtm: { ...offer, step: 'RAISE' } } }, roles),
    ).toBeNull();
    // A bot winner raises to its own value when that is above the next step, else not at all.
    const asWinner = {
      ...state,
      lot: {
        ...state.lot,
        rtm: { ...offer, holderId: 4, winnerId: HOLDER, step: 'RAISE' as const },
      },
    };
    const { value } = botValue(view);
    const r = decideBotRtm(asWinner, roles);
    expect(r).toEqual({
      franchiseId: HOLDER,
      action: 'raise',
      amount:
        value >= nextBid(state.lot.price)
          ? Math.min(value, maxBid({ purse: view.purse, squadSize: 0 }))
          : 0,
    });
    // The worker plays the bot's real step through the engine.
    const d = decideBotRtm(state, roles);
    if (d)
      expect(
        await rtm(leagueId, state.lot.lotId, HOLDER, d.action === 'use' ? 'use' : 'pass').catch(
          () => 'x',
        ),
      ).toBe('FORBIDDEN');
    if (d)
      expect(
        (
          await engine.rtm(
            leagueId,
            { ...d, lotId: state.lot.lotId, commandId: randomUUID() },
            true,
          )
        ).kind,
      ).toBe('accepted');
  });
});
