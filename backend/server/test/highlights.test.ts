// The season's story (docs/adr/0075): the race, milestones and team of the season agree with the table
// and the scorecards. Real players at their base prices (players.csv); throwaway accounts.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Highlights, MatchesView, Scorecard, Scouting, SeasonTable } from '@arena/contracts';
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
    // Before the start: when Asha's team sits the first matchday out, it plays at once.
    expect(await see()).toEqual({
      seasonNo: 1,
      myFranchise: 6,
      race: [],
      milestones: [],
      team: [],
    });
    await call('POST', `/api/seasons/${seasonId}/matches/start`, asha);

    // The first matchday plays by itself; then a pause.
    await expect
      .poll(async () => (await see()).race.length, { timeout: 30_000, interval: 200 })
      .toBe(10);
    await call('POST', `/api/seasons/${seasonId}/matches/pause`, asha);
    const early = await see();
    expect(early.race.map((r) => r.table).join('')).toBe('AAAAABBBBB');
    expect(early.race.every((r) => r.left >= 1 && r.left <= 4)).toBe(true);
    expect(early.team).toEqual([]);

    // Before a match: members only; the lineup suggested can be sent as it is.
    const scout = async () =>
      (await call('GET', `/api/seasons/${seasonId}/scouting`, asha)).body as Scouting;
    expect(code(await call('GET', `/api/seasons/${seasonId}/scouting`, other))).toBe(
      'NOT_A_MEMBER',
    );
    const matches = async () =>
      (await call('GET', `/api/seasons/${seasonId}/matches`, asha)).body as MatchesView;
    const [before, day] = [await scout(), await matches()];
    expect(new Set(before.suggested?.battingOrder).size).toBe(11);
    const mySquad = new Set(day.me?.squad.map((p) => p.playerId));
    expect(before.suggested?.battingOrder.every((id) => mySquad.has(id))).toBe(true);
    expect(before.opponent?.franchiseId ?? null).toBe(day.me?.fixture?.opponent ?? null);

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

    // My players' form is what their latest scorecards say; the record is every meeting so far.
    const [after, all] = [await scout(), await matches()];
    const mineLatest = all.results.filter((m) => m.home === 6 || m.away === 6).reverse();
    const cards: Scorecard[] = [];
    for (const m of mineLatest)
      cards.push(
        (await call('GET', `/api/seasons/${seasonId}/scorecard/${m.matchNo}`, asha))
          .body as Scorecard,
      );
    expect(after.form.length).toBeGreaterThanOrEqual(11);
    for (const f of after.form) {
      const lines = cards.flatMap((c) => {
        const bat = c.innings.flatMap((i) => i.batting).find((b) => b.playerId === f.playerId);
        const bowl = c.innings.flatMap((i) => i.bowling).find((b) => b.playerId === f.playerId);
        return bat || bowl ? [{ runs: bat?.runs ?? 0, wickets: bowl?.wickets ?? 0 }] : [];
      });
      const shown = f.matches.filter((m) => m.batted || m.ballsBowled);
      expect(shown.map((m) => ({ runs: m.runs, wickets: m.wickets }))).toEqual(
        lines.slice(0, shown.length),
      );
    }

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
