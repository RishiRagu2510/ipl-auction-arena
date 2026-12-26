// Match predictions (docs/adr/0074): picks before a match starts, hidden until then, points after;
// never the other side in one's own match. Real players at their base prices (players.csv);
// throwaway example.test accounts.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MatchesView, Predictions } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { deleteAccount } from '../src/services/accounts';
import { canPredict } from '../src/services/predictions';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
let env: Record<string, string>;
const inbox = new Map<string, string>();

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    DEV_LINEUP_MS: '600000',
    DEV_READY_MS: '600000',
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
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
const member = (name: string) =>
  httpClient(app.url, inbox).player(
    `${name.toLowerCase()}.${randomBytes(3).toString('hex')}@example.test`,
    name,
  );
const code = (r: { body: unknown }) => (r.body as { error: { code: string } }).error.code;

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','))
  .map((c) => ({ id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' }));
const overseas = players.filter((p) => p.overseas);
const home = players.filter((p) => !p.overseas);

describe('canPredict', () => {
  const f = { matchday: 2, status: 'SCHEDULED' as const };
  const stage = (over: object) => ({
    status: 'RUNNING' as const,
    matchday: 2,
    step: 'LINEUPS' as const,
    deadline: 100,
    remainingMs: null,
    ...over,
  });
  it('is open until the ready check ends, and never opens again', () => {
    const at = (over: object, now = 50) => canPredict('LEAGUE_STAGE', stage(over), f, now);
    expect(canPredict('LEAGUE_STAGE', null, f, 50)).toBe(true);
    expect(at({ matchday: 1, step: 'PLAYING' })).toBe(true);
    expect(at({})).toBe(true);
    expect(at({ step: 'READY' })).toBe(true);
    expect(at({ step: 'READY' }, 100)).toBe(false);
    // Paused with no time left: others' picks may have been seen already.
    expect(at({ step: 'READY', status: 'PAUSED', deadline: null, remainingMs: 0 })).toBe(false);
    expect(at({ step: 'READY', status: 'PAUSED', deadline: null, remainingMs: 9 })).toBe(true);
    expect(at({ step: 'PLAYING' })).toBe(false);
    expect(at({ matchday: 3 })).toBe(false);
    expect(canPredict('ARCHIVED', stage({}), f, 50)).toBe(false);
  });
});

describe('predictions in a season', () => {
  it('hides picks until the matches start, then scores them; the season is untouched', async () => {
    const [asha, bala, other] = [
      await member('Asha'),
      await member('Bala'),
      await member('Chitra'),
    ];
    const made = await call('POST', '/api/leagues', asha, {
      name: 'Prediction league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
    await call('POST', '/api/leagues/join', bala, {
      roomCode,
      password: 'room password',
      franchiseId: 2,
    });
    await app.db.transaction(async (tx) => {
      for (let f = 0; f < 10; f++)
        for (const p of [...overseas.slice(f * 6, f * 6 + 6), ...home.slice(f * 12, f * 12 + 12)])
          await tx.query(
            `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
             VALUES ($1, $2, $3, 1, $4, 'AUCTION')`,
            [leagueId, f + 1, p.id, p.base],
          );
      await tx.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
        leagueId,
      ]);
    });
    const seasonId = (await call('GET', `/api/leagues/${leagueId}`, asha)).body.seasonId as string;
    const url = `/api/seasons/${seasonId}/predictions`;
    const see = async (who: string) => (await call('GET', url, who)).body as Predictions;
    const put = (who: string, matchNo: number, pick: number) =>
      call('PUT', `${url}/${matchNo}`, who, { pick });
    expect(code(await call('GET', url, other))).toBe('NOT_A_MEMBER');
    await call('POST', `/api/seasons/${seasonId}/matches/start`, asha);

    const v = await see(asha);
    const day1 = v.open.filter((m) => m.matchday === 1);
    expect(day1.length).toBeGreaterThan(0);
    expect(v.open.length).toBe(20); // every league match, from the first day
    const mine = v.open.find((m) => m.onlyTeam === 6) as Predictions['open'][number];
    const rival = mine.home === 6 ? mine.away : mine.home;
    expect(code(await put(asha, mine.matchNo, rival))).toBe('PREDICT_OWN_TEAM');
    expect((await put(asha, mine.matchNo, 6)).status).toBe(204);
    const m = day1.find((x) => x.onlyTeam === null) as Predictions['open'][number];
    const stranger = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((x) => x !== m.home && x !== m.away);
    expect(code(await put(asha, m.matchNo, stranger as number))).toBe('VALIDATION_FAILED');
    expect(code(await put(other, m.matchNo, m.home))).toBe('NOT_A_MEMBER');
    expect((await put(asha, m.matchNo, m.away)).status).toBe(204);
    expect((await put(asha, m.matchNo, m.home)).status).toBe(204); // changed
    const balaCan = (await see(bala)).open.find((x) => x.matchNo === m.matchNo);
    const balas = balaCan?.onlyTeam ?? m.away;
    expect((await put(bala, m.matchNo, balas)).status).toBe(204);

    // Before it starts: only my own pick is told.
    const before = await see(bala);
    expect(before.open.find((x) => x.matchNo === m.matchNo)?.mine).toBe(balas);
    expect(before.closed).toEqual([]);
    expect((await see(asha)).open.find((x) => x.matchNo === m.matchNo)?.mine).toBe(m.home);

    // The rest of the season is simulated: everything closes, and the points follow the results.
    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, asha)).status).toBe(204);
    expect(code(await put(asha, m.matchNo, m.away))).toBe('PREDICTIONS_CLOSED');
    const after = await see(bala);
    expect(after.open).toEqual([]);
    const shown = after.closed.find((x) => x.matchNo === m.matchNo);
    expect(shown?.picks).toHaveLength(2);
    expect(shown?.picks).toContainEqual({ ownerName: 'Asha', pick: m.home, isMe: false });
    const results = (
      (await call('GET', `/api/seasons/${seasonId}/matches`, asha)).body as MatchesView
    ).results;
    const won = (matchNo: number) => results.find((r) => r.matchNo === matchNo)?.winner;
    const points = Number(won(m.matchNo) === m.home) + Number(won(mine.matchNo) === 6);
    expect(after.table.find((r) => r.ownerName === 'Asha')).toMatchObject({
      points,
      right: points,
      picked: mine.matchNo === m.matchNo ? 1 : 2,
      isMe: false,
    });

    // An account's picks go with it.
    const { rows } = await app.db.query<{ id: string }>(
      `SELECT user_id AS id FROM identity.user_profiles WHERE display_name = 'Bala'`,
    );
    await deleteAccount(app.db, rows[0]?.id as string);
    expect((await see(asha)).table.map((r) => r.ownerName)).toEqual(['Asha']);
  }, 90_000);
});
