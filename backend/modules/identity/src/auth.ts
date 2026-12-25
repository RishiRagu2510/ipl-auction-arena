// Better Auth set-up (P1-03; docs/adr/0016): sign-in by email code and by Google, sessions, all in
// the identity schema with snake_case columns. Ids are UUIDs made by PostgreSQL.
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import type { Dialect } from 'kysely';
import type { EmailSender } from './email';
import type { SqlClient } from './sql';

export interface AuthConfig {
  /** Kysely dialect over the server's database (PGlite or PostgreSQL). */
  dialect: Dialect;
  /** AUTH_SECRET: at least 32 characters; never in git or logs. */
  secret: string;
  baseURL: string;
  email: EmailSender;
  /** Only when the owner has created a Google client (decision D5). */
  google?: { clientId: string; clientSecret: string };
  /** Other origins allowed to call sign-in, such as the web app's dev server (P1-11). */
  trustedOrigins?: string[];
  /** A banned account gets no session, so it cannot sign in (P1-14). */
  isBanned?: (userId: string) => Promise<boolean>;
}

const at = { createdAt: 'created_at', updatedAt: 'updated_at' } as const;

export function createAuth(c: AuthConfig) {
  if (c.secret.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters');
  return betterAuth({
    database: { dialect: c.dialect, type: 'postgres' },
    secret: c.secret,
    baseURL: c.baseURL,
    trustedOrigins: c.trustedOrigins ?? [],
    advanced: {
      database: { generateId: 'uuid' },
      // Always check the origin of signed-in requests (cross-site request forgery). Better Auth
      // turns this off by itself under a test runner; we keep it on so tests prove it (ADR 0024).
      disableOriginCheck: false,
      ...(c.baseURL.startsWith('https://')
        ? { useSecureCookies: true, defaultCookieAttributes: { sameSite: 'none', secure: true } }
        : {}),
    },
    user: { modelName: 'identity.users', fields: { emailVerified: 'email_verified', ...at } },
    session: {
      modelName: 'identity.sessions',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        ...at,
      },
    },
    account: {
      storeStateStrategy: 'database',
      modelName: 'identity.accounts',
      fields: {
        userId: 'user_id',
        accountId: 'account_id',
        providerId: 'provider_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        idToken: 'id_token',
        ...at,
      },
    },
    verification: {
      modelName: 'identity.verifications',
      fields: { expiresAt: 'expires_at', ...at },
    },
    databaseHooks: {
      session: {
        create: {
          // A banned account cannot sign in (README "Moderation"): refused before a session exists.
          before: async (session) => {
            if (c.isBanned && (await c.isBanned(session.userId)))
              throw new APIError('FORBIDDEN', {
                code: 'BANNED',
                message: 'This account has been banned.',
              });
            return { data: session };
          },
        },
      },
    },
    emailAndPassword: { enabled: false },
    socialProviders: c.google
      ? { google: { clientId: c.google.clientId, clientSecret: c.google.clientSecret } }
      : {},
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in') return;
          // Not awaited, as Better Auth advises, so timing does not reveal anything.
          void c.email.sendSignInCode(email, otp);
        },
      }),
    ],
  });
}
export type Auth = ReturnType<typeof createAuth>;

/**
 * Tables or columns Better Auth expects that our migrations do not have. Must be empty; a test
 * runs it, so our SQL and Better Auth cannot drift apart unnoticed. (Better Auth's own
 * getMigrations does not understand schema-qualified table names, so it cannot be used.)
 */
export async function missingSignInSchema(auth: Auth, db: SqlClient): Promise<string[]> {
  const { getSchema } = await import('better-auth/db');
  const expected = getSchema(auth.options) as Record<string, { fields: Record<string, unknown> }>;
  const missing: string[] = [];
  for (const [qualified, table] of Object.entries(expected)) {
    const [schema, name] = qualified.includes('.')
      ? (qualified.split('.') as [string, string])
      : ['public', qualified];
    const { rows } = await db.query<{ column_name: string }>(
      'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
      [schema, name],
    );
    const have = new Set(rows.map((r) => r.column_name));
    for (const column of ['id', ...Object.keys(table.fields)])
      if (!have.has(column)) missing.push(`${qualified}.${column}`);
  }
  return missing;
}
