// Server settings from the environment (P1-05; docs/adr/0018). The repo-root .env is read when it
// exists; real environment variables win. Nothing here is logged.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROLES = ['http', 'ws', 'worker'] as const;
export type Role = (typeof ROLES)[number];

/** Reads the repo-root .env once, without overriding variables that are already set. */
export function loadDotEnv(): void {
  const file = fileURLToPath(new URL('../../../../.env', import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
}

/** --role=http | ws | worker, a comma list, or all (the default). */
export function parseRoles(argv: string[]): Role[] {
  const arg = argv.find((a) => a.startsWith('--role='))?.slice('--role='.length) ?? 'all';
  const roles = arg === 'all' ? [...ROLES] : arg.split(',').map((r) => r.trim());
  for (const r of roles)
    if (!(ROLES as readonly string[]).includes(r))
      throw new Error(`unknown role "${r}": use http, ws, worker or all`);
  return [...new Set(roles)] as Role[];
}

/**
 * Development and browser tests only: a faster auction clock (DEV_AUCTION_TIMER_MS,
 * DEV_AUCTION_GAP_MS, DEV_RTM_TIMER_MS), shorter matchday steps (DEV_LINEUP_MS, DEV_READY_MS), quicker bots (DEV_BOT_THINK_MS) and worker loops (DEV_WORKER_TICK_MS), so a
 * whole auction can be played in minutes. The server refuses to start in production with any set.
 */
export interface DevSpeed {
  timing?: { timerMs: number; gapMs: number; rtmMs?: number };
  /** Matchday steps (P4-03, P4-05): DEV_LINEUP_MS, DEV_READY_MS and DEV_CALL_MS. */
  matches?: { lineupMs?: number; readyMs?: number; callMs?: number };
  botThinkMs?: number;
  workerTickMs?: number;
  /** The 3D feasibility test's room on /ws/spike (P6-01): DEV_SPIKE=1; DEV_SPIKE_GAP_MS for tests. */
  spike?: { gapMs?: number };
}

export function devSpeed(env: Record<string, string | undefined>): DevSpeed {
  const names = [
    'DEV_AUCTION_TIMER_MS',
    'DEV_AUCTION_GAP_MS',
    'DEV_RTM_TIMER_MS',
    'DEV_BOT_THINK_MS',
    'DEV_WORKER_TICK_MS',
    'DEV_LINEUP_MS',
    'DEV_READY_MS',
    'DEV_CALL_MS',
  ] as const;
  const set = names.filter((n) => env[n] !== undefined && env[n] !== '');
  const gap = Number(env.DEV_SPIKE_GAP_MS);
  const spike =
    env.DEV_SPIKE === '1'
      ? env.DEV_SPIKE_GAP_MS && Number.isInteger(gap) && gap >= 0 && gap <= 60_000
        ? { gapMs: gap }
        : {}
      : undefined;
  if (spike && env.NODE_ENV === 'production') throw new Error('DEV_SPIKE is for development only');
  if (set.length === 0) return spike ? { spike } : {};
  if (env.NODE_ENV === 'production') throw new Error(`${set.join(', ')} are for development only`);
  const ms = (n: (typeof names)[number]) => {
    const v = Number(env[n]);
    if (!Number.isInteger(v) || v < 0 || v > 600_000)
      throw new Error(`${n} must be whole milliseconds`);
    return v;
  };
  return {
    ...(env.DEV_AUCTION_TIMER_MS
      ? {
          timing: {
            timerMs: ms('DEV_AUCTION_TIMER_MS'),
            gapMs: env.DEV_AUCTION_GAP_MS ? ms('DEV_AUCTION_GAP_MS') : 0,
            // Each right-to-match step (P2-04); the bid timer if unset.
            ...(env.DEV_RTM_TIMER_MS ? { rtmMs: ms('DEV_RTM_TIMER_MS') } : {}),
          },
        }
      : {}),
    ...(env.DEV_LINEUP_MS || env.DEV_READY_MS || env.DEV_CALL_MS
      ? {
          matches: {
            ...(env.DEV_LINEUP_MS ? { lineupMs: ms('DEV_LINEUP_MS') } : {}),
            ...(env.DEV_READY_MS ? { readyMs: ms('DEV_READY_MS') } : {}),
            ...(env.DEV_CALL_MS ? { callMs: ms('DEV_CALL_MS') } : {}),
          },
        }
      : {}),
    ...(env.DEV_BOT_THINK_MS ? { botThinkMs: ms('DEV_BOT_THINK_MS') } : {}),
    ...(env.DEV_WORKER_TICK_MS ? { workerTickMs: ms('DEV_WORKER_TICK_MS') } : {}),
    ...(spike ? { spike } : {}),
  };
}

export interface ServerSettings {
  roles: Role[];
  databaseUrl: string;
  valkeyUrl: string;
  /** Prefix for every Valkey key, so several apps or test runs can share one Valkey. */
  valkeyPrefix: string;
  host: string;
  /** The one port this process listens on: http's, else ws's, else the worker's health port. */
  port: number;
  /** Behind Caddy in production: take the client address from X-Forwarded-For. */
  trustProxy: boolean;
  /** How long a live seat outlives a crashed ws process (docs/adr/0019). */
  liveSeatTtlMs: number;
  /** A ledger entry a worker took but never finished is taken over after this long. */
  ledgerClaimIdleMs: number;
}

const port = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v === '' ? fallback : Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`not a port: ${v}`);
  return n;
};

const seconds = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v === '' ? fallback : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 3600) throw new Error(`not a number of seconds: ${v}`);
  return n;
};

export function serverSettings(
  env: Record<string, string | undefined>,
  roles: Role[],
): ServerSettings {
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl.startsWith('postgres://') && !databaseUrl.startsWith('postgresql://')) {
    // PGlite serves one process only; the roles share a real PostgreSQL (owner decision, ADR 0018).
    throw new Error(
      'The server needs PostgreSQL: set DATABASE_URL=postgres://... (docker compose -f infra/compose/dev.yml up -d)',
    );
  }
  return {
    roles,
    databaseUrl,
    valkeyUrl: env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    valkeyPrefix: env.VALKEY_PREFIX ?? 'arena',
    host: env.HOST ?? '127.0.0.1',
    port: roles.includes('http')
      ? port(env.PORT, 3000)
      : roles.includes('ws')
        ? port(env.WS_PORT, 3001)
        : port(env.WORKER_PORT, 3002),
    trustProxy: env.TRUST_PROXY === 'true',
    liveSeatTtlMs: seconds(env.LIVE_SEAT_TTL_SECONDS, 30) * 1000,
    ledgerClaimIdleMs: seconds(env.LEDGER_CLAIM_IDLE_SECONDS, 5) * 1000,
  };
}
