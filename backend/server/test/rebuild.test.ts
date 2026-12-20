// An auction rebuilt after Valkey lost everything (ROADMAP P7-02 restore drill; docs/adr/0056).
// The drill found bids accepted after a rebuild missing from PostgreSQL: the room's event counter
// restarted at 0 in the empty Valkey, so new bids took sequence numbers the ledger already held
// and were turned away. A rebuild now continues the counter after the ledger's last bid.
import { randomBytes, randomUUID } from 'node:crypto';
import { SEQ_STEP_AFTER_REBUILD } from '@arena/auction';
import { nextBid } from '@arena/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { startAuction } from '../src/services/auction';
import { httpClient } from './support/client';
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
  // The worker role runs the ledger writer, which copies accepted bids to PostgreSQL.
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    { env, email, logger: false, auctionWorker: { botPollMs: 3_600_000 } },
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
const stored = async (roomId: string) =>
  (
    await app.db.query<{ id: string; room_seq: string }>(
      'SELECT id, room_seq FROM auction.bids WHERE room_id = $1 ORDER BY room_seq',
      [roomId],
    )
  ).rows;
async function until(check: () => Promise<boolean>, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('an auction rebuilt after Valkey lost everything', () => {
  it('keeps every bid: new ones continue after the ledger, none is turned away', async () => {
    const creator = await httpClient(app.url, inbox).player('rebuild@example.test', 'Rebuild');
    const userId = ((await call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const { leagueId } = (
      await call('POST', '/api/leagues', creator, {
        name: 'Rebuild league',
        password: 'room password',
        franchiseId: 6,
      })
    ).body as { leagueId: string };
    const deps = { db: app.db, engine: app.engine, timing: { timerMs: 60_000, gapMs: 0 } };
    await startAuction(deps, leagueId, userId);
    const bidOnce = async (franchiseId: number) => {
      let state = await app.engine.botState(leagueId);
      for (let i = 0; !state && i < 50; i++) {
        await app.engine.tick(leagueId);
        state = await app.engine.botState(leagueId);
      }
      if (!state) throw new Error('no open lot');
      const amount = state.lot.price > 0 ? nextBid(state.lot.price) : state.lot.player.basePrice;
      const r = await app.engine.bid(
        leagueId,
        {
          franchiseId,
          amount,
          seenSeq: state.lot.priceSeq,
          commandId: randomUUID(),
          lotId: state.lot.lotId,
        },
        true,
      );
      expect(r).toMatchObject({ kind: 'accepted' });
    };
    // Two bids, written to the ledger.
    await bidOnce(1);
    await bidOnce(2);
    const roomId = (
      await app.db.query<{ id: string }>(
        `SELECT r.id FROM auction.rooms r JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1`,
        [leagueId],
      )
    ).rows[0]?.id as string;
    await until(async () => (await stored(roomId)).length === 2);
    const before = Math.max(...(await stored(roomId)).map((b) => Number(b.room_seq)));

    // Valkey loses everything: the auction's state, the room's events and its counter.
    const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*${leagueId}*`);
    await app.valkey.del(...keys);
    expect(await app.engine.exists(leagueId)).toBe(false);

    // The creator presses Start: the auction is rebuilt from PostgreSQL; bidding goes on.
    expect(await startAuction(deps, leagueId, userId)).toBe('started');
    await bidOnce(3);
    await until(async () => (await stored(roomId)).length === 3);
    const rows = await stored(roomId);
    // It continues past the ledger, a wide step on, so clients see it as newer than anything before.
    expect(Number(rows.at(-1)?.room_seq)).toBeGreaterThan(before + SEQ_STEP_AFTER_REBUILD);
  }, 60_000);
});

describe('a room stored by an older version', () => {
  it('keeps running when its lots were saved before the Arena record (7 parts, P5-02)', async () => {
    const creator = await httpClient(app.url, inbox).player('older@example.test', 'Older');
    const userId = ((await call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const { leagueId } = (
      await call('POST', '/api/leagues', creator, {
        name: 'Older room league',
        password: 'room password',
        franchiseId: 6,
      })
    ).body as { leagueId: string };
    const deps = { db: app.db, engine: app.engine, timing: { timerMs: 60_000, gapMs: 0 } };
    await startAuction(deps, leagueId, userId);
    // Rewrite every stored lot the way the engine wrote them before 19 December: no arena part.
    const key = `${env.VALKEY_PREFIX}:auc:${leagueId}:lots`;
    const lots = (await app.valkey.lrange(key, 0, -1)) as string[];
    expect(lots.length).toBeGreaterThan(4);
    const old = lots.map((e) => {
      const parts = e.split('|');
      return [...parts.slice(0, 6), parts.slice(7).join('|')].join('|');
    });
    await app.valkey.del(key);
    await app.valkey.rpush(key, ...old);

    // The first lot opens (with its next three preloaded), the room reads it, and a bid lands.
    let state = await app.engine.botState(leagueId);
    for (let i = 0; !state && i < 50; i++) {
      expect(await app.engine.tick(leagueId)).not.toMatch(/ERR/);
      state = await app.engine.botState(leagueId);
    }
    expect(state).not.toBeNull();
    const snap = await app.engine.snapshot(leagueId);
    expect(snap?.lot?.player.playerId).toBe(state?.lot.player.playerId);
    expect(snap?.lot?.arenaRecord).toBeNull();
    const r = await app.engine.bid(
      leagueId,
      {
        franchiseId: 1,
        amount: state?.lot.player.basePrice as number,
        seenSeq: state?.lot.priceSeq as number,
        commandId: randomUUID(),
        lotId: state?.lot.lotId as string,
      },
      true,
    );
    expect(r).toMatchObject({ kind: 'accepted' });
  }, 60_000);
});
