// The WebSocket gateway (ws role; ROADMAP P1-06; docs/adr/0019). A signed-in connection enters a
// league's room with a seat token, gets room.state or the events it missed (RESUME), then every
// new room event in order. One live room per account: a second tab on the same room takes the
// seat, another room is refused, naming the first.
import { randomUUID } from 'node:crypto';
import type { AuctionEngine } from '@arena/auction';
import { ClientCommand, type ErrorCode, PROTOCOL_VERSION } from '@arena/contracts';
import type { Auth } from '@arena/identity';
import { auctionSettings, leagueName, memberFranchise, touchMember } from '@arena/league';
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client';
import { toHeaders } from '../http/auth';
import { HttpError, replyFor } from '../http/errors';
import type { Metrics } from '../observability/metrics';
import { kickChannel } from '../services/admin';
import type { Alert } from '../services/alerts';
import { track as trackUsage } from '../services/analytics';
import { pauseAuction, resumeAuction, skipAuction, startAuction } from '../services/auction';
import { ChatService } from '../services/chat';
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
  engine: AuctionEngine;
  /** Queues a "your turn" alert (docs/adr/0072). */
  alert?: (a: Alert) => Promise<void>;
  /** Development and browser tests only (DEV_AUCTION_TIMER_MS): a faster auction clock. */
  timing?: { timerMs: number; gapMs: number; rtmMs?: number };
  /** Bid timings and open sockets (P7-04). */
  metrics?: Pick<Metrics, 'bid' | 'socket'>;
}

export interface Gateway {
  events: RoomEvents;
  close(): Promise<void>;
}

export async function mountGateway(app: FastifyInstance, deps: GatewayDeps): Promise<Gateway> {
  const { db, auth, valkey, prefix } = deps;
  const events = new RoomEvents(valkey, prefix);
  const chat = new ChatService({ db, valkey, prefix, events });
  const connected = async () => {
    const c = valkey.duplicate(); // a connection of its own: blocking reads and subscriptions hold it
    await c.connect();
    return c;
  };
  const hub = new RoomHub(await connected(), events);
  const lock = new LiveLock(valkey, prefix, deps.liveSeatTtlMs);
  /** Connections in a room in this process, by connection id. */
  const seated = new Map<string, { userId: string; kick: () => void; ban: () => void }>();
  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>) => {
    pending.add(p);
    p.finally(() => pending.delete(p)).catch(() => {});
    return p;
  };

  // A seat that moved to a connection in another process: that process tells us to let go.
  const movesChannel = `${prefix}:seat-moved`;
  const subscriber = await connected();
  // A banned account (P1-14): every connection of that user in this process closes.
  const kicks = kickChannel(prefix);
  await subscriber.subscribe(movesChannel, kicks);
  subscriber.on('message', (channel, value: string) => {
    if (channel === kicks) {
      for (const s of seated.values()) if (s.userId === value) s.ban();
    } else seated.get(value)?.kick();
  });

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
    deps.metrics?.socket(1);
    let lastSeq = 0; // the last room event sent on this connection
    let room: { leagueId: string; userId: string; franchiseId: number; stop: () => void } | null =
      null;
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

    const enter = async (
      userId: string,
      seatToken: string,
      resumeFrom: number | undefined,
      move: boolean,
    ) => {
      const seat = await readSeatToken(valkey, prefix, seatToken);
      if (!seat || seat.userId !== userId) return fail('NOT_IN_ROOM');
      const franchiseId = await memberFranchise(db, seat.leagueId, userId);
      if (franchiseId === null) return fail('NOT_A_MEMBER');
      if (room && room.leagueId !== seat.leagueId) await leave();
      const taken = await lock.take(userId, seat.leagueId, connId, move);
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
      room = { leagueId: seat.leagueId, userId, franchiseId, stop };
      seated.set(connId, {
        userId,
        kick: () => {
          send('seat.moved', {});
          void leave().finally(() => socket.close(CLOSE_SEAT_MOVED, 'seat moved'));
        },
        ban: () => {
          fail('BANNED');
          void leave().finally(() => socket.close(CLOSE_NOT_SIGNED_IN, 'banned'));
        },
      });
      const missed =
        resumeFrom === undefined ? null : await events.after(seat.leagueId, resumeFrom);
      if (missed) {
        lastSeq = resumeFrom as number;
        for (const e of missed) deliver(e.seq, e.json);
      } else {
        const head = await events.head(seat.leagueId);
        const state = await roomState(db, seat.leagueId, deps.engine);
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
          return enter(s.user.id, c.payload.seatToken, c.payload.lastSeq, c.payload.move === true);
        if (c.type === 'room.leave') return leave();
        if (!room) return fail('NOT_IN_ROOM');
        const auction = {
          db,
          engine: deps.engine,
          ...(deps.timing ? { timing: deps.timing } : {}),
        };
        if (c.type === 'chat.send') {
          // Sent messages reach everyone (the sender too) as chat.message on the room stream.
          const refused = await chat.send(room.leagueId, room.userId, c.payload.body);
          return refused ? fail(refused) : undefined;
        }
        if (c.type === 'react') {
          const refused = await chat.react(room.leagueId, room.userId, c.payload.reaction);
          return refused ? fail(refused) : undefined;
        }
        try {
          if (c.type === 'bid') {
            const t0 = performance.now();
            const r = await deps.engine
              .bid(room.leagueId, {
                franchiseId: room.franchiseId,
                amount: c.payload.amount,
                seenSeq: c.payload.seenSeq,
                commandId: c.commandId,
                lotId: c.payload.lotId,
              })
              .catch((e: unknown) => {
                deps.metrics?.bid('error', (performance.now() - t0) / 1000);
                throw e;
              });
            deps.metrics?.bid(r.kind, (performance.now() - t0) / 1000);
            // An accepted bid reaches everyone (this client too) as bid.placed on the room stream.
            if (r.kind === 'rejected')
              send('bid.rejected', { commandId: c.commandId, code: r.code, current: r.current });
            return;
          }
          if (c.type === 'rtm.decide' || c.type === 'rtm.raise') {
            // An accepted step reaches everyone as rtm.* (and lot.sold) on the room stream.
            const r = await deps.engine.rtm(room.leagueId, {
              franchiseId: room.franchiseId,
              lotId: c.payload.lotId,
              commandId: c.commandId,
              ...(c.type === 'rtm.decide'
                ? c.payload.use
                  ? { action: 'use' as const, amount: c.payload.amount ?? 0 }
                  : { action: 'pass' as const }
                : { action: 'raise' as const, amount: c.payload.amount ?? 0 }),
            });
            return r.kind === 'rejected' ? fail(r.code) : undefined;
          }
          if (c.type === 'auction.start') {
            const started = await startAuction(auction, room.leagueId, room.userId);
            // Everyone sees the phase change at once (the first lot opens after the lot gap).
            const state =
              started === 'started' ? await roomState(db, room.leagueId, deps.engine) : null;
            if (state && state.phase === 'AUCTION') {
              const settings = await auctionSettings(db, room.leagueId);
              await trackUsage(db, room.userId, {
                event: 'AUCTION_STARTED',
                props: { seasonNo: state.seasonNo, kind: settings?.kind ?? 'MEGA' },
              });
              if (settings)
                await deps.alert?.({
                  kind: 'AUCTION',
                  leagueId: room.leagueId,
                  seasonId: settings.seasonId,
                  startedBy: room.userId,
                });
              // With the live purses and each franchise's RTM cards.
              await events.publish(room.leagueId, 'season.phase', {
                seasonNo: state.seasonNo,
                phase: 'AUCTION',
                franchises: state.franchises,
              });
            }
            return;
          }
          if (c.type === 'auction.pause') return pauseAuction(auction, room.leagueId, room.userId);
          if (c.type === 'auction.resume')
            return resumeAuction(auction, room.leagueId, room.userId);
          if (c.type === 'auction.skip_player')
            return skipAuction(auction, room.leagueId, room.userId, 'player');
          if (c.type === 'auction.skip_set')
            return skipAuction(auction, room.leagueId, room.userId, 'set');
          if (c.type === 'auction.skip_to_tournament')
            return skipAuction(auction, room.leagueId, room.userId, 'tournament');
        } catch (e) {
          if (e instanceof HttpError) return fail(e.code);
          req.log.error(e);
          return;
        }
        return fail('FORBIDDEN');
      });
      queue.catch((e) => req.log.error(e));
    });
    socket.on('close', () => {
      deps.metrics?.socket(-1);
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
