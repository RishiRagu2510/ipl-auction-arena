// pnpm share (docs/share.md; docs/adr/0062): what runs, decided without starting anything.

type Env = Record<string, string | undefined>;

/** The settings that speed the game up for development; friends must play at the real speed. */
const DEV_ONLY = [
  'DEV_AUCTION_TIMER_MS',
  'DEV_AUCTION_GAP_MS',
  'DEV_RTM_TIMER_MS',
  'DEV_BOT_THINK_MS',
  'DEV_WORKER_TICK_MS',
  'DEV_LINEUP_MS',
  'DEV_READY_MS',
  'DEV_CALL_MS',
  'DEV_SPIKE',
] as const;

/** The quick tunnel's address in one line of cloudflared's output, if it is there. */
export function tunnelUrl(line: string): string | null {
  const m = /https:\/\/([a-z0-9]+(?:-[a-z0-9]+)+)\.trycloudflare\.com\b/.exec(line);
  return m ? `https://${m[1]}.trycloudflare.com` : null;
}

/** What must be fixed in .env before friends can play; empty when all is well. */
export function problems(env: Env): string[] {
  const out: string[] = [];
  const smtp = env.SMTP_URL?.trim();
  if (!smtp)
    out.push(
      'SMTP_URL is not set in .env: friends get their sign-in code by email (docs/share.md, step 2).',
    );
  else if (!/^smtps?:\/\//.test(smtp))
    out.push('SMTP_URL must start with smtps:// (docs/share.md, step 2).');
  if (!env.EMAIL_FROM?.trim()) out.push('EMAIL_FROM is not set in .env (docs/share.md, step 2).');
  const dev = DEV_ONLY.filter((n) => env[n] !== undefined && env[n] !== '');
  if (dev.length)
    out.push(
      `Remove ${dev.join(', ')} from .env (or your shell) first: they are for development only.`,
    );
  return out;
}

/**
 * The game server's settings for the link: production rules (real timers, email codes), the link
 * as its public address, and the client's address taken from the tunnel's X-Forwarded-For.
 */
export function serverEnv(url: string): Record<string, string> {
  return {
    NODE_ENV: 'production',
    AUTH_URL: url,
    WEB_ORIGIN: url,
    TRUST_PROXY: 'true',
    HOST: '127.0.0.1',
    PORT: '3000',
  };
}

/**
 * The address to add to the Google sign-in client's "Authorised redirect URIs" for this link, or
 * null when Google is not set up in .env. The link changes every start, so it is added each time
 * (owner decision, 20 Dec 2026).
 */
export function googleRedirect(url: string, env: Env): string | null {
  return env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
    ? `${url}/api/auth/callback/google`
    : null;
}
