// Sign-in on the server: Better Auth's routes under /api/auth, and the guards for our routes.
import type { Auth } from '@arena/identity';
import { requirePlayer } from '@arena/identity';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../db/client';
import { HttpError } from './errors';

export function toHeaders(req: FastifyRequest): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) for (const x of v) h.append(k, x);
    else if (v !== undefined) h.set(k, String(v));
  }
  return h;
}

/** Passes /api/auth/* to Better Auth (email codes, Google, sessions, sign-out). */
export function mountAuth(app: FastifyInstance, auth: Auth, baseURL: string): void {
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    schema: { hide: true },
    async handler(req, reply) {
      const body =
        req.method === 'POST' && req.body !== undefined ? JSON.stringify(req.body) : undefined;
      const headers = toHeaders(req);
      if (body) headers.set('content-type', 'application/json');
      const res = await auth.handler(
        new Request(new URL(req.url, baseURL), {
          method: req.method,
          headers,
          ...(body ? { body } : {}),
        }),
      );
      reply.status(res.status);
      for (const [k, v] of res.headers) if (k !== 'set-cookie') reply.header(k, v);
      const cookies = res.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);
      return reply.send(res.body ? Buffer.from(await res.arrayBuffer()) : null);
    },
  });
}

/** The signed-in user's id, or 401. */
export async function signedIn(
  auth: Auth,
  req: FastifyRequest,
): Promise<{ userId: string; email: string }> {
  const session = await auth.api.getSession({ headers: toHeaders(req) });
  if (!session) throw new HttpError('NOT_SIGNED_IN');
  signedInUsers.set(req, session.user.id);
  return { userId: session.user.id, email: session.user.email };
}

/** Who made this request, once signedIn has checked it (for the ERROR usage event, P2-07). */
const signedInUsers = new WeakMap<FastifyRequest, string>();
export const userOf = (req: FastifyRequest): string | undefined => signedInUsers.get(req);

/** A signed-in user who finished sign-up (18+, terms) and is not banned. */
export async function player(auth: Auth, db: Db, req: FastifyRequest): Promise<string> {
  const { userId } = await signedIn(auth, req);
  await requirePlayer(db, userId);
  return userId;
}
