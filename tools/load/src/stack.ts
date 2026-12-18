// Starts the game server as separate processes, as in production (README "Architecture"): one
// HTTP process, N WebSocket processes and N workers on one PostgreSQL and one Valkey. The load
// runner can kill any of them (P1-15 failover).
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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
  stop(): Promise<void>;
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
}): Promise<Stack> {
  const httpPort = o.basePort;
  const env: Record<string, string> = {
    DATABASE_URL: o.databaseUrl,
    VALKEY_URL: o.valkeyUrl,
    VALKEY_PREFIX: `arena-load-${randomBytes(4).toString('hex')}`,
    // The same address the runner calls, so the server's cross-site check accepts it.
    AUTH_URL: `http://127.0.0.1:${httpPort}`,
    AUTH_SECRET: randomBytes(32).toString('hex'),
    // Sign-in codes for the throwaway accounts go to this file (development email sender).
    DEV_EMAIL_LOG: o.codes,
    LOG_LEVEL: 'warn',
    LIVE_SEAT_TTL_SECONDS: '30',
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
  return {
    env,
    http,
    ws,
    workers,
    codes: o.codes,
    async stop() {
      await Promise.all([...ws, ...workers, http].map((p) => p.kill()));
    },
  };
}
