// Scheduled sessions and reminders (ROADMAP P3-03 "done when": each reminder is sent once and
// nothing goes to people who opted out; README: reminders never contain the password). Owner
// decisions, 19 Dec 2026 (docs/adr/0039): email by generic SMTP, web push with VAPID keys. The
// reminder job is called with a test clock; email and push go to recording fakes. Throwaway
// example.test accounts.
import { randomBytes } from 'node:crypto';
import type { EmailMessage } from '@arena/identity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { emailFromEnv, smtpEmailSender } from '../src/notify/email';
import { type PushPayload, pushFromEnv } from '../src/notify/push';
import { reminderEmail, sendDueReminders } from '../src/services/reminders';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
const mails: EmailMessage[] = [];
const pushes: { endpoint: string; payload: PushPayload }[] = [];
const GONE = 'https://push.example.test/gone';
const email = {
  sendSignInCode: async (to: string, code: string) => void inbox.set(to, code),
  sendMail: async (m: EmailMessage) => void mails.push(m),
};
const push = {
  publicKey: 'BTestPublicKey',
  send: async (s: { endpoint: string }, payload: PushPayload) => {
    if (s.endpoint === GONE) return 'gone' as const;
    pushes.push({ endpoint: s.endpoint, payload });
    return 'sent' as const;
  },
};

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
  };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, push, logger: false },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

const call = (method: string, path: string, cookie?: string, body?: unknown) =>
  httpClient(app.url, inbox).call(method, path, cookie, body);
let n = 0;
const member = async (name: string) => {
  const address = `${name.toLowerCase()}.${++n}@example.test`;
  return { cookie: await httpClient(app.url, inbox).player(address, name), address };
};
const deps = { db: () => app.db, email, push, appUrl: 'https://arena.example' };
const run = (now: number) =>
  sendDueReminders({ db: deps.db(), email, push, appUrl: deps.appUrl }, now);
const H = 60 * 60_000;

/** A league with its creator and three members (franchises 1, 2, 3, 4). */
async function league(label: string) {
  const creator = await member(`${label}Creator`);
  const made = await call('POST', '/api/leagues', creator.cookie, {
    name: `${label} League`,
    password: 'very secret room password',
    franchiseId: 1,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  const members = [];
  for (const [i, who] of ['Asha', 'Bilal', 'Chitra'].entries()) {
    const m = await member(`${label}${who}`);
    await call('POST', '/api/leagues/join', m.cookie, {
      roomCode,
      password: 'very secret room password',
      franchiseId: i + 2,
    });
    members.push(m);
  }
  return {
    leagueId,
    roomCode,
    creator,
    members: members as [typeof creator, typeof creator, typeof creator],
  };
}
const schedule = async (leagueId: string, cookie: string, startsAt: number, note?: string) =>
  call('POST', `/api/leagues/${leagueId}/sessions`, cookie, {
    startsAt,
    ...(note ? { note } : {}),
  });

describe('reminders', () => {
  it('email 24 h and 15 min before, push 15 min before; each once; nobody who opted out', async () => {
    const l = await league('Remind');
    const [asha, bilal, chitra] = l.members;
    // Bilal switches email off; Asha switches push off; Chitra and Asha register browsers.
    expect(
      (
        await call('PUT', '/api/me/notification-preferences', bilal.cookie, {
          emailReminders: false,
        })
      ).body,
    ).toEqual({ emailReminders: false, pushReminders: true });
    await call('PUT', '/api/me/notification-preferences', asha.cookie, { pushReminders: false });
    for (const [who, endpoint] of [
      [chitra, 'https://push.example.test/chitra'],
      [chitra, GONE],
      [asha, 'https://push.example.test/asha'],
    ] as const)
      expect(
        (
          await call('POST', '/api/me/push-subscriptions', who.cookie, {
            endpoint,
            expirationTime: null,
            keys: { p256dh: 'BPublicKeyOfTheBrowser', auth: 'authsecret' },
          })
        ).status,
      ).toBe(204);
    expect((await call('GET', '/api/me', bilal.cookie)).body.notifications).toEqual({
      emailReminders: false,
      pushReminders: true,
    });

    const startsAt = Date.now() + 48 * H;
    const made = await schedule(l.leagueId, l.creator.cookie, startsAt, 'Mini auction night');
    expect(made.status).toBe(201);
    mails.length = 0;
    pushes.length = 0;

    // Not yet due.
    expect(await run(startsAt - 24 * H - 60_000)).toEqual({ emails: 0, pushes: 0 });
    // 24 hours before: email to everyone with email on (not Bilal); no push yet.
    expect(await run(startsAt - 24 * H + 1000)).toEqual({ emails: 3, pushes: 0 });
    expect(mails.map((m) => m.to).sort()).toEqual(
      [l.creator.address, asha.address, chitra.address].sort(),
    );
    expect(mails[0]?.subject).toBe('Remind League plays in 24 hours');
    // Again, and twice at once: nothing more.
    const again = await Promise.all([run(startsAt - 24 * H + 2000), run(startsAt - 24 * H + 3000)]);
    expect(again).toEqual([
      { emails: 0, pushes: 0 },
      { emails: 0, pushes: 0 },
    ]);
    // 15 minutes before: email again, and push to Chitra's browser (Asha switched push off).
    const at15 = await Promise.all([
      run(startsAt - 15 * 60_000 + 1000),
      run(startsAt - 15 * 60_000 + 1500),
    ]);
    expect(at15.reduce((t, r) => t + r.emails, 0)).toBe(3);
    expect(at15.reduce((t, r) => t + r.pushes, 0)).toBe(1);
    expect(mails).toHaveLength(6);
    expect(new Set(mails.map((m) => `${m.to}|${m.subject}`)).size).toBe(6);
    expect(pushes).toEqual([
      {
        endpoint: 'https://push.example.test/chitra',
        payload: {
          title: 'Remind League plays in 15 minutes',
          body: 'Mini auction night',
          url: `/league/${l.leagueId}/room`,
        },
      },
    ]);
    // The push service said the other browser is gone: it is forgotten.
    const left = await app.db.query<{ endpoint: string }>(
      'SELECT endpoint FROM identity.push_subscriptions ORDER BY endpoint',
    );
    expect(left.rows.map((r) => r.endpoint)).not.toContain(GONE);
    // Never the password or the room code.
    for (const m of mails) {
      expect(m.text).not.toContain('very secret room password');
      expect(m.text).not.toContain(l.roomCode);
      expect(m.text).toContain('Remind League');
      expect(m.text).toContain(`https://arena.example/league/${l.leagueId}/room`);
      expect(m.text).toContain('Mini auction night');
    }
    expect(JSON.stringify(pushes)).not.toContain('very secret room password');
    // Once it has started, nothing.
    expect(await run(startsAt + 1000)).toEqual({ emails: 0, pushes: 0 });
  });

  it('a session scheduled less than a day ahead skips the 24-hour email; a cancelled one sends nothing', async () => {
    const l = await league('Soon');
    mails.length = 0;
    const soon = Date.now() + 2 * H;
    expect((await schedule(l.leagueId, l.creator.cookie, soon)).status).toBe(201);
    expect(await run(Date.now() + 60_000)).toEqual({ emails: 0, pushes: 0 }); // the 24 h time had passed
    expect((await run(soon - 15 * 60_000 + 1000)).emails).toBe(4);
    expect(mails.every((m) => m.subject === 'Soon League plays in 15 minutes')).toBe(true);

    const later = Date.now() + 30 * H;
    const s = (await schedule(l.leagueId, l.creator.cookie, later)).body as { sessionId: string };
    expect(
      (await call('DELETE', `/api/leagues/${l.leagueId}/sessions/${s.sessionId}`, l.creator.cookie))
        .status,
    ).toBe(204);
    mails.length = 0;
    await run(later - 24 * H + 1000);
    await run(later - 15 * 60_000 + 1000);
    expect(mails).toEqual([]);
  });
});

describe('scheduling', () => {
  it('the creator schedules and cancels; members see upcoming sessions; times and notes are checked', async () => {
    const l = await league('Plan');
    const [asha] = l.members;
    const outsider = await member('Outsider');
    const t = Date.now() + 3 * 24 * H;
    expect((await schedule(l.leagueId, asha.cookie, t)).body.error.code).toBe('NOT_CREATOR');
    expect(
      (await schedule(l.leagueId, l.creator.cookie, Date.now() - 60_000)).body.error.code,
    ).toBe('SESSION_TIME_INVALID');
    expect(
      (await schedule(l.leagueId, l.creator.cookie, Date.now() + 400 * 24 * H)).body.error.code,
    ).toBe('SESSION_TIME_INVALID');
    expect((await schedule(l.leagueId, l.creator.cookie, t, 'x'.repeat(201))).status).toBe(400);
    const a = (await schedule(l.leagueId, l.creator.cookie, t + H, 'Second')).body;
    const b = (await schedule(l.leagueId, l.creator.cookie, t, 'First')).body;
    const list = (await call('GET', `/api/leagues/${l.leagueId}/sessions`, asha.cookie)).body;
    expect(list.sessions).toEqual([
      { sessionId: b.sessionId, startsAt: b.startsAt, note: 'First' },
      { sessionId: a.sessionId, startsAt: a.startsAt, note: 'Second' },
    ]);
    expect(Math.abs(b.startsAt - t)).toBeLessThan(1000);
    expect(
      (await call('GET', `/api/leagues/${l.leagueId}/sessions`, outsider.cookie)).body.error.code,
    ).toBe('NOT_A_MEMBER');
    expect(
      (await call('DELETE', `/api/leagues/${l.leagueId}/sessions/${a.sessionId}`, asha.cookie)).body
        .error.code,
    ).toBe('NOT_CREATOR');
    await call('DELETE', `/api/leagues/${l.leagueId}/sessions/${a.sessionId}`, l.creator.cookie);
    expect(
      (await call('GET', `/api/leagues/${l.leagueId}/sessions`, asha.cookie)).body.sessions,
    ).toHaveLength(1);
    // Push subscriptions must be https endpoints; the config tells browsers the public key.
    expect(
      (
        await call('POST', '/api/me/push-subscriptions', asha.cookie, {
          endpoint: 'http://insecure.example.test/x',
          keys: { p256dh: 'k', auth: 'a' },
        })
      ).status,
    ).toBe(400);
    expect((await call('GET', '/api/config')).body.pushPublicKey).toBe('BTestPublicKey');
  });
});

describe('email and push set-up', () => {
  it('SMTP builds plain-text messages with the sender address; bad settings are refused', async () => {
    const sent: { message: Buffer | string }[] = [];
    const smtp = smtpEmailSender(
      { jsonTransport: true },
      'Auction Arena <no-reply@example.test>',
      (i) => sent.push(i as { message: string }),
    );
    await smtp.sendSignInCode('someone@example.test', '123456');
    const r = {
      sessionId: '00000000-0000-4000-8000-000000000000',
      leagueId: '00000000-0000-4000-8000-000000000001',
      leagueName: 'Friday League',
      startsAt: Date.UTC(2026, 11, 24, 14, 30),
      note: null,
      kind: 'EMAIL_24H' as const,
      memberIds: [],
    };
    await smtp.sendMail?.({
      to: 'someone@example.test',
      ...reminderEmail(r, 'https://arena.example'),
    });
    const [code, reminder] = sent.map((s) => JSON.parse(String(s.message)));
    expect(code).toMatchObject({
      from: { address: 'no-reply@example.test', name: 'Auction Arena' },
      to: [{ address: 'someone@example.test' }],
      subject: 'Your Auction Arena sign-in code: 123456',
    });
    expect(reminder.subject).toBe('Friday League plays in 24 hours');
    expect(reminder.text).toContain('2026-12-24 14:30 UTC');
    expect(() => emailFromEnv({ SMTP_URL: 'http://x' })).toThrow(/SMTP_URL/);
    expect(() => emailFromEnv({ SMTP_URL: 'smtps://u:p@smtp.example.test:465' })).toThrow(
      /EMAIL_FROM/,
    );
    expect(() => emailFromEnv({ NODE_ENV: 'production' })).toThrow(/development only/);
    expect(pushFromEnv({})).toBeNull();
    expect(() => pushFromEnv({ VAPID_PUBLIC_KEY: 'x' })).toThrow(/together/);
    // Real VAPID keys are accepted (the keys in .env were made the same way).
    const keys = generateVAPIDKeys();
    const real = pushFromEnv({
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.test',
    });
    expect(real?.publicKey).toBe(keys.publicKey);
  });
});
