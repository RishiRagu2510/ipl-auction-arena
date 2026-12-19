// Opt-in usage analytics (ROADMAP P2-07; README acceptance: no event is stored without consent;
// withdrawing consent stops new events; events hold no IP address, chat text or password; events
// older than 12 months are removed). Owner decisions, 19 Dec 2026 (docs/adr/0035): an unticked box
// at sign-up and a Settings switch; withdrawing deletes past events; admins see counts only.
// Users are throwaway accounts on the reserved example.test domain.
import { randomBytes } from 'node:crypto';
import { purgeOldAnalytics, recordEvent } from '@arena/identity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
const ADMIN = 'usage.admin@example.test';

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    ADMIN_EMAILS: ADMIN,
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

const client = () => httpClient(app.url, inbox);
const call = (method: string, path: string, cookie?: string, body?: unknown) =>
  client().call(method, path, cookie, body);
let n = 0;
const emailFor = (name: string) => `${name.toLowerCase()}.${++n}@example.test`;
/** Signs up with the analytics box ticked or not. */
async function signUp(name: string, consent?: boolean) {
  const email = emailFor(name);
  const cookie = await client().signIn(email);
  const r = await call('PUT', '/api/me/profile', cookie, {
    displayName: name,
    ageConfirmed: true,
    termsVersion: '0.1',
    ...(consent === undefined ? {} : { analyticsConsent: consent }),
  });
  expect(r.status).toBe(204);
  const me = await call('GET', '/api/me', cookie);
  return { cookie, email, userId: me.body.userId as string, consent: me.body.analyticsConsent };
}
const pseudonym = async (userId: string) =>
  (
    await app.db.query<{ id: string | null }>(
      'SELECT analytics_id::text AS id FROM identity.user_profiles WHERE user_id = $1',
      [userId],
    )
  ).rows[0]?.id ?? null;
const eventsOf = async (pseudo: string | null) =>
  pseudo
    ? (
        await app.db.query<{ event: string; props: Record<string, unknown> }>(
          'SELECT event, props FROM identity.analytics_events WHERE pseudo_user = $1 ORDER BY id',
          [pseudo],
        )
      ).rows
    : [];
const allEvents = async () =>
  (await app.db.query<{ n: number }>('SELECT count(*)::int AS n FROM identity.analytics_events'))
    .rows[0]?.n ?? 0;

describe('consent', () => {
  it('is off by default: nothing is stored for an account that did not opt in', async () => {
    const before = await allEvents();
    const a = await signUp('Quiet');
    expect(a.consent).toBe(false);
    expect(await pseudonym(a.userId)).toBeNull();
    const made = await call('POST', '/api/leagues', a.cookie, {
      name: 'Quiet league',
      password: 'room password',
      franchiseId: 1,
    });
    expect(made.status).toBe(201);
    expect(await recordEvent(app.db, a.userId, { event: 'LEAGUE_JOINED', props: {} })).toBe(0);
    expect(await allEvents()).toBe(before);
  });

  it('the sign-up box opts in: sign-up, league created and joined are recorded under a pseudonym only', async () => {
    const a = await signUp('Keen', true);
    expect(a.consent).toBe(true);
    const pseudo = await pseudonym(a.userId);
    expect(pseudo).toMatch(/^[0-9a-f-]{36}$/);
    expect(pseudo).not.toBe(a.userId);
    const made = await call('POST', '/api/leagues', a.cookie, {
      name: 'Keen league',
      password: 'secret room password',
      franchiseId: 1,
    });
    const b = await signUp('Friend', true);
    const joined = await call('POST', '/api/leagues/join', b.cookie, {
      roomCode: made.body.roomCode,
      password: 'secret room password',
      franchiseId: 2,
    });
    expect(joined.status).toBe(200);
    expect((await eventsOf(pseudo)).map((e) => e.event)).toEqual(['SIGNED_UP', 'LEAGUE_CREATED']);
    expect((await eventsOf(await pseudonym(b.userId))).map((e) => e.event)).toEqual([
      'SIGNED_UP',
      'LEAGUE_JOINED',
    ]);
    // Nothing that names or reaches the person: no user id, email, name, IP, room code or password.
    const raw = JSON.stringify(
      (await app.db.query('SELECT * FROM identity.analytics_events')).rows,
    );
    for (const secret of [
      a.userId,
      b.userId,
      a.email,
      b.email,
      'Keen',
      'Friend',
      '127.0.0.1',
      '::1',
      'secret room password',
      made.body.roomCode,
      made.body.leagueId,
    ])
      expect(raw).not.toContain(secret);
  });

  it('withdrawing stops new events and deletes the old ones; opting in again starts a new pseudonym', async () => {
    const a = await signUp('Changes', true);
    const first = await pseudonym(a.userId);
    expect(await eventsOf(first)).toHaveLength(1);
    const off = await call('PUT', '/api/me/analytics-consent', a.cookie, { consent: false });
    expect(off.body).toEqual({ analyticsConsent: false });
    expect(await eventsOf(first)).toEqual([]);
    expect(await pseudonym(a.userId)).toBeNull();
    await call('POST', '/api/leagues', a.cookie, {
      name: 'After withdrawal',
      password: 'room password',
      franchiseId: 1,
    });
    expect(
      (
        await app.db.query(
          "SELECT 1 FROM identity.analytics_events WHERE event = 'LEAGUE_CREATED' AND pseudo_user = $1",
          [first],
        )
      ).rows,
    ).toEqual([]);
    const on = await call('PUT', '/api/me/analytics-consent', a.cookie, { consent: true });
    expect(on.body).toEqual({ analyticsConsent: true });
    const second = await pseudonym(a.userId);
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect((await call('GET', '/api/me', a.cookie)).body.analyticsConsent).toBe(true);
    // Signed out: no change.
    expect(
      (await call('PUT', '/api/me/analytics-consent', undefined, { consent: true })).status,
    ).toBe(401);
  });

  it('deleting the account deletes its events', async () => {
    const a = await signUp('Leaving', true);
    const pseudo = await pseudonym(a.userId);
    expect(await eventsOf(pseudo)).toHaveLength(1);
    expect((await call('DELETE', '/api/me', a.cookie)).status).toBe(204);
    expect(await eventsOf(pseudo)).toEqual([]);
  });
});

describe('what an event may hold', () => {
  it('only the fixed list, with its own props: free text is refused', async () => {
    const a = await signUp('Strict', true);
    await expect(
      recordEvent(app.db, a.userId, {
        event: 'LEAGUE_CREATED',
        props: { message: 'chat text' },
      } as never),
    ).rejects.toThrow();
    await expect(
      recordEvent(app.db, a.userId, { event: 'CHAT_SENT', props: {} } as never),
    ).rejects.toThrow();
    await expect(
      app.db.query(
        "INSERT INTO identity.analytics_events (pseudo_user, event) VALUES ('x', 'PAGE_VIEW')",
      ),
    ).rejects.toThrow();
    expect(
      await recordEvent(app.db, a.userId, {
        event: 'ERROR',
        props: { code: 'INTERNAL_ERROR', route: '/api/leagues/:id' },
      }),
    ).toBe(1);
  });
});

describe('keeping and counting', () => {
  it('deletes events older than 12 months, keeps newer ones', async () => {
    const a = await signUp('Old', true);
    const pseudo = await pseudonym(a.userId);
    await app.db.query(
      `INSERT INTO identity.analytics_events (pseudo_user, event, created_at) VALUES
         ($1, 'LEAGUE_JOINED', now() - interval '12 months 1 day'),
         ($1, 'LEAGUE_JOINED', now() - interval '11 months')`,
      [pseudo],
    );
    expect(await purgeOldAnalytics(app.db)).toBeGreaterThanOrEqual(1);
    const left = (
      await app.db.query<{ old: boolean }>(
        "SELECT created_at < now() - interval '12 months' AS old FROM identity.analytics_events WHERE pseudo_user = $1",
        [pseudo],
      )
    ).rows;
    expect(left).toHaveLength(2); // the sign-up and the 11-month-old one
    expect(left.every((r) => !r.old)).toBe(true);
  });

  it('admins see weekly counts and how many opted in, never a person; others get 403', async () => {
    const admin = await client().player(ADMIN, 'Usage Admin');
    const r = await call('GET', '/api/admin/analytics', admin);
    expect(r.status).toBe(200);
    expect(r.body.weeks).toHaveLength(12);
    const thisWeek = r.body.weeks[11];
    expect(new Date(`${thisWeek.weekStart}T00:00:00Z`).getUTCDay()).toBe(1); // Monday
    expect(thisWeek.counts.SIGNED_UP).toBeGreaterThanOrEqual(4); // Keen, Friend, Strict, Old (two were deleted)
    expect(r.body.consented).toBeGreaterThanOrEqual(4);
    expect(r.body.accounts).toBeGreaterThan(r.body.consented);
    expect(JSON.stringify(r.body)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/); // no ids of any kind
    const other = await signUp('NotAdmin');
    expect((await call('GET', '/api/admin/analytics', other.cookie)).status).toBe(403);
  });
});
