// Sign-in settings from the environment (P1-03; docs/adr/0016). Values never go to logs.
import { type AuthConfig, consoleEmailSender, type EmailSender } from '@arena/identity';
import type { Dialect } from 'kysely';

type Env = Record<string, string | undefined>;

/** Builds the sign-in settings. Google is on only when both of its values are set. */
export function authConfigFromEnv(env: Env, dialect: Dialect, email?: EmailSender): AuthConfig {
  const secret = env.AUTH_SECRET ?? '';
  if (secret.length < 32)
    throw new Error('AUTH_SECRET must be at least 32 characters (openssl rand -hex 32)');
  const baseURL = env.AUTH_URL ?? '';
  if (!/^https?:\/\/[^/]+$/.test(baseURL))
    throw new Error('AUTH_URL must be an origin such as http://localhost:3000');
  if (env.NODE_ENV === 'production' && !baseURL.startsWith('https://'))
    throw new Error('AUTH_URL must use https in production');
  const id = env.GOOGLE_CLIENT_ID?.trim();
  const googleSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (Boolean(id) !== Boolean(googleSecret))
    throw new Error('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither');
  if (id && !id.endsWith('.apps.googleusercontent.com'))
    throw new Error('GOOGLE_CLIENT_ID does not look like a Google web client id');
  return {
    dialect,
    secret,
    baseURL,
    email: email ?? consoleEmailSender(env),
    ...(id && googleSecret ? { google: { clientId: id, clientSecret: googleSecret } } : {}),
    trustedOrigins: webOrigins(env),
  };
}

/**
 * Where the web app runs, if not on AUTH_URL itself (WEB_ORIGIN, a comma list). In development the
 * Vite server (http://localhost:5173) is trusted by default; production must name its origin.
 */
export function webOrigins(env: Env): string[] {
  const list = (env.WEB_ORIGIN ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'))
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  for (const o of list)
    if (!/^https?:\/\/[^/]+$/.test(o))
      throw new Error(`WEB_ORIGIN must be origins such as http://localhost:5173, got ${o}`);
  return list;
}

/** The address Google must list as an authorised redirect URI. */
export const googleRedirectUri = (baseURL: string) => `${baseURL}/api/auth/callback/google`;
