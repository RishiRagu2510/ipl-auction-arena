// The browser client (P1-11): the server clock and the live-room connection's RESUME, with a fake
// socket so no server is needed. The server side of RESUME is tested in backend/server.
import { describe, expect, it, vi } from 'vitest';
import { ApiFailure, createApi } from '../src/api';
import { createAuthClient } from '../src/auth';
import { ServerClock } from '../src/clock';
import { RoomConnection, type RoomStatus } from '../src/room';

describe('ServerClock', () => {
  it('estimates the offset from the fastest pings and counts down to a server deadline', () => {
    let now = 1_000_000;
    const clock = new ServerClock(() => now);
    clock.addSample(now - 40, now + 5000 - 20, now); // rtt 40 ms, server is 5 s ahead
    clock.addSample(now - 400, now + 5000 - 10, now); // a slow ping, distorted
    clock.addSample(now - 30, now + 5000 - 15, now); // rtt 30 ms
    expect(clock.offset).toBe(5000);
    expect(clock.msUntil(now + 5000 + 7000)).toBe(7000);
    now += 8000;
    expect(clock.msUntil(now - 8000 + 5000 + 7000)).toBe(0); // past: never negative
  });
});

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.({});
    });
  }
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  push(e: object) {
    this.onmessage?.({ data: JSON.stringify({ v: 1, at: 1797600000000, ...e }) });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const room = (statuses: RoomStatus['kind'][], events: string[]) => {
  let seat = 0;
  return new RoomConnection({
    url: 'ws://test/ws',
    seat: async () => `seat-token-${++seat}-${'x'.repeat(40)}`,
    onEvent: (e) => events.push(`${e.type}#${e.seq}`),
    onStatus: (s) => statuses.push(s.kind),
    WebSocketImpl: FakeSocket as never,
    backoff: () => 0,
    pingMs: 60_000,
    uuid: () => '00000000-0000-4000-8000-000000000000',
  });
};

describe('RoomConnection', () => {
  it('enters with a seat token, then resumes after a drop from the last event, with a new token', async () => {
    FakeSocket.all = [];
    const statuses: RoomStatus['kind'][] = [];
    const events: string[] = [];
    const r = room(statuses, events);
    r.connect();
    await tick();
    const first = FakeSocket.all[0] as FakeSocket;
    expect(first.sent[0]).toMatchObject({
      type: 'room.enter',
      payload: { seatToken: expect.stringMatching(/^seat-token-1-/) },
    });
    expect(first.sent[0]?.payload).not.toHaveProperty('lastSeq');
    first.push({ seq: 4, type: 'room.state', payload: {} });
    first.push({ seq: 5, type: 'auction.paused', payload: {} });
    first.push({ seq: 5, type: 'auction.paused', payload: {} }); // a repeat is ignored
    first.push({ seq: 5, type: 'pong', payload: { clientTime: 1, serverTime: 2 } }); // not a room event
    expect(r.seq).toBe(5);

    first.close(1006); // the network went away
    await tick();
    await tick();
    const second = FakeSocket.all[1] as FakeSocket;
    expect(second.sent[0]).toMatchObject({
      type: 'room.enter',
      payload: { seatToken: expect.stringMatching(/^seat-token-2-/), lastSeq: 5 },
    });
    second.push({ seq: 6, type: 'auction.resumed', payload: { deadline: null } });
    expect(events).toEqual(['room.state#4', 'auction.paused#5', 'auction.resumed#6']);
    expect(statuses).toEqual(['connecting', 'live', 'reconnecting', 'reconnecting', 'live']);
    r.close();
  });

  it('back in a quiet room, where nothing was missed, it is live again', async () => {
    FakeSocket.all = [];
    const statuses: RoomStatus['kind'][] = [];
    const r = room(statuses, []);
    r.connect();
    await tick();
    (FakeSocket.all[0] as FakeSocket).push({ seq: 4, type: 'room.state', payload: {} });
    (FakeSocket.all[0] as FakeSocket).close(1006);
    await tick();
    await tick();
    const pong = { seq: 4, type: 'pong', payload: { clientTime: 1, serverTime: 2 } };
    const s = FakeSocket.all[1] as FakeSocket;
    expect(s.sent.map((x) => x.type)).toEqual(['room.enter', 'ping']);
    s.push(pong);
    expect(statuses.at(-1)).toBe('live');
    r.close();

    // Refused: the pong after it changes nothing.
    const refused: RoomStatus['kind'][] = [];
    const r2 = room(refused, []);
    r2.connect();
    await tick();
    const t = FakeSocket.all[2] as FakeSocket;
    t.push({ seq: 0, type: 'error', payload: { code: 'NOT_IN_ROOM', message: 'No.' } });
    t.push(pong);
    expect(refused).toEqual(['connecting']);
    r2.close();
  });

  it('stops for good when the seat moved to another tab or the account is live elsewhere', async () => {
    FakeSocket.all = [];
    const statuses: RoomStatus['kind'][] = [];
    const r = room(statuses, []);
    r.connect();
    await tick();
    const s = FakeSocket.all[0] as FakeSocket;
    s.push({ seq: 1, type: 'room.state', payload: {} });
    s.push({ seq: 1, type: 'seat.moved', payload: {} });
    s.close(4409);
    await tick();
    expect(FakeSocket.all).toHaveLength(1); // no reconnect
    expect(statuses.at(-1)).toBe('moved');

    const statuses2: RoomStatus['kind'][] = [];
    const r2 = room(statuses2, []);
    r2.connect();
    await tick();
    (FakeSocket.all[1] as FakeSocket).push({
      seq: 0,
      type: 'error',
      payload: {
        code: 'ALREADY_LIVE_ELSEWHERE',
        message: 'You are live in "Friday League".',
        liveLeague: { leagueId: 'x', name: 'Friday League' },
      },
    });
    expect(statuses2.at(-1)).toBe('elsewhere');

    // He chooses this room: the same connection asks again, and says so.
    r2.enterHere();
    await tick();
    const s2 = FakeSocket.all[1] as FakeSocket;
    expect(s2.sent.at(-2)).toMatchObject({ type: 'room.enter', payload: { move: true } });
    s2.push({ seq: 1, type: 'room.state', payload: {} });
    expect(statuses2.at(-1)).toBe('live');
    r2.close();
  });
});

describe('createApi', () => {
  it('checks replies against the contract and turns refusals into ApiFailure', async () => {
    const fake = vi.fn(async (url: string) =>
      url.endsWith('/config')
        ? new Response(
            JSON.stringify({ googleEnabled: true, termsVersion: '0.1', pushPublicKey: null }),
            {
              status: 200,
            },
          )
        : new Response(
            JSON.stringify({
              error: {
                code: 'FRANCHISE_CHOICE_NEEDED',
                message: 'Pick one.',
                freeFranchises: [2, 5],
              },
            }),
            { status: 409 },
          ),
    );
    const api = createApi({ fetch: fake as unknown as typeof fetch });
    expect(await api.config()).toEqual({
      googleEnabled: true,
      termsVersion: '0.1',
      pushPublicKey: null,
    });
    expect(fake.mock.calls[0]?.[0]).toBe('/api/config');
    const err = await api
      .joinLeague({ roomCode: 'K7MP2QXA', password: 'room password' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect([err.status, err.code, err.freeFranchises]).toEqual([
      409,
      'FRANCHISE_CHOICE_NEEDED',
      [2, 5],
    ]);
  });
});

describe('createAuthClient', () => {
  it('says the server is unreachable (not that the address is wrong) when it cannot be reached', async () => {
    const down = createAuthClient({
      fetch: (async () => new Response('', { status: 502 })) as unknown as typeof fetch,
    });
    await expect(down.sendCode('someone@example.test')).rejects.toThrow(/not reachable/);
    const refused = createAuthClient({
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    });
    await expect(refused.sendCode('someone@example.test')).rejects.toThrow(/not reachable/);
    const bad = createAuthClient({
      fetch: (async () => new Response('{}', { status: 400 })) as unknown as typeof fetch,
    });
    await expect(bad.sendCode('not-an-email')).rejects.toThrow(/check it/);
  });

  it('a banned account is told so, not that the code was wrong (P1-14)', async () => {
    const reply = (status: number, body: object) =>
      createAuthClient({
        fetch: (async () =>
          new Response(JSON.stringify(body), { status })) as unknown as typeof fetch,
      });
    await expect(
      reply(403, { code: 'BANNED', message: 'This account has been banned.' }).verifyCode(
        'someone@example.test',
        '123456',
      ),
    ).rejects.toThrow('This account has been banned.');
    await expect(
      reply(400, { code: 'INVALID_OTP' }).verifyCode('someone@example.test', '123456'),
    ).rejects.toThrow(/wrong or has expired/);
  });
});
