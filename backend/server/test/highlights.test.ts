// The season's story (docs/adr/0075): the race, milestones and team of the season agree with the table
// and the scorecards. Real players at their base prices (players.csv); throwaway accounts.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Highlights, Scorecard, SeasonTable } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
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
    DEV_LINEUP_MS: '2000',
    DEV_READY_MS: '2000',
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

describe('the season so far', () => {
  it('tells the race before the end, then the milestones and the team of the season', async () => {
    const [asha, other] = [await member('Asha'), await member('Chitra')];
    const made = await call('POST', '/api/leagues', asha, {
      name: 'Story league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId } = made.body as { leagueId: string };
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
    const see = async () =>
      (await call('GET', `/api/seasons/${seasonId}/highlights`, asha)).body as Highlights;
    expect(code(await call('GET', `/api/seasons/${seasonId}/highlights`, other))).toBe(
      'NOT_A_MEMBER',
    );
    await call('POST', `/api/seasons/${seasonId}/matches/start`, asha);
    expect(await see()).toEqual({
      seasonNo: 1,
      myFranchise: 6,
      race: [],
      milestones: [],
      team: [],
    });

    // The first matchday plays by itself; then a pause.
    await expect
      .poll(async () => (await see()).race.length, { timeout: 30_000, interval: 200 })
      .toBe(10);
    await call('POST', `/api/seasons/${seasonId}/matches/pause`, asha);
    const early = await see();
    expect(early.race.map((r) => r.table).join('')).toBe('AAAAABBBBB');
    expect(early.race.every((r) => r.left >= 1 && r.left <= 4)).toBe(true);
    expect(early.team).toEqual([]);

    expect((await call('POST', `/api/leagues/${leagueId}/seasons/finish`, asha)).status).toBe(204);
    const h = await see();
    const table = (await call('GET', `/api/seasons/${seasonId}/table`, asha)).body as SeasonTable;
    const through = [...(table.tables?.A ?? []), ...(table.tables?.B ?? [])]
      .filter((r) => r.qualified)
      .map((r) => r.franchiseId);
    expect(h.race.filter((r) => r.status === 'THROUGH').map((r) => r.franchiseId)).toEqual(through);
    expect(h.race.filter((r) => r.status === 'OUT')).toHaveLength(6);
    expect(h.team).toHaveLength(11);
    expect(h.team.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(4);
    // His own award: nobody has more MVP points than the MVP, and he is in the side.
    const mvp = table.awards.find((a) => a.award === 'MVP');
    expect(h.team.map((p) => p.playerId)).toContain(mvp?.playerId);

    // The milestones are exactly those of the 24 scorecards.
    const want: string[] = [];
    for (let n = 1; n <= 24; n++) {
      const c = (await call('GET', `/api/seasons/${seasonId}/scorecard/${n}`, asha))
        .body as Scorecard;
      for (const inn of c.innings) {
        for (const b of inn.batting)
          if (b.runs >= 50) want.push(`${n} ${b.runs >= 100 ? 'HUNDRED' : 'FIFTY'} ${b.playerId}`);
        for (const b of inn.bowling)
          if (b.wickets >= 5) want.push(`${n} FIVE_WICKETS ${b.playerId}`);
      }
    }
    const got = h.milestones.filter((m) => m.kind !== 'HAT_TRICK');
    expect(got.map((m) => `${m.matchNo} ${m.kind} ${m.playerId}`).sort()).toEqual(want.sort());
    expect(want.length).toBeGreaterThan(0);
  }, 90_000);
});
