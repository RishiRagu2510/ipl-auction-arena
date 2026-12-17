// Identity (ROADMAP P1-03; docs/adr/0016): sign-in by email code, the 18+ and terms gate,
// sessions, and account deletion that keeps league history. Test users are throwaway accounts on
// the reserved example.test domain in an in-memory test database.
import { randomBytes } from 'node:crypto';
import { seedCatalog } from '@arena/catalog';
import {
  accountState,
  completeProfile,
  consoleEmailSender,
  createAuth,
  displayName,
  FORMER_OWNER,
  missingSignInSchema,
  requirePlayer,
  TERMS_VERSION,
} from '@arena/identity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';
import { deleteAccount } from '../src/services/accounts';

let db: Db;
let auth: ReturnType<typeof createAuth>;
const inbox = new Map<string, string>();

beforeAll(async () => {
  db = await openDb('pglite:memory');
  await migrate(db);
  await seedCatalog(db);
  auth = createAuth({
    dialect: db.kyselyDialect(),
    secret: randomBytes(32).toString('hex'), // a fresh secret per run; never a real one
    baseURL: 'http://localhost:3000',
    email: { sendSignInCode: async (to, code) => void inbox.set(to, code) },
  });
});
afterAll(async () => {
  await db.close();
});

const waitForCode = async (email: string) => {
  for (let i = 0; i < 50 && !inbox.has(email); i++) await new Promise((r) => setTimeout(r, 10));
  const code = inbox.get(email);
  inbox.delete(email);
  if (!code) throw new Error(`no code for ${email}`);
  return code;
};

/** Signs in with an email code; returns the user id and the session cookie. */
async function signIn(email: string) {
  await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
  const res = await auth.api.signInEmailOTP({
    body: { email, otp: await waitForCode(email) },
    asResponse: true,
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] as string;
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!session) throw new Error('no session');
  return { userId: session.user.id, cookie };
}
const sessionOf = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });

describe('sign-in schema', () => {
  it('has every table and column Better Auth expects', async () => {
    expect(await missingSignInSchema(auth, db)).toEqual([]);
  });
});

describe('signing up (P1-03 "done when")', () => {
  it('a new user signs in with an email code and must then confirm 18+ and accept the terms', async () => {
    const { userId, cookie } = await signIn('new.owner@example.test');
    expect(userId).toMatch(/^[0-9a-f-]{36}$/); // a UUID made by PostgreSQL
    expect((await sessionOf(cookie))?.user.email).toBe('new.owner@example.test');
    expect(await accountState(db, userId)).toBe('NEEDS_PROFILE');
    await expect(requirePlayer(db, userId)).rejects.toMatchObject({ code: 'AGE_NOT_CONFIRMED' });

    // Without the 18+ box: refused.
    await expect(
      completeProfile(db, userId, {
        displayName: 'Owner',
        ageConfirmed: false,
        termsVersion: TERMS_VERSION,
      }),
    ).rejects.toMatchObject({
      code: 'AGE_NOT_CONFIRMED',
    });
    // An old or unknown terms version: refused.
    await expect(
      completeProfile(db, userId, {
        displayName: 'Owner',
        ageConfirmed: true,
        termsVersion: '0.0',
      }),
    ).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
    });
    expect(await accountState(db, userId)).toBe('NEEDS_PROFILE');

    await completeProfile(db, userId, {
      displayName: 'Owner',
      ageConfirmed: true,
      termsVersion: TERMS_VERSION,
    });
    expect(await accountState(db, userId)).toBe('READY');
    await expect(requirePlayer(db, userId)).resolves.toBeUndefined();
    const profile = (
      await db.query<{ terms_version: string; age: boolean }>(
        'SELECT terms_version, age_confirmed_at IS NOT NULL AS age FROM identity.user_profiles WHERE user_id = $1',
        [userId],
      )
    ).rows[0];
    expect(profile).toEqual({ terms_version: TERMS_VERSION, age: true });
  });

  it('a wrong code three times locks that code (Better Auth allowedAttempts 3)', async () => {
    const email = 'careless@example.test';
    await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    const good = await waitForCode(email);
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) {
      const r = await auth.api.signInEmailOTP({ body: { email, otp: bad }, asResponse: true });
      expect(r.status).toBeGreaterThanOrEqual(400);
    }
    const r = await auth.api.signInEmailOTP({ body: { email, otp: good }, asResponse: true });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it('signing in again with the same email reaches the same account', async () => {
    const a = await signIn('returning@example.test');
    const b = await signIn('returning@example.test');
    expect(b.userId).toBe(a.userId);
  });
});

describe('configuration', () => {
  it('turns on Google only when the owner has created a client (decision D5)', () => {
    const base = {
      dialect: db.kyselyDialect(),
      secret: randomBytes(32).toString('hex'),
      baseURL: 'http://localhost:3000',
      email: consoleEmailSender({}),
    };
    expect(createAuth(base).options.socialProviders).toEqual({});
    const withGoogle = createAuth({
      ...base,
      google: { clientId: 'stand-in-id', clientSecret: 'stand-in-secret' },
    });
    expect(Object.keys(withGoogle.options.socialProviders ?? {})).toEqual(['google']);
  });

  it('refuses a short secret, and the console email sender in production', () => {
    expect(() =>
      createAuth({
        dialect: db.kyselyDialect(),
        secret: 'short',
        baseURL: 'http://x',
        email: consoleEmailSender({}),
      }),
    ).toThrow(/32/);
    expect(() => consoleEmailSender({ NODE_ENV: 'production' })).toThrow(/development only/);
  });
});

describe('deleting an account (P1-03 "done when")', () => {
  it('removes personal data, hands the franchise to a bot and passes creator duty, and keeps league history', async () => {
    const leaver = await signIn('leaver@example.test');
    const stayer = await signIn('stayer@example.test');
    await completeProfile(db, leaver.userId, {
      displayName: 'Leaver',
      ageConfirmed: true,
      termsVersion: TERMS_VERSION,
    });
    await completeProfile(db, stayer.userId, {
      displayName: 'Stayer',
      ageConfirmed: true,
      termsVersion: TERMS_VERSION,
    });

    const league = (
      await db.query<{ id: string }>(
        `INSERT INTO league.leagues (name, owner_id, room_code, join_password_hash) VALUES ('History league', $1, 'HSTRY234', 'test-hash') RETURNING id`,
        [leaver.userId],
      )
    ).rows[0] as { id: string };
    await db.query(
      'INSERT INTO league.league_franchises (league_id, franchise_id) SELECT $1, id FROM catalog.franchises',
      [league.id],
    );
    await db.query(
      'UPDATE league.league_franchises SET owner_user_id = $1 WHERE league_id = $2 AND franchise_id = 1',
      [leaver.userId, league.id],
    );
    await db.query(
      'UPDATE league.league_franchises SET owner_user_id = $1 WHERE league_id = $2 AND franchise_id = 6',
      [stayer.userId, league.id],
    );
    const player = (
      await db.query<{ id: string }>(`SELECT id FROM catalog.players WHERE name = 'Devon Conway'`)
    ).rows[0] as { id: string };
    await db.query(
      `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source) VALUES ($1, 1, $2, 1, 1200, 'AUCTION')`,
      [league.id, player.id],
    );
    await db.query(
      `INSERT INTO league.chat_messages (league_id, user_id, body) VALUES ($1, $2, 'Good game')`,
      [league.id, leaver.userId],
    );

    await deleteAccount(db, leaver.userId);

    // Personal data gone; the person is signed out everywhere.
    const u = (
      await db.query(
        'SELECT email, name, deleted_at IS NOT NULL AS deleted FROM identity.users WHERE id = $1',
        [leaver.userId],
      )
    ).rows[0];
    expect(u).toEqual({ email: null, name: '', deleted: true });
    for (const t of ['sessions', 'accounts', 'user_profiles']) {
      expect(
        (await db.query(`SELECT 1 FROM identity.${t} WHERE user_id = $1`, [leaver.userId])).rows,
      ).toEqual([]);
    }
    expect(await sessionOf(leaver.cookie)).toBeNull();
    expect(await accountState(db, leaver.userId)).toBe('DELETED');
    await expect(requirePlayer(db, leaver.userId)).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });

    // History intact; the name shows as "Former owner".
    expect(
      (
        await db.query('SELECT franchise_id, price FROM league.contracts WHERE league_id = $1', [
          league.id,
        ])
      ).rows,
    ).toEqual([{ franchise_id: 1, price: 1200 }]);
    expect(
      (
        await db.query('SELECT body, user_id FROM league.chat_messages WHERE league_id = $1', [
          league.id,
        ])
      ).rows,
    ).toEqual([{ body: 'Good game', user_id: leaver.userId }]);
    expect(await displayName(db, leaver.userId)).toBe(FORMER_OWNER);
    expect(await displayName(db, stayer.userId)).toBe('Stayer');

    // A bot runs the franchise; the other human member becomes the creator.
    expect(
      (
        await db.query(
          'SELECT owner_user_id FROM league.league_franchises WHERE league_id = $1 AND franchise_id = 1',
          [league.id],
        )
      ).rows,
    ).toEqual([{ owner_user_id: null }]);
    expect(
      (await db.query('SELECT owner_id FROM league.leagues WHERE id = $1', [league.id])).rows,
    ).toEqual([{ owner_id: stayer.userId }]);

    // The same email can sign up again later, as a new person with no history.
    const again = await signIn('leaver@example.test');
    expect(again.userId).not.toBe(leaver.userId);
    expect(await accountState(db, again.userId)).toBe('NEEDS_PROFILE');
  });

  it('cannot delete the same account twice', async () => {
    const gone = await signIn('twice@example.test');
    await deleteAccount(db, gone.userId);
    await expect(deleteAccount(db, gone.userId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
