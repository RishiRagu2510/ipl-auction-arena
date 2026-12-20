// Starts the game server as separate processes, as in production (README "Architecture"): one
// HTTP process, N WebSocket processes and N workers on one PostgreSQL and one Valkey. The load
// runner can kill any of them (P1-15 failover).
import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TSX = import.meta.resolve('tsx');
const MAIN = fileURLToPath(new URL('../../../backend/server/src/main.ts', import.meta.url));
const CLI = fileURLToPath(new URL('../../../backend/server/src/db/cli.ts', import.meta.url));

export interface Proc {
  name: string;
  child: ChildProcess;
  url: string;
  kill(signal?: NodeJS.Signals): Promise<void>;
}

export interface Stack {
  env: Record<string, string>;
  http: Proc;
  ws: Proc[];
  workers: Proc[];
  codes: string;
  /** The runner's own Valkey (P7-01 drills), when it started one. */
  valkey?: OwnValkey;
  /** CPU use of each server process since the last call, in % of one core (Linux only). */
  cpu(): Record<string, number>;
  stop(): Promise<void>;
}

/**
 * A Valkey the runner owns, persisted as in production (infra/compose: append-only file, fsync
 * every second), so it can be stopped cleanly or crashed and started again on the same data.
 */
export class OwnValkey {
  private child: ChildProcess | null = null;
  readonly dir = mkdtempSync(join(tmpdir(), 'arena-load-valkey-'));
  constructor(
    readonly bin: string,
    readonly port: number,
  ) {}
  get url() {
    return `redis://127.0.0.1:${this.port}`;
  }
  async start() {
    const c = spawn(
      this.bin,
      [
        '--port',
        String(this.port),
        '--dir',
        this.dir,
        '--appendonly',
        'yes',
        '--appendfsync',
        'everysec',
        '--save',
        '',
      ],
      { stdio: 'ignore' },
    );
    this.child = c;
    for (let i = 0; i < 100; i++) {
      try {
        execSync(`${this.bin.replace(/valkey-server$/, 'valkey-cli')} -p ${this.port} ping`, {
          stdio: 'pipe',
        });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    throw new Error('valkey did not start');
  }
  /** A clean stop: the append-only file is flushed first. */
  async shutdown() {
    const c = this.child;
    if (!c) return;
    const gone = new Promise((r) => c.once('exit', r));
    try {
      execSync(`${this.bin.replace(/valkey-server$/, 'valkey-cli')} -p ${this.port} shutdown`, {
        stdio: 'pipe',
      });
    } catch {}
    await gone;
    this.child = null;
  }
  /** Synchronous kill, for the runner's own exit. */
  killNow() {
    this.child?.kill('SIGKILL');
  }
  /** A crash: SIGKILL, so up to the last second of writes may be lost. */
  async crash() {
    const c = this.child;
    if (!c) return;
    const gone = new Promise((r) => c.once('exit', r));
    c.kill('SIGKILL');
    await gone;
    this.child = null;
  }
}

/** Process CPU from /proc (Linux), in clock ticks. */
function cpuTicks(pid: number | undefined): number | null {
  if (!pid) return null;
  try {
    const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
    return Number(f[11]) + Number(f[12]);
  } catch {
    return null;
  }
}

function run(name: string, args: string[], env: Record<string, string>): Promise<Proc> {
  const child = spawn(process.execPath, ['--import', TSX, MAIN, ...args], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const keep = (d: Buffer) => {
    out = (out + d).slice(-20_000);
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  const exited = new Promise<void>((r) => child.on('exit', () => r()));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      const m = out.match(/listening on (http:\/\/\S+)/);
      if (m) {
        clearInterval(t);
        resolve({
          name,
          child,
          url: m[1] as string,
          kill: async (signal = 'SIGTERM') => {
            if (child.exitCode === null && child.signalCode === null) child.kill(signal);
            await exited;
          },
        });
      } else if (child.exitCode !== null) {
        clearInterval(t);
        reject(new Error(`${name} exited:\n${out}`));
      }
    }, 50);
  });
}

/** Migrates and seeds the database (both are safe to repeat). */
export async function prepareDatabase(databaseUrl: string): Promise<void> {
  for (const step of ['migrate', 'seed'])
    await new Promise<void>((resolve, reject) => {
      const c = spawn(process.execPath, ['--import', TSX, CLI, step], {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: 'inherit',
      });
      c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`db ${step} failed`))));
    });
}

export async function startStack(o: {
  databaseUrl: string;
  valkeyUrl: string;
  wsCount: number;
  workerCount: number;
  basePort: number;
  codes: string;
  /** Extra server settings (P7-01: short matchday steps). */
  extraEnv?: Record<string, string>;
  /** Start and use a Valkey of the runner's own (path to valkey-server, port). */
  ownValkey?: { bin: string; port: number };
}): Promise<Stack> {
  let valkey: OwnValkey | undefined;
  if (o.ownValkey) {
    valkey = new OwnValkey(o.ownValkey.bin, o.ownValkey.port);
    await valkey.start();
  }
  const httpPort = o.basePort;
  const env: Record<string, string> = {
    DATABASE_URL: o.databaseUrl,
    VALKEY_URL: valkey?.url ?? o.valkeyUrl,
    VALKEY_PREFIX: `arena-load-${randomBytes(4).toString('hex')}`,
    // The same address the runner calls, so the server's cross-site check accepts it.
    AUTH_URL: `http://127.0.0.1:${httpPort}`,
    AUTH_SECRET: randomBytes(32).toString('hex'),
    // Sign-in codes for the throwaway accounts go to this file (development email sender).
    DEV_EMAIL_LOG: o.codes,
    LOG_LEVEL: 'warn',
    LIVE_SEAT_TTL_SECONDS: '30',
    // Finished seasons' archive files (P4-06) go to a throwaway folder.
    ARCHIVE_DIR: mkdtempSync(join(tmpdir(), 'arena-load-archive-')),
    ...o.extraEnv,
  };
  const http = await run('http', ['--role=http'], { ...env, PORT: String(httpPort) });
  const ws: Proc[] = [];
  for (let i = 0; i < o.wsCount; i++)
    ws.push(await run(`ws${i + 1}`, ['--role=ws'], { ...env, WS_PORT: String(httpPort + 1 + i) }));
  const workers: Proc[] = [];
  for (let i = 0; i < o.workerCount; i++)
    workers.push(
      await run(`worker${i + 1}`, ['--role=worker'], {
        ...env,
        WORKER_PORT: String(httpPort + 50 + i),
      }),
    );
  // If the runner itself dies, its server processes and Valkey go with it (no orphans holding ports).
  process.once('exit', () => {
    for (const p of [http, ...ws, ...workers]) p.child.kill('SIGKILL');
    valkey?.killNow();
  });
  const hz = 100; // Linux clock ticks per second
  const last = new Map<string, { ticks: number; at: number }>();
  return {
    env,
    http,
    ws,
    workers,
    codes: o.codes,
    ...(valkey ? { valkey } : {}),
    cpu() {
      const out: Record<string, number> = {};
      for (const p of [http, ...ws, ...workers]) {
        const t = cpuTicks(p.child.pid);
        if (t === null) continue;
        const now = Date.now();
        const was = last.get(p.name);
        if (was) out[p.name] = Math.round((100 * (t - was.ticks)) / hz / ((now - was.at) / 1000));
        last.set(p.name, { ticks: t, at: now });
      }
      return out;
    },
    async stop() {
      await Promise.all([...ws, ...workers, http].map((p) => p.kill()));
      await valkey?.shutdown();
    },
  };
}
