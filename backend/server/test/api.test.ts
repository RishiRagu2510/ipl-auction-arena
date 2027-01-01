// The HTTP API and the WebSocket skeleton (ROADMAP P1-05), through a real server on a real
// PostgreSQL and Valkey: what a browser does. Throwaway accounts on the reserved example.test domain.
import { randomBytes } from 'node:crypto';
import { PROTOCOL_VERSION } from '@arena/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let server: Running;
let base: string;
let prefix: string;
const inbox = new Map<string, string>();
const logs: string[] = [];

beforeAll(async () => {
  tdb = await testDatabase();
  const env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    LOG_LEVEL: 'info',
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
  };
  server = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    {
      env,
      email: { sendSignInCode: async (to, code) => void inbox.set(to, code) },
      logStream: { write: (l) => void logs.push(l) },
    },
  );
  base = server.url;
  prefix = env.VALKEY_PREFIX;
}, 60_000);
afterAll(async () => {
  if (server) {
    const keys = await server.valkey.keys(`${prefix}:*`);
    if (keys.length) await server.valkey.del(...keys);
  }
  await server?.stop();
  await tdb?.drop();
});

const ORIGIN = { origin: 'http://localhost:3000' };
async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...ORIGIN,
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, res };
}

/** Signs in through Better Auth's HTTP routes with an emailed code; returns the session cookie. */
async function signIn(email: string): Promise<string> {
  expect(
    (
      await call('POST', '/api/auth/email-otp/send-verification-otp', undefined, {
        email,
        type: 'sign-in',
      })
    ).status,
  ).toBe(200);
  for (let i = 0; i < 50 && !inbox.has(email); i++) await new Promise((r) => setTimeout(r, 10));
  const r = await call('POST', '/api/auth/sign-in/email-otp', undefined, {
    email,
    otp: inbox.get(email),
  });
  expect(r.status).toBe(200);
  return (
    r.res.headers.getSetCookie().find((c) => c.startsWith('better-auth.session_token=')) ?? ''
  ).split(';')[0] as string;
}
async function player(email: string, name: string): Promise<string> {
  const cookie = await signIn(email);
  expect(
    (
      await call('PUT', '/api/me/profile', cookie, {
        displayName: name,
        ageConfirmed: true,
        termsVersion: '0.1',
      })
    ).status,
  ).toBe(204);
  return cookie;
}

describe('sign-in and sign-up over HTTP', () => {
  it('signs in with an email code; the game waits for the 18+ box and the terms', async () => {
    expect((await call('GET', '/api/me')).body.error.code).toBe('NOT_SIGNED_IN');
    const cookie = await signIn('http.owner@example.test');
    const me = await call('GET', '/api/me', cookie);
    expect(me.body).toMatchObject({
      email: 'http.owner@example.test',
      state: 'NEEDS_PROFILE',
      termsVersion: '0.1',
      displayName: null,
    });
    expect((await call('GET', '/api/me/leagues', cookie)).body.error.code).toBe(
      'AGE_NOT_CONFIRMED',
    );
    const noBox = await call('PUT', '/api/me/profile', cookie, {
      displayName: 'Owner',
      ageConfirmed: false,
      termsVersion: '0.1',
    });
    expect([noBox.status, noBox.body.error.code]).toEqual([403, 'AGE_NOT_CONFIRMED']);
    expect(
      (
        await call('PUT', '/api/me/profile', cookie, {
          displayName: 'Owner',
          ageConfirmed: true,
          termsVersion: '0.1',
        })
      ).status,
    ).toBe(204);
    expect((await call('GET', '/api/me', cookie)).body).toMatchObject({
      state: 'READY',
      displayName: 'Owner',
    });
    expect((await call('GET', '/api/me/leagues', cookie)).body).toEqual({ leagues: [] });
  });

  it('refuses a body that does not match the contract, with a plain reply', async () => {
    const cookie = await player('validation@example.test', 'Checker');
    const r = await call('POST', '/api/leagues', cookie, { name: 'No password', franchiseId: 1 });
    expect([r.status, r.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(JSON.stringify(r.body)).not.toMatch(/zod|stack|SELECT/i);
  });
});

describe('leagues over HTTP', () => {
  it('create, join with a franchise choice, same reply for wrong code or password, leave', async () => {
    const creator = await player('creator@example.test', 'Creator');
    const created = await call('POST', '/api/leagues', creator, {
      name: 'HTTP league',
      password: 'league password',
      franchiseId: 3,
    });
    expect(created.status).toBe(201);
    const { leagueId, roomCode } = created.body;

    const joiner = await player('joiner@example.test', 'Joiner');
    const choose = await call('POST', '/api/leagues/join', joiner, {
      roomCode,
      password: 'league password',
    });
    expect([choose.status, choose.body.error.code]).toEqual([409, 'FRANCHISE_CHOICE_NEEDED']);
    expect(choose.body.error.freeFranchises).toEqual([1, 2, 4, 5, 6, 7, 8, 9, 10]);
    expect(
      (
        await call('POST', '/api/leagues/join', joiner, {
          roomCode,
          password: 'league password',
          franchiseId: 7,
        })
      ).body,
    ).toEqual({ leagueId, franchiseId: 7 });

    const stranger = await player('stranger@example.test', 'Stranger');
    const wrongPassword = await call('POST', '/api/leagues/join', stranger, {
      roomCode,
      password: 'not the password',
    });
    const wrongCode = await call('POST', '/api/leagues/join', stranger, {
      roomCode: roomCode === 'ABCDEFGH' ? 'HGFEDCBA' : 'ABCDEFGH',
      password: 'league password',
    });
    expect([wrongPassword.status, wrongPassword.body]).toEqual([wrongCode.status, wrongCode.body]);
    expect(wrongPassword.body.error.code).toBe('INVALID_ROOM_CODE_OR_PASSWORD');

    expect(
      (
        await call('PUT', `/api/leagues/${leagueId}/password`, joiner, {
          password: 'members cannot',
        })
      ).body.error.code,
    ).toBe('NOT_CREATOR');
    const rotated = await call('POST', `/api/leagues/${leagueId}/room-code/rotate`, creator);
    expect(rotated.body.roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect((await call('POST', `/api/leagues/${leagueId}/leave`, joiner)).status).toBe(204);
    expect((await call('GET', '/api/me/leagues', joiner)).body).toEqual({ leagues: [] });
  });

  it('counts failures by the real client address; a forged X-Forwarded-For is ignored', async () => {
    const creator = await player('ip.creator@example.test', 'IP creator');
    const { roomCode } = (
      await call('POST', '/api/leagues', creator, {
        name: 'IP league',
        password: 'league password',
        franchiseId: 1,
      })
    ).body;
    const guesser = await player('ip.guesser@example.test', 'Guesser');
    const networkCount = async (net: string) =>
      Number((await server.valkey.get(`${prefix}:join:ip:${net}:n`)) ?? 0);
    const before = await networkCount('127.0.0.1');
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${base}/api/leagues/join`, {
        method: 'POST',
        headers: {
          ...ORIGIN,
          cookie: guesser,
          'content-type': 'application/json',
          'x-forwarded-for': `203.0.113.${i}`,
        },
        body: JSON.stringify({ roomCode, password: `guess ${i} wrong` }),
      });
      expect(r.status).toBe(403);
    }
    expect(await networkCount('127.0.0.1')).toBe(before + 5); // counted against the real address
    for (let i = 0; i < 5; i++) expect(await networkCount(`203.0.113.${i}`)).toBe(0); // not the forged ones
    const blocked = await call('POST', '/api/leagues/join', guesser, {
      roomCode,
      password: 'league password',
      franchiseId: 2,
    });
    expect([blocked.status, blocked.body.error.code]).toEqual([429, 'TOO_MANY_ATTEMPTS']);
  });

  it('deleting an account signs it out and frees its franchise', async () => {
    const creator = await player('delete.creator@example.test', 'Stays');
    const { leagueId, roomCode } = (
      await call('POST', '/api/leagues', creator, {
        name: 'Delete league',
        password: 'league password',
        franchiseId: 1,
      })
    ).body;
    const leaver = await player('delete.me@example.test', 'Leaves');
    await call('POST', '/api/leagues/join', leaver, {
      roomCode,
      password: 'league password',
      franchiseId: 2,
    });
    expect((await call('DELETE', '/api/me', leaver)).status).toBe(204);
    expect((await call('GET', '/api/me', leaver)).body.error.code).toBe('NOT_SIGNED_IN');
    const newcomer = await player('newcomer@example.test', 'Newcomer');
    expect(
      (
        await call('POST', '/api/leagues/join', newcomer, {
          roomCode,
          password: 'league password',
          franchiseId: 2,
        })
      ).body,
    ).toEqual({ leagueId, franchiseId: 2 });
  });
});

describe('public endpoints and the lobby (P1-11)', () => {
  it('settings, the ten real franchises in their colours, and the legal drafts', async () => {
    expect((await call('GET', '/api/config')).body).toEqual({
      googleEnabled: false,
      termsVersion: '0.1',
      pushPublicKey: null, // no VAPID keys in this test (P3-03)
    });
    const { franchises } = (await call('GET', '/api/franchises')).body;
    expect(franchises.map((f: { shortCode: string }) => f.shortCode)).toEqual([
      'CSK',
      'DC',
      'GT',
      'KKR',
      'LSG',
      'MI',
      'PBKS',
      'RR',
      'RCB',
      'SRH',
    ]);
    expect(
      franchises.every((f: { primaryColour: string }) => /^#[0-9A-F]{6}$/.test(f.primaryColour)),
    ).toBe(true);
    const terms = (await call('GET', '/api/legal/terms')).body;
    expect([terms.version, terms.draft, terms.changes]).toEqual(['0.1', true, null]);
    expect((await call('GET', '/api/legal/privacy')).body.text).toMatch(/Privacy/);
    expect((await call('GET', '/api/legal/cookies')).status).toBe(400);
  });

  it('a league lobby for members only, with owner names and bots; never the password', async () => {
    const creator = await player('lobby.creator@example.test', 'Lobby Creator');
    const { leagueId, roomCode } = (
      await call('POST', '/api/leagues', creator, {
        name: 'Lobby league',
        password: 'lobby password',
        franchiseId: 2,
      })
    ).body;
    const member = await player('lobby.member@example.test', 'Lobby Member');
    await call('POST', '/api/leagues/join', member, {
      roomCode,
      password: 'lobby password',
      franchiseId: 9,
    });
    const lobby = await call('GET', `/api/leagues/${leagueId}`, member);
    expect(lobby.body).toMatchObject({
      leagueId,
      name: 'Lobby league',
      roomCode,
      seasonNo: 1,
      phase: 'SETUP',
      isCreator: false,
      bidTimerSeconds: 10,
      lotGapSeconds: 3,
    });
    expect(lobby.body.franchises.filter((f: { owner: unknown }) => f.owner)).toEqual([
      {
        franchiseId: 2,
        owner: { userId: expect.any(String), displayName: 'Lobby Creator' },
        isYou: false,
      },
      {
        franchiseId: 9,
        owner: { userId: expect.any(String), displayName: 'Lobby Member' },
        isYou: true,
      },
    ]);
    expect(JSON.stringify(lobby.body)).not.toContain('lobby password');
    const outsider = await player('lobby.outsider@example.test', 'Outsider');
    expect((await call('GET', `/api/leagues/${leagueId}`, outsider)).body.error.code).toBe(
      'NOT_A_MEMBER',
    );
  });

  it('squads this season, for members only', async () => {
    const creator = await player('squads.creator@example.test', 'Squads');
    const { leagueId } = (
      await call('POST', '/api/leagues', creator, {
        name: 'Squads league',
        password: 'squad password',
        franchiseId: 3,
      })
    ).body;
    const squads = await call('GET', `/api/leagues/${leagueId}/squads`, creator);
    expect(squads.body.seasonNo).toBe(1);
    expect(squads.body.franchises).toHaveLength(10);
    expect(
      squads.body.franchises.every((f: { players: unknown[] }) => f.players.length === 0),
    ).toBe(true);
    const outsider = await player('squads.outsider@example.test', 'Nosy');
    expect((await call('GET', `/api/leagues/${leagueId}/squads`, outsider)).body.error.code).toBe(
      'NOT_A_MEMBER',
    );
  });

  it("a signed-in request from another site is refused; the web app's origin is trusted", async () => {
    // Better Auth checks the origin of requests that carry a session cookie (cross-site request forgery).
    const cookie = await player('origin.check@example.test', 'Origin');
    const signOut = (origin: string) =>
      fetch(`${base}/api/auth/sign-out`, {
        method: 'POST',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: '{}',
      }).then((r) => r.status);
    expect(await signOut('https://evil.example')).toBe(403);
    expect((await call('GET', '/api/me', cookie)).status).toBe(200); // still signed in
    expect(await signOut('http://localhost:5173')).toBe(200);
    expect((await call('GET', '/api/me', cookie)).status).toBe(401);
  });
});

describe('API documentation', () => {
  it('serves an OpenAPI document generated from the Zod contracts', async () => {
    const doc = (await (await fetch(`${base}/openapi.json`)).json()) as {
      openapi: string;
      paths: Record<
        string,
        Record<
          string,
          { requestBody: { content: Record<string, { schema: { required: string[] } }> } }
        >
      >;
    };
    expect(doc.openapi).toMatch(/^3\./);
    // The admin routes are listed and checked in admin.test.ts.
    expect(
      Object.keys(doc.paths)
        .filter((p) => !p.startsWith('/api/admin'))
        .sort(),
    ).toEqual([
      '/api/chat/{id}/report',
      '/api/config',
      '/api/franchises',
      '/api/leagues',
      '/api/leagues/join',
      '/api/leagues/{id}',
      '/api/leagues/{id}/auction/advice',
      '/api/leagues/{id}/auction/finish',
      '/api/leagues/{id}/auction/players',
      '/api/leagues/{id}/chat',
      '/api/leagues/{id}/franchise',
      '/api/leagues/{id}/history',
      '/api/leagues/{id}/history/{seasonNo}',
      '/api/leagues/{id}/leave',
      '/api/leagues/{id}/members/{userId}',
      '/api/leagues/{id}/mutes',
      '/api/leagues/{id}/mutes/{userId}',
      '/api/leagues/{id}/password',
      '/api/leagues/{id}/players',
      '/api/leagues/{id}/players/{playerId}/career',
      '/api/leagues/{id}/quick',
      '/api/leagues/{id}/quick/{host}',
      '/api/leagues/{id}/quick/{host}/accept',
      '/api/leagues/{id}/quick/{host}/bowler',
      '/api/leagues/{id}/quick/{host}/pick',
      '/api/leagues/{id}/quick/{host}/team',
      '/api/leagues/{id}/quick/{host}/toss',
      '/api/leagues/{id}/rivals',
      '/api/leagues/{id}/room-code/rotate',
      '/api/leagues/{id}/seasons',
      '/api/leagues/{id}/seasons/finish',
      '/api/leagues/{id}/seat',
      '/api/leagues/{id}/sessions',
      '/api/leagues/{id}/sessions/{sessionId}',
      '/api/leagues/{id}/settings',
      '/api/leagues/{id}/squads',
      '/api/leagues/{id}/trophies',
      '/api/legal/{doc}',
      '/api/me',
      '/api/me/analytics-consent',
      '/api/me/display-name',
      '/api/me/leagues',
      '/api/me/notification-preferences',
      '/api/me/problems',
      '/api/me/profile',
      '/api/me/push-subscriptions',
      '/api/me/terms',
      '/api/seasons/{id}/hand/{matchNo}',
      '/api/seasons/{id}/hand/{matchNo}/bowler',
      '/api/seasons/{id}/hand/{matchNo}/pick',
      '/api/seasons/{id}/hand/{matchNo}/team',
      '/api/seasons/{id}/hand/{matchNo}/toss',
      '/api/seasons/{id}/highlights',
      '/api/seasons/{id}/lineup',
      '/api/seasons/{id}/live/{matchNo}',
      '/api/seasons/{id}/live/{matchNo}/call',
      '/api/seasons/{id}/matches',
      '/api/seasons/{id}/matches/pause',
      '/api/seasons/{id}/matches/resume',
      '/api/seasons/{id}/matches/start',
      '/api/seasons/{id}/predictions',
      '/api/seasons/{id}/predictions/{matchNo}',
      '/api/seasons/{id}/ready',
      '/api/seasons/{id}/retention',
      '/api/seasons/{id}/scorecard/{matchNo}',
      '/api/seasons/{id}/scouting',
      '/api/seasons/{id}/table',
      '/api/seasons/{id}/timed/{matchNo}',
      '/api/seasons/{id}/timed/{matchNo}/back',
      '/api/seasons/{id}/timed/{matchNo}/move',
      '/api/seasons/{id}/timed/{matchNo}/pause',
      '/api/seasons/{id}/timed/{matchNo}/toss',
      '/api/seasons/{id}/trades',
      '/api/seasons/{id}/trades/close',
      '/api/trades/{id}/answer',
    ]);
    const create = doc.paths['/api/leagues']?.post?.requestBody.content['application/json']?.schema;
    expect(create?.required.sort()).toEqual(['franchiseId', 'name', 'password']);
    expect((await fetch(`${base}/docs/`)).status).toBe(200);
  });
});

describe('WebSocket skeleton', () => {
  const open = (cookie?: string) =>
    new Promise<{
      ws: WebSocket;
      next: () => Promise<Record<string, unknown>>;
      closed: Promise<number>;
    }>((resolve, reject) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
        headers: { ...ORIGIN, ...(cookie ? { cookie } : {}) },
      });
      const queue: Record<string, unknown>[] = [];
      const waiting: ((m: Record<string, unknown>) => void)[] = [];
      ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        const w = waiting.shift();
        if (w) w(m);
        else queue.push(m);
      });
      const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)));
      const next = () =>
        new Promise<Record<string, unknown>>((r) =>
          queue.length ? r(queue.shift() as Record<string, unknown>) : waiting.push(r),
        );
      ws.on('open', () => resolve({ ws, next, closed }));
      ws.on('error', reject);
    });
  const cmd = (type: string, payload: object, v = PROTOCOL_VERSION) =>
    JSON.stringify({ v, commandId: crypto.randomUUID(), type, payload });

  it('closes a connection that is not signed in', async () => {
    const c = await open();
    expect(await c.next()).toMatchObject({ type: 'error', payload: { code: 'NOT_SIGNED_IN' } });
    expect(await c.closed).toBe(4401);
  });

  it('answers ping with the server time, and refuses bad versions, bad commands and room commands', async () => {
    const c = await open(await player('socket@example.test', 'Socket'));
    const before = Date.now();
    c.ws.send(cmd('ping', { clientTime: before }));
    const pong = await c.next();
    expect(pong).toMatchObject({
      v: PROTOCOL_VERSION,
      type: 'pong',
      payload: { clientTime: before },
    });
    expect((pong.payload as { serverTime: number }).serverTime).toBeGreaterThanOrEqual(before);
    c.ws.send(cmd('ping', { clientTime: before }, 2));
    expect(await c.next()).toMatchObject({
      type: 'error',
      payload: { code: 'UNSUPPORTED_PROTOCOL_VERSION' },
    });
    c.ws.send('{not json');
    expect(await c.next()).toMatchObject({ type: 'error', payload: { code: 'VALIDATION_FAILED' } });
    c.ws.send(cmd('chat.send', { body: '' }));
    expect(await c.next()).toMatchObject({ type: 'error', payload: { code: 'VALIDATION_FAILED' } });
    c.ws.send(cmd('chat.send', { body: 'hello' }));
    expect(await c.next()).toMatchObject({ type: 'error', payload: { code: 'NOT_IN_ROOM' } }); // rooms come in P1-06
    c.ws.close();
  });
});

describe('secrets stay out of the logs', () => {
  it('logs no session cookie, room password or sign-in code', () => {
    const all = logs.join('\n');
    expect(all.length).toBeGreaterThan(0);
    expect(all).not.toMatch(/better-auth\.session_token=/);
    expect(all).not.toContain('league password');
    for (const code of inbox.values()) expect(all).not.toContain(code);
  });
});
