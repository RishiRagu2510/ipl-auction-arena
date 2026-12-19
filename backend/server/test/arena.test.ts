// The Arena record on the lot screen (ROADMAP P5-02; docs/adr/0050): each lot.opened carries the
// player's figures in this league's finished seasons and the next 3 lots' records; season 1 shows
// none. Season 1 is played to its Final, its retention released players into season 2's mini
// auction, whose lots are opened here. Real players from players.csv at their real base prices.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { roomRecord } from '@arena/auction';
import { type ArenaRecord, ServerEvent } from '@arena/contracts';
import { arenaRecords } from '@arena/league';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { startAuction } from '../src/services/auction';
import { closeRetention } from '../src/services/retention';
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
    ARCHIVE_DIR: mkdtempSync(join(tmpdir(), 'arena-lot-')),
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

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' };
  });
const squads = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 13, f * 13 + 13),
  ]);
})();

/** Ticks the auction until `count` lots have opened; returns their lot.opened events. */
async function openLots(leagueId: string, count: number) {
  const opened: Extract<ServerEvent, { type: 'lot.opened' }>[] = [];
  let seen = 0;
  for (let i = 0; i < 20_000 && opened.length < count; i++) {
    await app.engine.tick(leagueId);
    for (const e of (await app.roomEvents.after(leagueId, seen)) ?? []) {
      seen = e.seq;
      const ev = ServerEvent.parse(JSON.parse(e.json));
      if (ev.type === 'lot.opened') opened.push(ev);
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  return opened;
}

describe('the Arena record on the lot screen (P5-02)', () => {
  it("season 2 lots carry their players' season-1 records and the next 3 lots' records", async () => {
    const creator = await httpClient(app.url, inbox).player(
      'lot.creator@example.test',
      'Lot Creator',
    );
    const userId = ((await call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Lot league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId } = made.body as { leagueId: string };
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
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, creator)).status).toBe(
      204,
    );
    expect((await call('POST', `/api/leagues/${leagueId}/seasons`, creator)).status).toBe(201);
    const seasonId = (
      (await call('GET', `/api/leagues/${leagueId}`, creator)).body as { seasonId: string }
    ).seasonId;
    // Retention closes: bots keep good value, the creator's default applies; the rest are released.
    expect(await closeRetention({ db: app.db, events: app.roomEvents }, seasonId)).toBe(true);
    await startAuction(
      { db: app.db, engine: app.engine, timing: { timerMs: 60_000, gapMs: 0 } },
      leagueId,
      userId,
    );
    const record = await roomRecord(app.db, seasonId);
    const order = (record?.lots ?? []).map((l) => l.playerId);
    const expected = await arenaRecords(app.db, leagueId, order);
    // Released players who played season 1 are in the pool, with records.
    expect(order.filter((id) => expected.has(id)).length).toBeGreaterThan(10);

    // The first lot (the auction then waits on its 60-second timer; one lot is enough per test,
    // so the next lots are checked through preload).
    const [first] = await openLots(leagueId, 1);
    if (!first) throw new Error('no lot opened');
    const id = first.payload.player.playerId;
    expect(id).toBe(order[0]);
    const want = (pid: number) => (expected.get(pid) ?? null) as ArenaRecord | null;
    expect(first.payload.arenaRecord).toEqual(want(id));
    expect(first.payload.preload).toEqual(
      order.slice(1, 4).map((pid) => ({ playerId: pid, arenaRecord: want(pid) })),
    );
    // A record is the season's figures, and its career is their sum (one finished season here).
    for (const r of [...expected.values()].slice(0, 20)) {
      expect(r.seasons.map((s) => s.seasonNo)).toEqual([1]);
      const {
        seasonNo: _n,
        franchiseId: _f,
        ...s1
      } = r.seasons[0] as ArenaRecord['seasons'][number];
      expect(r.career).toEqual(s1);
    }
    // A reconnecting owner's room.state has the open lot's record too.
    const snap = await app.engine.snapshot(leagueId);
    expect(snap?.lot?.arenaRecord).toEqual(want(id));
    // Small enough to send with every lot (README: about 2 KB a record).
    for (const r of expected.values()) expect(JSON.stringify(r).length).toBeLessThan(2500);
  }, 120_000);

  it('season 1 lots have no Arena record ("No Arena matches yet")', async () => {
    const creator = await httpClient(app.url, inbox).player(
      'first.creator@example.test',
      'First Creator',
    );
    const userId = ((await call('GET', '/api/me', creator)).body as { userId: string }).userId;
    const made = await call('POST', '/api/leagues', creator, {
      name: 'First league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId } = made.body as { leagueId: string };
    await startAuction(
      { db: app.db, engine: app.engine, timing: { timerMs: 60_000, gapMs: 0 } },
      leagueId,
      userId,
    );
    const [first] = await openLots(leagueId, 1);
    expect(first?.payload.arenaRecord).toBeNull();
    expect(first?.payload.preload).toHaveLength(3);
    expect(first?.payload.preload.every((p) => p.arenaRecord === null)).toBe(true);
  }, 60_000);
});
