// Throwaway test accounts and leagues for a load run (BUILD_PLAN rule 5: load tests use test
// accounts in a test environment, never the real one). Accounts sign in with emailed codes, read
// from the development email log; addresses use the reserved example.test domain.
import { readFileSync } from 'node:fs';

export interface Account {
  email: string;
  cookie: string;
  userId: string;
}
export interface League {
  leagueId: string;
  /** members[i] owns franchise i + 1; members[0] created the league. */
  members: Account[];
}

export function httpClient(base: string) {
  const origin = { origin: base };
  return async function call(method: string, path: string, cookie?: string, body?: unknown) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...origin,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, res };
  };
}

/**
 * The latest code for each address, read from the development email log. Only the part written
 * since the last read is parsed, so thousands of sign-ups (P7-01) stay quick.
 */
const logs = new Map<string, { offset: number; codes: Map<string, string> }>();
function readCodes(file: string) {
  let log = logs.get(file);
  if (!log) {
    log = { offset: 0, codes: new Map() };
    logs.set(file, log);
  }
  let buf: Buffer;
  try {
    buf = readFileSync(file);
  } catch {
    return log.codes;
  }
  const text = buf.subarray(log.offset).toString('utf8');
  const end = text.lastIndexOf('\n') + 1;
  for (const m of text.slice(0, end).matchAll(/sign-in code for (\S+): (\d{6})/g))
    log.codes.set(m[1] as string, m[2] as string);
  log.offset += Buffer.byteLength(text.slice(0, end));
  return log.codes;
}

async function codeFor(codes: string, email: string, before?: string): Promise<string> {
  for (let i = 0; i < 400; i++) {
    const c = readCodes(codes).get(email);
    if (c && c !== before) return c;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`no sign-in code for ${email}`);
}

export async function signUp(
  base: string,
  codes: string,
  email: string,
  name: string,
): Promise<Account> {
  const call = httpClient(base);
  const before = readCodes(codes).get(email);
  const sent = await call('POST', '/api/auth/email-otp/send-verification-otp', undefined, {
    email,
    type: 'sign-in',
  });
  if (sent.status !== 200) throw new Error(`sending a code failed for ${email}: ${sent.status}`);
  const r = await call('POST', '/api/auth/sign-in/email-otp', undefined, {
    email,
    otp: await codeFor(codes, email, before),
  });
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}: ${r.status}`);
  const cookie = (
    r.res.headers.getSetCookie().find((c) => c.includes('session_token=')) ?? ''
  ).split(';')[0] as string;
  const p = await call('PUT', '/api/me/profile', cookie, {
    displayName: name,
    ageConfirmed: true,
    termsVersion: '0.1',
  });
  if (p.status !== 204) throw new Error(`profile failed for ${email}: ${p.status}`);
  const me = await call('GET', '/api/me', cookie);
  return { email, cookie, userId: me.body.userId };
}

/** Runs `fn` over items, `width` at a time. */
export async function inBatches<T, R>(
  items: T[],
  width: number,
  fn: (x: T, i: number) => Promise<R>,
) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i] as T, i);
      }
    }),
  );
  return out;
}

/** `count` leagues, each with `size` members (franchises 1..size), all human. */
export async function makeLeagues(
  base: string,
  codes: string,
  run: string,
  count: number,
  size = 10,
): Promise<League[]> {
  const call = httpClient(base);
  const accounts = await inBatches(
    Array.from({ length: count * size }, (_, i) => i),
    25,
    (i) => signUp(base, codes, `load.${run}.${i}@example.test`, `Load ${i}`),
  );
  return inBatches(
    Array.from({ length: count }, (_, l) => l),
    10,
    async (l) => {
      const members = accounts.slice(l * size, (l + 1) * size);
      const [creator] = members as [Account];
      const made = await call('POST', '/api/leagues', creator.cookie, {
        name: `Load ${run} ${l}`,
        password: 'load test password',
        franchiseId: 1,
      });
      if (made.status !== 201 && made.status !== 200)
        throw new Error(`league failed: ${made.status} ${JSON.stringify(made.body)}`);
      const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
      for (let i = 1; i < members.length; i++) {
        const j = await call('POST', '/api/leagues/join', (members[i] as Account).cookie, {
          roomCode,
          password: 'load test password',
          franchiseId: i + 1,
        });
        if (j.status !== 200) throw new Error(`join failed: ${j.status} ${JSON.stringify(j.body)}`);
      }
      return { leagueId, members };
    },
  );
}
