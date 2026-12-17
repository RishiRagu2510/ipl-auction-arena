// Sign-in settings from the environment (P1-03). Stand-in values only; real keys live in .env.
import type { Dialect } from 'kysely';
import { describe, expect, it } from 'vitest';
import { authConfigFromEnv, googleRedirectUri } from '../src/config/auth';

const dialect = {} as Dialect;
const base = { AUTH_SECRET: 'a'.repeat(64), AUTH_URL: 'http://localhost:3000' };
const google = {
  GOOGLE_CLIENT_ID: 'stand-in.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'stand-in-secret',
};

describe('authConfigFromEnv', () => {
  it('turns Google on only when both values are set', () => {
    expect(authConfigFromEnv(base, dialect).google).toBeUndefined();
    expect(authConfigFromEnv({ ...base, ...google }, dialect).google).toEqual({
      clientId: google.GOOGLE_CLIENT_ID,
      clientSecret: google.GOOGLE_CLIENT_SECRET,
    });
    expect(() =>
      authConfigFromEnv({ ...base, GOOGLE_CLIENT_ID: google.GOOGLE_CLIENT_ID }, dialect),
    ).toThrow(/both/);
    expect(() => authConfigFromEnv({ ...base, GOOGLE_CLIENT_SECRET: 'x' }, dialect)).toThrow(
      /both/,
    );
  });

  it('refuses a short secret, a bad address, http in production and a non-Google client id', () => {
    expect(() => authConfigFromEnv({ ...base, AUTH_SECRET: 'short' }, dialect)).toThrow(/32/);
    expect(() =>
      authConfigFromEnv({ ...base, AUTH_URL: 'http://localhost:3000/' }, dialect),
    ).toThrow(/origin/);
    expect(() => authConfigFromEnv({ ...base, NODE_ENV: 'production' }, dialect)).toThrow(
      /https|development only/,
    );
    expect(() =>
      authConfigFromEnv({ ...base, ...google, GOOGLE_CLIENT_ID: 'abc' }, dialect),
    ).toThrow(/Google web client/);
  });

  it('never puts a secret in its error messages', () => {
    const secret = 'GOCSPX-stand-in-never-logged';
    try {
      authConfigFromEnv(
        { ...base, GOOGLE_CLIENT_ID: 'abc', GOOGLE_CLIENT_SECRET: secret },
        dialect,
      );
    } catch (e) {
      expect(String(e)).not.toContain(secret);
    }
  });

  it('gives the redirect URI Google must list', () => {
    expect(googleRedirectUri('http://localhost:3000')).toBe(
      'http://localhost:3000/api/auth/callback/google',
    );
  });
});
