// The WebSocket gateway (ws role; ROADMAP P1-06; docs/adr/0019). A signed-in connection enters a
// league's room with a seat token, gets room.state or the events it missed (RESUME), then every
// new room event in order. One live room per account: a second tab on the same room takes the
// seat, another room is refused, naming the first.
import { randomUUID } from 'node:crypto';
import { ClientCommand, type ErrorCode, PROTOCOL_VERSION } from '@arena/contracts';
import type { Auth } from '@arena/identity';
import { leagueName, memberFranchise, touchMember } from '@arena/league';
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client';
import { toHeaders } from '../http/auth';
import { replyFor } from '../http/errors';
import { roomState } from '../services/room-state';
import type { ValkeyClient } from '../valkey/client';
import { LiveLock } from './live-lock';
import { RoomEvents, RoomHub } from './room-events';
import { readSeatToken } from './seats';

/** Close codes (4000-4999 are for applications). */
export const CLOSE_NOT_SIGNED_IN = 4401;
export const CLOSE_SEAT_MOVED = 4409;

export interface GatewayDeps {
  db: Db;
  auth: Auth;
  valkey: ValkeyClient;
  prefix: string;
  /** How long a live seat outlives a crashed process (refreshed every third of it). */
  liveSeatTtlMs: number;
}

export interface Gateway {
  events: RoomEvents;
  close(): Promise<void>;
}

export async function mountGateway(app: FastifyInstance, deps: GatewayDeps): Promise<Gateway> {
  const { db, auth, valkey, prefix } = deps;
  const events = new RoomEvents(valkey, prefix);
  const connected = async () => {
    const c = valkey.duplicate(); // a connection of its own: blocking reads and subscriptions hold it
    await c.connect();
    return c;
  };
  const hub = new RoomHub(await connected(), events);
  const lock = new LiveLock(valkey, prefix, deps.liveSeatTtlMs);
  /** Connections in a room in this process, by connection id. */
  const seated = new Map<string, { userId: string; kick: () => void }>();
  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>) => {
    pending.add(p);
    p.finally(() => pending.delete(p)).catch(() => {});
    return p;
  };

  // A seat that moved to a connection in another process: that process tells us to let go.
  const movesChannel = `${prefix}:seat-moved`;
  const subscriber = await connected();
  await subscriber.subscribe(movesChannel);
  subscriber.on('message', (_channel, connId: string) => seated.get(connId)?.kick());

  // Keep live seats alive while their connections are open; drop any that moved elsewhere.
  const refresher = setInterval(
    () => {
      for (const [connId, s] of seated) {
        track(lock.refresh(s.userId, connId)).then(
          (mine) => mine || s.kick(),
          () => {},
        );
      }
    },
    Math.max(250, Math.floor(deps.liveSeatTtlMs / 3)),
  );
  refresher.unref();

  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  app.get('/ws', { websocket: true, schema: { hide: true } }, (socket, req) => {
    const connId = randomUUID();
    let lastSeq = 0; // the last room event sent on this connection
    let room: { leagueId: string; userId: string; stop: () => void } | null = null;
    let queue: Promise<unknown> = Promise.resolve();

    const sendRaw = (json: string) => socket.readyState === socket.OPEN && socket.send(json);
    const send = (type: string, payload: object) =>
      sendRaw(JSON.stringify({ v: PROTOCOL_VERSION, seq: lastSeq, at: Date.now(), type, payload }));
    const fail = (code: ErrorCode, extra: object = {}) =>
      send('error', { code, message: replyFor(code).body.error.message, ...extra });

    const leave = async () => {
      if (!room) return;
      const r = room;
      room = null;
      r.stop();
      seated.delete(connId);
      await track(lock.release(r.userId, connId));
    };

    const enter = async (userId: string, seatToken: string, resumeFrom: number | undefined) => {
      const seat = await readSeatToken(valkey, prefix, seatToken);
      if (!seat || seat.userId !== userId) return fail('NOT_IN_ROOM');
      if ((await memberFranchise(db, seat.leagueId, userId)) === null) return fail('NOT_A_MEMBER');
      if (room && room.leagueId !== seat.leagueId) await leave();
      const taken = await lock.take(userId, seat.leagueId, connId);
      if (taken.kind === 'busy') {
        const name = (await leagueName(db, taken.leagueId)) ?? 'another league';
        return send('error', {
          code: 'ALREADY_LIVE_ELSEWHERE',
          message: `You are live in "${name}". Leave that room first.`,
          liveLeague: { leagueId: taken.leagueId, name },
        });
      }
      if (taken.kind === 'moved') await valkey.publish(movesChannel, taken.fromConn);
      await touchMember(db, seat.leagueId, userId);

      // Listen first and hold new events back; then send what the client missed; then release.
      if (room) room.stop();
      let ready = false;
      const held: { seq: number; json: string }[] = [];
      const deliver = (seq: number, json: string) => {
        if (seq <= lastSeq) return; // already sent
        lastSeq = seq;
        sendRaw(json);
      };
      const stop = await hub.listen(seat.leagueId, (seq, json) =>
        ready ? deliver(seq, json) : held.push({ seq, json }),
      );
      room = { leagueId: seat.leagueId, userId, stop };
      seated.set(connId, {
        userId,
        kick: () => {
          send('seat.moved', {});
          void leave().finally(() => socket.close(CLOSE_SEAT_MOVED, 'seat moved'));
        },
      });
      const missed =
        resumeFrom === undefined ? null : await events.after(seat.leagueId, resumeFrom);
      if (missed) {
        lastSeq = resumeFrom as number;
        for (const e of missed) deliver(e.seq, e.json);
      } else {
        const head = await events.head(seat.leagueId);
        const state = await roomState(db, seat.leagueId);
        lastSeq = head;
        send('room.state', state as object);
      }
      for (const e of held) deliver(e.seq, e.json);
      ready = true;
    };

    const session = auth.api.getSession({ headers: toHeaders(req) }).then(
      (s) => s,
      () => null,
    );
    session.then((s) => {
      if (!s) {
        fail('NOT_SIGNED_IN');
        socket.close(CLOSE_NOT_SIGNED_IN, 'not signed in');
      }
    });

    // Commands run one at a time, in the order they arrive.
    socket.on('message', (raw) => {
      queue = queue.then(async () => {
        const s = await session;
        if (!s) return;
        let msg: unknown;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return fail('VALIDATION_FAILED');
        }
        if ((msg as { v?: unknown })?.v !== PROTOCOL_VERSION)
          return fail('UNSUPPORTED_PROTOCOL_VERSION');
        const cmd = ClientCommand.safeParse(msg);
        if (!cmd.success) return fail('VALIDATION_FAILED');
        const c = cmd.data;
        if (c.type === 'ping')
          return send('pong', { clientTime: c.payload.clientTime, serverTime: Date.now() });
        if (c.type === 'room.enter')
          return enter(s.user.id, c.payload.seatToken, c.payload.lastSeq);
        if (c.type === 'room.leave') return leave();
        if (!room) return fail('NOT_IN_ROOM');
        return fail('FORBIDDEN'); // bids, retention and chat arrive with their tasks (P1-07 onwards)
      });
      queue.catch((e) => req.log.error(e));
    });
    socket.on('close', () => {
      queue = queue.then(leave).catch(() => {});
      track(queue);
    });
  });

  return {
    events,
    async close() {
      clearInterval(refresher);
      // Sockets were closed by the app; wait (briefly) for their seats to be released.
      for (let i = 0; i < 40 && seated.size > 0; i++) await new Promise((r) => setTimeout(r, 50));
      await Promise.allSettled([...pending]);
      subscriber.disconnect();
      await hub.close();
    },
  };
}
