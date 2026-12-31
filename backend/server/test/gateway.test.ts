// The WebSocket gateway (ROADMAP P1-06 "done when": a client that drops mid-auction resumes with
// no missed or duplicated events, and opening a second live room is refused with a message naming
// the first). Two ws servers share one PostgreSQL and Valkey, as two processes would.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient, openSocket, type Socket } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';
import { type Proc, start } from './support/process';

let tdb: TestDatabase;
let one: Running; // http + ws
let two: Running; // a second ws server on the same database and Valkey
const inbox = new Map<string, string>();
let env: Record<string, string>;
const procs: Proc[] = [];

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    LIVE_SEAT_TTL_SECONDS: '30',
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  one = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
  two = await startServer(
    { ...serverSettings(env, ['ws']), port: 0 },
    { env, email, logger: false },
  );
}, 60_000);
afterAll(async () => {
  for (const p of procs) if (p.child.exitCode === null) p.child.kill('SIGKILL');
  const keys = await one.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await one.valkey.del(...keys);
  await two?.stop();
  await one?.stop();
  await tdb?.drop();
});

const api = () => httpClient(one.url, inbox);
const wsOf = (s: Running) => s.url.replace('http', 'ws');
let n = 0;
async function member(name: string) {
  return api().player(`${name.toLowerCase().replace(/\W/g, '')}.${++n}@example.test`, name);
}
async function league(creator: string, name: string, franchiseId = 1) {
  const r = await api().call('POST', '/api/leagues', creator, {
    name,
    password: 'room password',
    franchiseId,
  });
  return r.body as { leagueId: string; roomCode: string };
}
async function seat(cookie: string, leagueId: string): Promise<string> {
  const r = await api().call('POST', `/api/leagues/${leagueId}/seat`, cookie);
  expect(r.status).toBe(200);
  return r.body.seatToken;
}
async function enter(
  s: Socket,
  cookie: string,
  leagueId: string,
  lastSeq?: number,
  move?: boolean,
) {
  s.send('room.enter', {
    seatToken: await seat(cookie, leagueId),
    ...(lastSeq === undefined ? {} : { lastSeq }),
    ...(move === undefined ? {} : { move }),
  });
}
const bid = (i: number) => ({
  lotId: '6f1c2b0a-8e4d-4c3b-9a21-5d7e8f901234',
  franchiseId: (i % 10) + 1,
  amount: 30 + 5 * i, // a rising price, as bids are
  deadline: 1797600000000 + i,
});

describe('entering a room', () => {
  it('a member enters with a seat token and gets room.state', async () => {
    const creator = await member('Creator');
    const { leagueId } = await league(creator, 'State league', 6);
    const s = await openSocket(wsOf(one), creator);
    await enter(s, creator, leagueId);
    const state = await s.nextOf('room.state');
    expect(state.seq).toBe(0);
    expect(state.payload).toMatchObject({ leagueId, seasonNo: 1, phase: 'SETUP', lot: null });
    const franchises = state.payload.franchises as {
      franchiseId: number;
      purse: number;
      squadSize: number;
      isBot: boolean;
    }[];
    expect(franchises).toHaveLength(10);
    expect(franchises.every((f) => f.purse === 12000 && f.squadSize === 0)).toBe(true);
    expect(franchises.filter((f) => !f.isBot).map((f) => f.franchiseId)).toEqual([6]);
    s.ws.close();
  });

  it('seat tokens: members only, the owner only, and a newer one replaces the older', async () => {
    const creator = await member('Owner');
    const { leagueId } = await league(creator, 'Token league');
    const outsider = await member('Outsider');
    expect(
      (await api().call('POST', `/api/leagues/${leagueId}/seat`, outsider)).body.error.code,
    ).toBe('NOT_A_MEMBER');

    const token = await seat(creator, leagueId);
    const s = await openSocket(wsOf(one), outsider);
    s.send('room.enter', { seatToken: token });
    expect((await s.nextOf('error')).payload.code).toBe('NOT_IN_ROOM'); // someone else's token
    s.ws.close();

    const newer = await seat(creator, leagueId);
    const c = await openSocket(wsOf(one), creator);
    c.send('room.enter', { seatToken: token });
    expect((await c.nextOf('error')).payload.code).toBe('NOT_IN_ROOM'); // replaced
    c.send('room.enter', { seatToken: newer });
    expect((await c.nextOf('room.state')).payload.leagueId).toBe(leagueId);
    c.ws.close();
  });

  it('room commands need a room first', async () => {
    const someone = await member('Roomless');
    const s = await openSocket(wsOf(one), someone);
    s.send('chat.send', { body: 'hello' });
    expect((await s.nextOf('error')).payload.code).toBe('NOT_IN_ROOM');
    s.ws.close();
  });
});

describe('RESUME after a drop (P1-06 "done when")', () => {
  it('a client that drops mid-auction twice ends with every event exactly once, in order', async () => {
    const owner = await member('Bidder');
    const { leagueId } = await league(owner, 'Resume league');
    let s = await openSocket(wsOf(one), owner);
    await enter(s, owner, leagueId);
    await s.nextOf('room.state');

    const TOTAL = 300;
    const publishing = (async () => {
      for (let i = 1; i <= TOTAL; i++) {
        await one.roomEvents.publish(leagueId, 'bid.placed', bid(i));
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 2));
      }
    })();

    const got: number[] = [];
    const amounts: number[] = [];
    const take = async (sock: Socket, until: number) => {
      for (;;) {
        const m = await sock.nextOf('bid.placed', 10_000);
        got.push(m.seq);
        amounts.push(m.payload.amount as number);
        if (m.seq >= until) return;
      }
    };
    for (const dropAt of [80, 190]) {
      await take(s, dropAt);
      s.ws.terminate(); // the network goes away: no close handshake
      await s.closed;
      // ... reconnect to the other ws server this time, as a load balancer might
      s = await openSocket(wsOf(dropAt === 80 ? two : one), owner);
      await enter(s, owner, leagueId, got[got.length - 1]);
    }
    await take(s, TOTAL);
    await publishing;

    expect(got).toEqual(Array.from({ length: TOTAL }, (_, i) => i + 1)); // none missed, none twice
    expect(amounts).toEqual(Array.from({ length: TOTAL }, (_, i) => 30 + 5 * (i + 1)));
    expect(s.received.filter((m) => m.type === 'room.state')).toHaveLength(0); // resumed, no snapshot needed
    s.ws.close();
  }, 60_000);

  it('a client that missed more than the room keeps, or is ahead of it, gets a fresh room.state', async () => {
    const owner = await member('Late');
    const { leagueId } = await league(owner, 'Trimmed league');
    for (let i = 1; i <= 30; i++) await one.roomEvents.publish(leagueId, 'bid.placed', bid(i));
    await one.valkey.xtrim(one.roomEvents.stream(leagueId), 'MINID', '0-21'); // only 21..30 kept
    const s = await openSocket(wsOf(one), owner);
    await enter(s, owner, leagueId, 5);
    const state = await s.nextOf('room.state');
    expect(state.seq).toBe(30);
    await enter(s, owner, leagueId, 25); // still kept: replay
    expect((await s.nextOf('bid.placed')).seq).toBe(26);
    const t = await openSocket(wsOf(one), owner);
    await enter(t, owner, leagueId, 999); // ahead of the room (Valkey lost its data)
    expect((await t.nextOf('room.state')).seq).toBe(30);
    t.ws.close();
  });
});

describe('one live room at a time (P1-06 "done when")', () => {
  it('a second room is refused with a message naming the first; leaving frees it', async () => {
    const me = await member('Busy');
    const first = await league(me, 'Friday League');
    const host = await member('Host');
    const second = await league(host, 'Sunday League');
    await api().call('POST', '/api/leagues/join', me, {
      roomCode: second.roomCode,
      password: 'room password',
      franchiseId: 2,
    });

    const a = await openSocket(wsOf(one), me);
    await enter(a, me, first.leagueId);
    await a.nextOf('room.state');
    const b = await openSocket(wsOf(two), me);
    await enter(b, me, second.leagueId);
    const refused = await b.nextOf('error');
    expect(refused.payload).toEqual({
      code: 'ALREADY_LIVE_ELSEWHERE',
      message: 'You are live in "Friday League". Leave that room first.',
      liveLeague: { leagueId: first.leagueId, name: 'Friday League' },
    });
    a.send('room.leave', {});
    await new Promise((r) => setTimeout(r, 100));
    await enter(b, me, second.leagueId);
    expect((await b.nextOf('room.state')).payload.leagueId).toBe(second.leagueId);

    b.ws.close(); // closing the tab frees the seat too
    await b.closed;
    await new Promise((r) => setTimeout(r, 100));
    await enter(a, me, first.leagueId);
    expect((await a.nextOf('room.state')).payload.leagueId).toBe(first.leagueId);
    a.ws.close();
  });

  it('asked to move, the second room takes the seat; the first is told and closed (ADR 0097)', async () => {
    const me = await member('Mover');
    const first = await league(me, 'Old room');
    const second = await league(await member('Mover host'), 'New room');
    await api().call('POST', '/api/leagues/join', me, {
      roomCode: second.roomCode,
      password: 'room password',
      franchiseId: 2,
    });
    const a = await openSocket(wsOf(one), me);
    await enter(a, me, first.leagueId);
    await a.nextOf('room.state');
    const b = await openSocket(wsOf(two), me);
    await enter(b, me, second.leagueId, undefined, true);
    expect((await b.nextOf('room.state')).payload.leagueId).toBe(second.leagueId);
    await a.nextOf('seat.moved');
    await a.closed;
    // The old connection's goodbye does not take the seat away from the new one.
    const c = await openSocket(wsOf(one), me);
    await enter(c, me, first.leagueId);
    expect((await c.nextOf('error')).payload.code).toBe('ALREADY_LIVE_ELSEWHERE');
    b.ws.close();
    c.ws.close();
  });

  it('the same room in a newer tab takes the seat, across servers; the old tab is told and closed', async () => {
    const me = await member('Tabs');
    const { leagueId } = await league(me, 'Tab league');
    const oldTab = await openSocket(wsOf(one), me);
    await enter(oldTab, me, leagueId);
    await oldTab.nextOf('room.state');
    const newTab = await openSocket(wsOf(two), me);
    await enter(newTab, me, leagueId);
    await newTab.nextOf('room.state');
    expect((await oldTab.nextOf('seat.moved')).payload).toEqual({});
    expect(await oldTab.closed).toBe(4409);

    const seqNow = await one.roomEvents.publish(leagueId, 'bid.placed', bid(1));
    expect((await newTab.nextOf('bid.placed')).seq).toBe(seqNow);
    newTab.ws.close();
  });

  it("a crashed server's live seats expire, so the account is not stuck", async () => {
    const me = await member('Crash');
    const first = await league(me, 'Crash league');
    const host = await member('Other host');
    const second = await league(host, 'Other league');
    await api().call('POST', '/api/leagues/join', me, {
      roomCode: second.roomCode,
      password: 'room password',
      franchiseId: 3,
    });

    const proc = start('../../src/main.ts', ['--role=ws'], {
      ...env,
      WS_PORT: '3121',
      LIVE_SEAT_TTL_SECONDS: '2',
    });
    procs.push(proc);
    await proc.waitFor(/listening on/);
    const doomed = await openSocket('ws://127.0.0.1:3121', me);
    await enter(doomed, me, first.leagueId);
    await doomed.nextOf('room.state');
    proc.child.kill('SIGKILL');
    await proc.exit();

    const b = await openSocket(wsOf(one), me);
    await enter(b, me, second.leagueId);
    expect((await b.nextOf('error')).payload.code).toBe('ALREADY_LIVE_ELSEWHERE'); // not yet
    await new Promise((r) => setTimeout(r, 2500));
    await enter(b, me, second.leagueId);
    expect((await b.nextOf('room.state')).payload.leagueId).toBe(second.leagueId);
    b.ws.close();
  }, 60_000);

  it('entering marks the member active (used when creator duty passes on)', async () => {
    const me = await member('Active');
    const { leagueId } = await league(me, 'Activity league');
    await one.db.query(
      "UPDATE league.league_franchises SET last_active_at = now() - interval '3 days' WHERE league_id = $1",
      [leagueId],
    );
    const s = await openSocket(wsOf(one), me);
    await enter(s, me, leagueId);
    await s.nextOf('room.state');
    const { rows } = await one.db.query<{ recent: boolean }>(
      "SELECT last_active_at > now() - interval '1 minute' AS recent FROM league.league_franchises WHERE league_id = $1 AND owner_user_id IS NOT NULL",
      [leagueId],
    );
    expect(rows).toEqual([{ recent: true }]);
    s.ws.close();
  });
});
