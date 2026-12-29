// The AI squad coach (docs/adr/0078): one question a lot for everyone, nobody's name in it, each owner
// told only about his own team, and the answer held to the auction's rules. Gemini is stood in for here.
import { randomBytes } from 'node:crypto';
import type { AuctionAdvice } from '@arena/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { readAdvice } from '../src/services/advice';
import { startAuction } from '../src/services/auction';
import { resetGemini } from '../src/services/gemini';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

describe('reading the answer', () => {
  const teams = [
    { franchiseId: 1, most: 900 },
    { franchiseId: 6, most: 150 },
  ];
  const read = (advice: unknown[], base = 200) =>
    readAdvice(JSON.stringify({ advice }), teams, base);
  it('never tells an owner to pay more than he may bid, or less than the base price', () => {
    const r = read([
      { team: 1, call: 'BUY', stopLakh: 5003, reason: 'You need a keeper.' },
      { team: 6, call: 'MAYBE', stopLakh: 400, reason: 'Useful depth.' },
    ]);
    expect(r.get(1)).toEqual({ call: 'BUY', stopAt: 900, reason: 'You need a keeper.' });
    expect(r.get(6)).toEqual({ call: 'SKIP', stopAt: null, reason: null });
  });
  it('leaves out a reason with figures in it, a team it was not asked about, and nonsense', () => {
    const r = read([
      { team: 1, call: 'BUY', stopLakh: 452.7, reason: 'He made 700 runs last year.' },
      { team: 9, call: 'BUY', stopLakh: 300, reason: 'Good.' },
      { team: 6, call: 'BUY', reason: 'No price given.' },
    ]);
    expect([...r]).toEqual([[1, { call: 'BUY', stopAt: 450, reason: null }]]);
    expect(readAdvice('Sorry, I cannot help.', teams, 200).size).toBe(0);
    expect(read([{ team: 1, call: 'PERHAPS', stopLakh: 300 }]).size).toBe(0);
  });
});

let tdb: TestDatabase;
let app: Running;
let env: Record<string, string>;
const inbox = new Map<string, string>();
const realFetch = globalThis.fetch;

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws', 'worker']), port: 0 },
    { env, email, logger: false, auctionWorker: { botPollMs: 3_600_000 } },
  );
}, 60_000);
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.GEMINI_API_KEY;
  resetGemini();
});
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

/** Gemini's place taken: what it is asked, and its answer. */
function gemini(answer: () => Response) {
  const asked: { url: string; key: string | null; body: string }[] = [];
  process.env.GEMINI_API_KEY = 'test-only';
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('generativelanguage')) return realFetch(url, init);
    asked.push({
      url: String(url),
      key: new Headers(init?.headers).get('x-goog-api-key'),
      body: String(init?.body),
    });
    return answer();
  };
  return asked;
}
const says = (advice: unknown[]) =>
  Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ advice }) }] } }],
  });

/** A running auction with two owners (teams 6 and 1), the first player on the block. */
async function room(name: string) {
  const api = httpClient(app.url, inbox);
  const mail = (who: string) =>
    `${who.toLowerCase()}.${randomBytes(3).toString('hex')}@example.test`;
  const asha = await api.player(mail('Asha'), 'Asha');
  const bala = await api.player(mail('Bala'), 'Bala');
  const stranger = await api.player(mail('Chitra'), 'Chitra');
  const made = (
    await api.call('POST', '/api/leagues', asha, {
      name,
      password: 'room password',
      franchiseId: 6,
    })
  ).body as { leagueId: string; roomCode: string };
  const joined = await api.call('POST', '/api/leagues/join', bala, {
    roomCode: made.roomCode,
    password: 'room password',
    franchiseId: 1,
  });
  expect(joined.status).toBeLessThan(300);
  const { userId } = (await api.call('GET', '/api/me', asha)).body as { userId: string };
  await startAuction(
    { db: app.db, engine: app.engine, timing: { timerMs: 60_000, gapMs: 0 } },
    made.leagueId,
    userId,
  );
  await app.engine.tick(made.leagueId);
  const advice = async (cookie: string) =>
    (await api.call('GET', `/api/leagues/${made.leagueId}/auction/advice`, cookie))
      .body as AuctionAdvice;
  return { asha, bala, stranger, advice, leagueId: made.leagueId };
}

describe('GET /api/leagues/:id/auction/advice', () => {
  it('asks once for both owners, sends no names, and tells each only his own', async () => {
    const r = await room('Coach league');
    const asked = gemini(() =>
      says([
        { team: 1, call: 'SKIP', stopLakh: 0, reason: 'You can wait for a better one.' },
        { team: 6, call: 'BUY', stopLakh: 800, reason: 'You have nobody in this role yet.' },
      ]),
    );
    const [a, b] = await Promise.all([r.advice(r.asha), r.advice(r.bala)]);
    const live = await app.engine.snapshot(r.leagueId);
    expect(a).toEqual({
      lotId: live?.lot?.lotId,
      advice: { call: 'BUY', stopAt: 800, reason: 'You have nobody in this role yet.' },
      why: null,
    });
    expect(b.advice).toEqual({
      call: 'SKIP',
      stopAt: null,
      reason: 'You can wait for a better one.',
    });
    await r.advice(r.asha);
    expect(asked).toHaveLength(1);
    const { url, key, body } = asked[0] as (typeof asked)[number];
    expect([url.includes('test-only'), key]).toEqual([false, 'test-only']);
    for (const name of ['Asha', 'Bala', 'example.test', live?.lot?.player.name as string])
      expect(body).not.toContain(name);
    expect(body).toContain('purseLakh');
    expect(await r.advice(r.stranger)).toMatchObject({ error: { code: 'NOT_A_MEMBER' } });
  });

  it('says why there is none, and stops asking at the limit', async () => {
    const off = await room('No key');
    expect(await off.advice(off.asha)).toMatchObject({ advice: null, why: 'OFF' });

    const limited = await room('Limit');
    const asked = gemini(() => new Response('GenerateRequestsPerDayPerProject', { status: 429 }));
    expect(await limited.advice(limited.asha)).toMatchObject({ advice: null, why: 'LIMIT' });
    const next = await room('Limit too');
    expect(await next.advice(next.asha)).toMatchObject({ advice: null, why: 'LIMIT' });
    expect(asked).toHaveLength(1);

    resetGemini();
    const broken = await room('Broken');
    gemini(() => new Response('no', { status: 500 }));
    expect(await broken.advice(broken.asha)).toMatchObject({ advice: null, why: 'FAILED' });
  });
});
