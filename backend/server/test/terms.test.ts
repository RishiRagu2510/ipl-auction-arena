// Accepting the terms and privacy policy again after a change (ROADMAP P3-05; docs/adr/0040).
// The texts stay the lawyer's drafts for now (owner decision, 19 Dec 2026); a new version is put in
// by replacing the file and changing its number in @arena/identity. Here a person's accepted
// versions are moved back to stand for a change. Throwaway example.test accounts.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PRIVACY_VERSION, TERMS_VERSION } from '@arena/identity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { legalDoc } from '../src/http/routes';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;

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
const userOf = async (cookie: string) => (await call('GET', '/api/me', cookie)).body;
const setAccepted = (userId: string, terms: string, privacy: string) =>
  app.db.query(
    'UPDATE identity.user_profiles SET terms_version = $2, privacy_version = $3 WHERE user_id = $1',
    [userId, terms, privacy],
  );

describe('the versions people accept', () => {
  it('are the documents\' own; a "What changed" section is read', () => {
    const file = (name: string) =>
      readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
    expect(legalDoc(file('TERMS_OF_USE_DRAFT.md')).version).toBe(TERMS_VERSION);
    expect(legalDoc(file('PRIVACY_POLICY_DRAFT.md')).version).toBe(PRIVACY_VERSION);
    const next = legalDoc(
      '# Terms of Use\n\nVersion: 0.2.\n\n## What changed in 0.2\n\nSection 4 now covers chat.\nNothing else.\n\n## 1. Who we are\n\nText.',
    );
    expect(next).toMatchObject({
      version: '0.2',
      draft: false,
      changes: 'Section 4 now covers chat.\nNothing else.',
    });
  });
});

describe('a change', () => {
  it('sign-up records both versions; after a change nothing works until they accept again', async () => {
    const cookie = await client().player(
      `terms.${randomBytes(3).toString('hex')}@example.test`,
      'Tara',
    );
    const me = await userOf(cookie);
    expect(me).toMatchObject({
      state: 'READY',
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
    });
    const stored = (
      await app.db.query<{ terms_version: string; privacy_version: string }>(
        'SELECT terms_version, privacy_version FROM identity.user_profiles WHERE user_id = $1',
        [me.userId],
      )
    ).rows[0];
    expect(stored).toEqual({ terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION });

    for (const [terms, privacy] of [
      ['0.0', PRIVACY_VERSION], // the terms changed
      [TERMS_VERSION, '0.0'], // the privacy policy changed
    ] as const) {
      await setAccepted(me.userId, terms, privacy);
      expect((await userOf(cookie)).state).toBe('NEEDS_TERMS');
      const blocked = await call('POST', '/api/leagues', cookie, {
        name: 'Blocked',
        password: 'room password',
        franchiseId: 1,
      });
      expect([blocked.status, blocked.body.error.code]).toEqual([403, 'TERMS_NOT_ACCEPTED']);
      // An older text than the current one is refused; the current one lets them back in.
      const old = await call('PUT', '/api/me/terms', cookie, {
        termsVersion: '0.0',
        privacyVersion: '0.0',
      });
      expect(old.body.error.code).toBe('TERMS_NOT_ACCEPTED');
      expect(
        (
          await call('PUT', '/api/me/terms', cookie, {
            termsVersion: TERMS_VERSION,
            privacyVersion: PRIVACY_VERSION,
          })
        ).status,
      ).toBe(204);
      expect((await userOf(cookie)).state).toBe('READY');
    }
    expect(
      (
        await call('PUT', '/api/me/terms', undefined, {
          termsVersion: TERMS_VERSION,
          privacyVersion: PRIVACY_VERSION,
        })
      ).status,
    ).toBe(401);
  });
});
