// The WebSocket endpoint (ws role). P1-05 is the skeleton: signed-in connections only, the protocol
// version check, command validation and ping/pong for the client clock. Rooms, seats, RESUME and
// the one-live-room lock come in P1-06.
import {
  ClientCommand,
  type ErrorCode,
  PROTOCOL_VERSION,
  type ServerEvent,
} from '@arena/contracts';
import type { Auth } from '@arena/identity';
import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import { toHeaders } from '../http/auth';
import { replyFor } from '../http/errors';

/** Close code for a connection that is not signed in (4000-4999 are for applications). */
export const CLOSE_NOT_SIGNED_IN = 4401;

export async function mountGateway(app: FastifyInstance, auth: Auth): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  app.get('/ws', { websocket: true, schema: { hide: true } }, (socket, req) => {
    let seq = 0;
    const send = (type: ServerEvent['type'], payload: object) =>
      socket.send(
        JSON.stringify({ v: PROTOCOL_VERSION, seq: seq++, at: Date.now(), type, payload }),
      );
    const fail = (code: ErrorCode) =>
      send('error', { code, message: replyFor(code).body.error.message });

    // Messages that arrive while the session is being checked wait for it.
    const ready = auth.api.getSession({ headers: toHeaders(req) }).then(
      (s) => s,
      () => null,
    );
    ready.then((session) => {
      if (!session) {
        fail('NOT_SIGNED_IN');
        socket.close(CLOSE_NOT_SIGNED_IN, 'not signed in');
      }
    });
    socket.on('message', async (raw) => {
      if (!(await ready)) return;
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
      if (cmd.data.type === 'ping')
        return send('pong', { clientTime: cmd.data.payload.clientTime, serverTime: Date.now() });
      return fail('NOT_IN_ROOM');
    });
  });
}
