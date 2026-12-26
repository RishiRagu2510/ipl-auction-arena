// Playing with friends (docs/adr/0072): quick matches, "your turn" alerts and my record against each
// friend. Real players at their base prices (players.csv); push goes to a recording fake; throwaway
// example.test accounts.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { HandView, QuickMatches, Rivals } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import type { PushPayload } from '../src/notify/push';
import { sendAlert } from '../src/services/alerts';
import { httpClient, openSocket } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
let env: Record<string, string>;
const inbox = new Map<string, string>();
const pushes: { endpoint: string; payload: PushPayload; ttl?: number | undefined }[] = [];
const push = {
  publicKey: 'BTestPublicKey',
  send: async (s: { endpoint: string }, payload: PushPayload, ttl?: number) => {
    pushes.push({ endpoint: s.endpoint, payload, ttl });
    return 'sent' as const;
  },
};

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    DEV_LINEUP_MS: '4000',
    DEV_READY_MS: '4000',
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    { env, email, push, logger: false },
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
let n = 0;
const member = (name: string) =>
  httpClient(app.url, inbox).player(
    `${name.toLowerCase().replace(/\W/g, '')}.${++n}@example.test`,
    name,
  );
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','))
  .map((c) => ({ id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' }));
const squads = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 12, f * 12 + 12),
  ]);
})();

/** Asha (franchise 6) and Bala (franchise 2), with squads and the season ready to play. */
async function league(label: string, withSquads = true) {
  const asha = await member('Asha');
  const bala = await member('Bala');
  const made = await call('POST', '/api/leagues', asha, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: 6,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  await call('POST', '/api/leagues/join', bala, {
    roomCode,
    password: 'room password',
    franchiseId: 2,
  });
  if (withSquads)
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
  const seasonId = (await call('GET', `/api/leagues/${leagueId}`, asha)).body.seasonId as string;
  return { leagueId, seasonId, asha, bala, quick: `/api/leagues/${leagueId}/quick` };
}
const code = (r: { body: unknown }) => (r.body as { error: { code: string } }).error.code;

describe('quick matches', () => {
  it('against the computer: 5 overs a side, over in one go, and nothing reaches the season', async () => {
    const l = await league('Solo');
    const made = await call('POST', l.quick, l.asha, { opponent: 3 });
    expect(made.body).toMatchObject({ host: 6, guest: 3, status: 'PLAYING' });
    expect(code(await call('POST', l.quick, l.asha, { opponent: 4 }))).toBe('QUICK_BUSY');
    const at = `${l.quick}/6`;
    const see = async () => (await call('GET', at, l.asha)).body as HandView;
    let v = await see();
    expect([v.myTurn, v.deadline, v.overs]).toEqual(['CALL', null, 5]); // no clock against a bot
    await call('POST', `${at}/toss`, l.asha, { call: 'HEADS' });
    v = await see();
    if (v.myTurn === 'CHOOSE') await call('POST', `${at}/toss`, l.asha, { choseTo: 'BAT' });
    v = await see();
    for (let i = 0; v.status !== 'DONE'; i++) {
      if (i > 200) throw new Error('the match did not finish');
      const pick = v.next?.allowed[i % 3];
      expect((await call('POST', `${at}/pick`, l.asha, { ball: v.ball, pick })).status).toBe(204);
      v = await see();
    }
    for (const inn of v.innings) {
      expect(inn.legalBalls).toBeLessThanOrEqual(30);
      for (const b of inn.bowling ?? []) expect(b.legalBalls).toBeLessThanOrEqual(6);
    }
    const season = (await call('GET', `/api/seasons/${l.seasonId}/matches`, l.asha)).body;
    expect((season as { results: unknown[] }).results).toEqual([]);
    const { rows } = await app.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM league.league_player_season_stats WHERE league_id = $1',
      [l.leagueId],
    );
    expect(rows[0]?.n).toBe(0);
    // Over: another may start in its place.
    expect((await call('POST', l.quick, l.asha, { opponent: 4 })).status).toBe(200);
    expect((await call('DELETE', at, l.asha)).status).toBe(204);
    expect((await call('GET', at, l.asha)).status).toBe(404);
  }, 60_000);

  it('a friend is asked first; picks stay hidden; the clock runs; either may leave', async () => {
    const l = await league('Duo');
    const at = `${l.quick}/6`;
    const list = async (who: string) => (await call('GET', l.quick, who)).body as QuickMatches;
    expect((await call('POST', l.quick, l.asha, { opponent: 2 })).body.status).toBe('INVITED');
    expect((await list(l.bala)).matches).toMatchObject([{ host: 6, guest: 2, status: 'INVITED' }]);
    expect(code(await call('GET', at, l.bala))).toBe('HAND_CLOSED'); // not accepted yet
    expect(code(await call('POST', l.quick, l.bala, { opponent: 3 }))).toBe('QUICK_BUSY');
    expect(code(await call('POST', `${at}/accept`, l.asha))).toBe('HAND_REFUSED'); // not hers to accept
    const chitra = await member('Chitra');
    expect(code(await call('GET', l.quick, chitra))).toBe('NOT_A_MEMBER');
    expect((await call('POST', `${at}/accept`, l.bala)).status).toBe(204);
    const see = async (who: string) => (await call('GET', at, who)).body as HandView;
    expect((await see(l.bala)).myTurn).toBe('CALL'); // the visitor calls
    await call('POST', `${at}/toss`, l.bala, { call: 'TAILS' });
    const winner = (await see(l.asha)).myTurn === 'CHOOSE' ? l.asha : l.bala;
    await call('POST', `${at}/toss`, winner, { choseTo: 'BAT' });
    await call('POST', `${at}/pick`, l.asha, { ball: 0, pick: 1 });
    const hidden = await see(l.bala);
    expect([hidden.ball, hidden.myPick]).toEqual([0, null]);
    expect(hidden.deadline).not.toBeNull();
    // Both at the same moment: one ball, not two, and nothing lost.
    await call('POST', `${at}/pick`, l.bala, { ball: 0, pick: 2 });
    await Promise.all([
      call('POST', `${at}/pick`, l.asha, { ball: 1, pick: 2 }),
      call('POST', `${at}/pick`, l.bala, { ball: 1, pick: 3 }),
    ]);
    expect((await see(l.asha)).ball).toBe(2);
    expect((await call('DELETE', at, l.bala)).status).toBe(204);
    expect((await list(l.asha)).matches).toEqual([]);
  }, 60_000);

  it('needs squads: not before the auction', async () => {
    const l = await league('Early', false);
    expect(code(await call('POST', l.quick, l.asha, { opponent: 3 }))).toBe('QUICK_NO_SQUAD');
  });
});

describe('my record against each friend', () => {
  it('counts only the matches both of us were ready for', async () => {
    const l = await league('Rivals');
    const record = async (who: string) =>
      ((await call('GET', `/api/leagues/${l.leagueId}/rivals`, who)).body as Rivals).rivals;
    expect(await record(l.asha)).toEqual([
      { franchiseId: 2, ownerName: 'Bala', played: 0, won: 0, lost: 0, form: [] },
    ]);
    await call('POST', `/api/seasons/${l.seasonId}/matches/start`, l.asha);
    // Everything else is simulated without us: none of it counts.
    await call('POST', `/api/leagues/${l.leagueId}/seasons/finish`, l.asha);
    expect((await record(l.asha))[0]?.played).toBe(0);
    // Two of the season's matches become ours: both pressed Ready in one, only Asha in the other.
    const { rows } = await app.db.query<{ id: string }>(
      'SELECT id FROM tournament.tournaments WHERE season_id = $1',
      [l.seasonId],
    );
    const t = rows[0]?.id as string;
    await app.db.query('DELETE FROM tournament.ready WHERE tournament_id = $1', [t]);
    const { rows: ours } = await app.db.query<{ matchday: number; winner: number }>(
      `SELECT f.matchday, r.winner FROM tournament.fixtures f
         JOIN tournament.results r ON r.tournament_id = f.tournament_id AND r.match_no = f.match_no
        WHERE f.tournament_id = $1 AND 6 IN (f.home, f.away) AND 2 IN (f.home, f.away)
        ORDER BY f.matchday`,
      [t],
    );
    const ready = (matchday: number, franchise: number) =>
      app.db.query('INSERT INTO tournament.ready VALUES ($1, $2, $3)', [t, matchday, franchise]);
    const met = ours[0]; // the draw decides whether they meet at all this season
    if (!met) return;
    await ready(met.matchday, 6);
    expect((await record(l.asha))[0]?.played).toBe(0);
    await ready(met.matchday, 2);
    const won = met.winner === 6;
    expect((await record(l.asha))[0]).toMatchObject({
      played: 1,
      won: Number(won),
      lost: Number(!won),
      form: [won],
    });
    expect((await record(l.bala))[0]).toMatchObject({ franchiseId: 6, won: Number(!won) });
  }, 90_000);
});

describe('"your turn" alerts', () => {
  const subscribe = (cookie: string, name: string) =>
    call('POST', '/api/me/push-subscriptions', cookie, {
      endpoint: `https://push.example.test/${name}`,
      keys: { p256dh: 'BPublic', auth: 'secret' },
    });
  const to = (name: string) =>
    pushes.filter((p) => p.endpoint.endsWith(`/${name}`)).map((p) => p.payload);
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 300 && !ok(); i++) await pause(100); // his team may rest first
    expect(ok()).toBe(true);
  };
  const deps = () => ({
    db: app.db,
    valkey: app.valkey,
    prefix: env.VALKEY_PREFIX as string,
    push,
  });

  it('the auction starts: every other owner hears it, once; not the one who started it', async () => {
    const l = await league('Bell', false);
    await subscribe(l.asha, 'bell-asha');
    await subscribe(l.bala, 'bell-bala');
    const s = await openSocket(app.url.replace('http', 'ws'), l.asha);
    const seat = await call('POST', `/api/leagues/${l.leagueId}/seat`, l.asha);
    s.send('room.enter', { seatToken: seat.body.seatToken });
    await s.nextOf('room.state');
    s.send('auction.start', {});
    await until(() => to('bell-bala').length > 0);
    expect(to('bell-bala')).toEqual([
      {
        title: 'Bell league',
        body: 'The auction has started. Come and bid.',
        url: `/league/${l.leagueId}/room`,
      },
    ]);
    expect(to('bell-asha')).toEqual([]);
    s.ws.close();
  }, 30_000);

  it('my match is ready: names the opponent; someone away is not rung for every matchday', async () => {
    const l = await league('Ring');
    await subscribe(l.bala, 'ring-bala');
    await call('POST', `/api/seasons/${l.seasonId}/matches/start`, l.asha);
    await until(() => to('ring-bala').length > 0);
    expect(to('ring-bala')[0]?.body).toMatch(/^Your match is ready: you play .+\.$/);
    // Later matchdays pass (4 s lineups): still one, as he has not come back.
    await pause(12_000);
    expect(to('ring-bala')).toHaveLength(1);
  }, 60_000);

  it('a friend asks for a quick match; nothing when push is off for me or for the server', async () => {
    const l = await league('Ask');
    await subscribe(l.bala, 'ask-bala');
    await call('POST', l.quick, l.asha, { opponent: 2 });
    await until(() => to('ask-bala').length > 0);
    expect(to('ask-bala')[0]?.body).toMatch(/ asks you for a quick 5-over match\.$/);
    // Asking again and again rings once.
    await call('DELETE', `${l.quick}/6`, l.asha);
    const again = { kind: 'QUICK', leagueId: l.leagueId, franchiseId: 2, from: 6 } as const;
    expect(await sendAlert(deps(), again)).toBe(0);
    const auction = {
      kind: 'AUCTION',
      leagueId: l.leagueId,
      seasonId: l.seasonId,
      startedBy: 'nobody',
    } as const;
    expect(await sendAlert({ ...deps(), push: null }, auction)).toBe(0);
    await call('PUT', '/api/me/notification-preferences', l.bala, { pushReminders: false });
    expect(await sendAlert(deps(), auction)).toBe(0);
  }, 30_000);
});
