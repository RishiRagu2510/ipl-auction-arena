// Seat tokens (README "Auth"; docs/adr/0019): one per room per user, issued over HTTP to a signed-in
// member, presented on the WebSocket to enter that room. A newer token replaces the older one.
// Tokens are random, kept only in Valkey, and never logged.
import { randomBytes } from 'node:crypto';
import type { ValkeyClient } from '../valkey/client';

export interface Seat {
  userId: string;
  leagueId: string;
}

export const SEAT_TOKEN_TTL_SECONDS = 15 * 60;

export async function issueSeatToken(
  valkey: ValkeyClient,
  prefix: string,
  seat: Seat,
): Promise<{ seatToken: string; expiresAt: number }> {
  const token = randomBytes(32).toString('base64url'); // 43 characters
  const mine = `${prefix}:seat-of:${seat.userId}:${seat.leagueId}`;
  const previous = await valkey.getset(mine, token);
  const multi = valkey
    .multi()
    .set(`${prefix}:seat:${token}`, JSON.stringify(seat), 'EX', SEAT_TOKEN_TTL_SECONDS)
    .expire(mine, SEAT_TOKEN_TTL_SECONDS);
  if (previous) multi.del(`${prefix}:seat:${previous}`);
  await multi.exec();
  return { seatToken: token, expiresAt: Date.now() + SEAT_TOKEN_TTL_SECONDS * 1000 };
}

/** The seat a token stands for, or null if it is unknown, replaced or expired. */
export async function readSeatToken(
  valkey: ValkeyClient,
  prefix: string,
  token: string,
): Promise<Seat | null> {
  const raw = await valkey.get(`${prefix}:seat:${token}`);
  return raw ? (JSON.parse(raw) as Seat) : null;
}
