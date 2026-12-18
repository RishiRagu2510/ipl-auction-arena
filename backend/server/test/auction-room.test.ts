// The auction in a live room (P1-07): the creator starts it, members bid over the WebSocket, a
// refused bid answers only its bidder, and an auction Valkey lost is rebuilt from PostgreSQL.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient, type Msg, openSocket, type Socket } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let server: Running;
const inbox = new Map<string, string>();
let prefix: string;

beforeAll(async () => {
  tdb = await testDatabase();
  prefix = `arena-test-${randomBytes(6).toString('hex')}`;
  const env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: prefix,
    LEDGER_CLAIM_IDLE_SECONDS: '1',
  };
  server = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    {
      env,
      email: { sendSignInCode: async (to, code) => void inbox.set(to, code) },
      logger: false,
      botThinkMs: () => 600_000, // bots stay quiet here; bots.test.ts covers them
    },
  );
}, 60_000);
afterAll(async () => {
  const keys = await server.valkey.keys(`${prefix}:*`);
  if (keys.length) await server.valkey.del(...keys);
  await server?.stop();
  await tdb?.drop();
});

const api = () => httpClient(server.url, inbox);
const ws = () => server.url.replace('http', 'ws');
async function seated(cookie: string, leagueId: string): Promise<{ s: Socket; state: Msg }> {
  const s = await openSocket(ws(), cookie);
  const { seatToken } = (await api().call('POST', `/api/leagues/${leagueId}/seat`, cookie)).body;
  s.send('room.enter', { seatToken });
  return { s, state: await s.nextOf('room.state') };
}

describe('the auction over the WebSocket', () => {
  it('creator starts; members bid; everyone sees accepted bids; a refused bid answers its bidder only', async () => {
    const creator = await api().player('auction.creator@example.test', 'Creator');
    const { leagueId, roomCode } = (
      await api().call('POST', '/api/leagues', creator, {
        name: 'Live auction',
        password: 'room password',
        franchiseId: 1,
      })
    ).body;
    const member = await api().player('auction.member@example.test', 'Member');
    await api().call('POST', '/api/leagues/join', member, {
      roomCode,
      password: 'room password',
      franchiseId: 6,
    });
    await server.db.query('UPDATE league.leagues SET bid_timer_seconds = 60 WHERE id = $1', [
      leagueId,
    ]);

    const c = await seated(creator, leagueId);
    const m = await seated(member, leagueId);
    expect(c.state.payload.phase).toBe('SETUP');

    m.s.send('auction.start', {});
    expect((await m.s.nextOf('error')).payload.code).toBe('NOT_CREATOR');
    c.s.send('auction.start', {});
    const opened = await m.s.nextOf('lot.opened');
    expect((await c.s.nextOf('lot.opened')).seq).toBe(opened.seq);
    const lotId = opened.payload.lotId as string;
    const player = opened.payload.player as { basePrice: number; name: string };
    expect(player.name.length).toBeGreaterThan(0); // a real name from players.csv

    m.s.send('bid', { lotId, amount: player.basePrice, seenSeq: opened.seq });
    const placed = await c.s.nextOf('bid.placed');
    expect(placed.payload).toMatchObject({ lotId, franchiseId: 6, amount: player.basePrice });
    expect((await m.s.nextOf('bid.placed')).seq).toBe(placed.seq);

    c.s.send('bid', { lotId, amount: player.basePrice, seenSeq: opened.seq }); // too late: the price moved
    const refused = await c.s.nextOf('bid.rejected');
    expect(refused.payload).toMatchObject({
      code: 'STALE_BID',
      current: { amount: player.basePrice, seq: placed.seq },
    });
    m.s.send('ping', { clientTime: Date.now() });
    await m.s.nextOf('pong');
    expect(m.s.received.some((x) => x.type === 'bid.rejected')).toBe(false); // only the bidder hears it

    // Re-entering shows the live lot, the price and who leads.
    const again = await seated(creator, leagueId);
    expect(again.state.payload).toMatchObject({
      phase: 'AUCTION',
      lot: { lotId, current: { franchiseId: 6, amount: player.basePrice } },
    });

    await c.s.nextOf('seat.moved'); // the newer connection took the creator's seat
    expect(await c.s.closed).toBe(4409);
    again.s.send('auction.pause', {});
    await m.s.nextOf('auction.paused');
    m.s.send('bid', { lotId, amount: player.basePrice + 5, seenSeq: placed.seq });
    expect((await m.s.nextOf('bid.rejected')).payload.code).toBe('AUCTION_PAUSED');
    again.s.send('auction.resume', {});
    const resumed = await m.s.nextOf('auction.resumed');
    expect(resumed.payload.deadline as number).toBeGreaterThan(Date.now());
    for (const s of [m.s, again.s]) s.ws.close();
  }, 30_000);

  it('an auction Valkey lost is rebuilt from PostgreSQL: sold lots stay sold, purses follow', async () => {
    const creator = await api().player('rebuild.creator@example.test', 'Rebuilder');
    const { leagueId } = (
      await api().call('POST', '/api/leagues', creator, {
        name: 'Rebuilt auction',
        password: 'room password',
        franchiseId: 2,
      })
    ).body;
    await server.db.query(
      'UPDATE league.leagues SET bid_timer_seconds = 5, lot_gap_seconds = 0 WHERE id = $1',
      [leagueId],
    );
    const c = await seated(creator, leagueId);
    c.s.send('auction.start', {});
    const opened = await c.s.nextOf('lot.opened');
    const base = (opened.payload.player as { basePrice: number }).basePrice;
    c.s.send('bid', { lotId: opened.payload.lotId, amount: base, seenSeq: opened.seq });
    const sold = await c.s.nextOf('lot.sold', 15_000);
    expect(sold.payload).toMatchObject({ franchiseId: 2, price: base });
    await c.s.nextOf('lot.opened');
    c.s.send('auction.pause', {});
    await c.s.nextOf('auction.paused');
    await new Promise<void>((resolve) => {
      const check = async () =>
        (
          await server.db.query(
            "SELECT 1 FROM auction.lots WHERE lot_id = $1 AND status = 'SOLD'",
            [sold.payload.lotId],
          )
        ).rows.length
          ? resolve()
          : setTimeout(check, 50);
      void check();
    });

    // Valkey loses the auction (for example a restart without persistence).
    const lost = await server.valkey.keys(`${prefix}:auc:${leagueId}:*`);
    await server.valkey.del(...lost);
    c.s.send('auction.start', {});
    const reopened = await c.s.nextOf('lot.opened', 10_000);
    expect(reopened.payload.lotId).not.toBe(sold.payload.lotId); // the sold lot is not offered again
    c.s.send('auction.pause', {});
    await c.s.nextOf('auction.paused');
    const again = await seated(creator, leagueId);
    const mine = (
      again.state.payload.franchises as { franchiseId: number; purse: number; squadSize: number }[]
    ).find((f) => f.franchiseId === 2);
    expect(mine).toMatchObject({ purse: 12000 - base, squadSize: 1 });
    again.s.ws.close();
  }, 40_000);
});
