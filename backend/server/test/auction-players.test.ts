// The room's players list (owner request, 20 December 2026): upcoming, on the block, sold and
// unsold, set by set in the exact lot order.
import { randomBytes } from 'node:crypto';
import type { PlayerSummary } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { startAuction } from '../src/services/auction';
import { auctionPlayers, type LotRecord } from '../src/services/auction-players';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const summary = (playerId: number, auctionSet: number): PlayerSummary => ({
  playerId,
  name: `Player ${playerId}`,
  role: 'BAT',
  country: 'India',
  isOverseas: false,
  isCapped: true,
  basePrice: 200,
  auctionSet,
  setCode: `S${auctionSet}`,
});
const lot = (lotNo: number, playerId: number, extra: Partial<LotRecord> = {}): LotRecord => ({
  lotNo,
  lotId: `lot-${lotNo}`,
  playerId,
  round: 1,
  status: 'PENDING',
  franchiseId: null,
  price: null,
  rtm: false,
  ...extra,
});

describe('the list', () => {
  const summaries = new Map([1, 2, 3, 4].map((id) => [id, summary(id, id <= 2 ? 1 : 2)]));

  it('marks sold, unsold, the lot on the block and upcoming, in lot order', () => {
    const list = auctionPlayers(
      [
        lot(3, 3),
        lot(1, 1, { status: 'SOLD', franchiseId: 6, price: 450, rtm: true }),
        lot(2, 2, { status: 'UNSOLD' }),
        lot(4, 4),
      ],
      summaries,
      'lot-3',
    );
    expect(list.map((p) => [p.lotNo, p.player.playerId, p.status])).toEqual([
      [1, 1, 'SOLD'],
      [2, 2, 'UNSOLD'],
      [3, 3, 'ON_BLOCK'],
      [4, 4, 'UPCOMING'],
    ]);
    expect(list[0]).toMatchObject({ franchiseId: 6, price: 450, rtm: true });
    expect(list[1]).toMatchObject({ franchiseId: null, price: null, rtm: false });
  });

  it('shows each player once, at his latest lot: unsold, then back in the accelerated round', () => {
    const list = auctionPlayers(
      [lot(1, 1, { status: 'UNSOLD' }), lot(5, 1, { round: 2 })],
      summaries,
      null,
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ lotNo: 5, round: 2, status: 'UPCOMING' });
  });
});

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

describe('GET /api/leagues/:id/auction/players', () => {
  it('members see every player set by set, with the first lot closed and the next on the block', async () => {
    const api = httpClient(app.url, inbox);
    const creator = await api.player('list@example.test', 'Lister');
    const userId = ((await api.call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const { leagueId } = (
      await api.call('POST', '/api/leagues', creator, {
        name: 'List league',
        password: 'room password',
        franchiseId: 6,
      })
    ).body as { leagueId: string };
    const before = await api.call('GET', `/api/leagues/${leagueId}/auction/players`, creator);
    expect(before.status).toBe(200);
    expect(before.body.players).toEqual([]); // nothing before the auction starts

    await startAuction(
      { db: app.db, engine: app.engine, timing: { timerMs: 300, gapMs: 0 } },
      leagueId,
      userId,
    );
    // Run the clock until the first lot has closed (no bids: unsold) and the second is open.
    const lots = async () =>
      (await api.call('GET', `/api/leagues/${leagueId}/auction/players`, creator)).body as {
        round: number;
        unsoldReturn: boolean;
        players: {
          lotNo: number;
          status: string;
          player: { auctionSet: number; setCode: string };
        }[];
      };
    for (let i = 0; i < 100; i++) {
      await app.engine.tick(leagueId);
      const l = await lots();
      if (l.players[0]?.status === 'UNSOLD' && l.players[1]?.status === 'ON_BLOCK') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const list = await lots();
    expect(list.round).toBe(1);
    expect(list.unsoldReturn).toBe(true); // the accelerated round is on by default
    expect(list.players.length).toBeGreaterThan(200);
    expect(list.players.slice(0, 3).map((p) => p.status)).toEqual([
      'UNSOLD',
      'ON_BLOCK',
      'UPCOMING',
    ]);
    expect(list.players.slice(2).every((p) => p.status === 'UPCOMING')).toBe(true);
    // In lot order: capped sets by number, then uncapped sets by number (owner, 20 December 2026).
    const ranks = list.players.map(
      (p) => (p.player.setCode.startsWith('U') ? 1000 : 0) + p.player.auctionSet,
    );
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(list.players.findIndex((p) => p.player.setCode.startsWith('U'))).toBeGreaterThan(
      list.players.findLastIndex((p) => !p.player.setCode.startsWith('U')),
    );
    const nos = list.players.map((p) => p.lotNo);
    expect(nos).toEqual([...nos].sort((a, b) => a - b));

    // Not a member: refused.
    const stranger = await api.player('stranger.list@example.test', 'Stranger');
    const refused = await api.call('GET', `/api/leagues/${leagueId}/auction/players`, stranger);
    expect([refused.status, refused.body.error.code]).toEqual([404, 'NOT_A_MEMBER']);
  }, 60_000);
});
