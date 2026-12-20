// pnpm share (docs/share.md; docs/adr/0062): plays the game with friends through a free, temporary
// Cloudflare link to this computer. Starts PostgreSQL and Valkey, builds the web app, opens the link,
// runs the server (production rules) and the web app behind it, prints the link, and stops it all
// on Ctrl-C. Logs go to .share/ (git-ignored); settings and secrets are never printed.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { googleRedirect, problems, serverEnv, tunnelUrl } from './plan';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const logs = `${root}.share`;
const children: { name: string; proc: ChildProcess }[] = [];
let stopping = false;

const say = (text: string) => console.log(`share: ${text}`);

function fail(text: string): never {
  console.error(`\nshare: ${text}\n`);
  stop(1);
}

function stop(code: number): never {
  stopping = true;
  for (const { proc } of children.reverse())
    if (proc.pid && proc.exitCode === null)
      try {
        process.kill(-proc.pid, 'SIGTERM'); // the whole group: pnpm and what it started
      } catch {}
  process.exit(code);
}

/** Runs a step to the end, showing its output; stops everything if it fails. */
function step(what: string, cmd: string, args: string[]): void {
  say(what);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) fail(`${what} failed (see above).`);
}

/** Starts a long-running part; its output goes to .share/<name>.log. */
function start(name: string, cmd: string, args: string[], env: Record<string, string> = {}) {
  const log = createWriteStream(`${logs}/${name}.log`);
  const proc = spawn(cmd, args, {
    cwd: root,
    env: { ...process.env, ...env },
    detached: true, // its own process group, so Ctrl-C here can stop all of it
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.pipe(log);
  proc.stderr?.pipe(log);
  proc.on('exit', (code) => {
    if (!stopping) fail(`${name} stopped unexpectedly (exit ${code}); see .share/${name}.log`);
  });
  children.push({ name, proc });
  return proc;
}

const listening = (host: string, port: number) =>
  new Promise<boolean>((done) => {
    const s = createConnection({ host, port });
    s.once('connect', () => {
      s.destroy();
      done(true);
    });
    s.once('error', () => done(false));
  });

/** In use on IPv4 or IPv6: on a Mac, Vite's dev server listens on ::1 (localhost) only. */
const portBusy = async (port: number) =>
  (await listening('127.0.0.1', port)) || (await listening('::1', port));

async function until(what: string, check: () => Promise<boolean>, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check().catch(() => false))) {
    if (Date.now() > end) fail(`${what} did not start in time; see the logs in .share/`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Whether the address answers within `ms`, without stopping anything if it does not. */
async function reaches(address: string, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (
      await fetch(address, { signal: AbortSignal.timeout(5_000) }).then(
        (r) => r.ok,
        () => false,
      )
    )
      return true;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  return false;
}

async function main(): Promise<void> {
  process.on('SIGINT', () => {
    console.log('\nshare: stopping. The link no longer works.');
    stop(0);
  });
  process.on('SIGTERM', () => stop(0));
  process.on('SIGHUP', () => stop(0)); // the Terminal window was closed

  if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
  const wrong = problems(process.env);
  if (wrong.length) fail(`fix these first:\n  - ${wrong.join('\n  - ')}`);
  if (spawnSync('cloudflared', ['--version'], { stdio: 'ignore' }).status !== 0)
    fail('cloudflared is not installed. Run: brew install cloudflared (docs/share.md, step 1).');
  for (const port of [3000, 5173])
    if (await portBusy(port))
      fail(`port ${port} is in use. Stop "pnpm dev" (or whatever uses it), then try again.`);
  mkdirSync(logs, { recursive: true });

  step('starting PostgreSQL and Valkey', 'docker', [
    'compose',
    '-f',
    'infra/compose/dev.yml',
    '--env-file',
    '.env',
    'up',
    '-d',
    '--wait',
  ]);
  step('updating the database', 'pnpm', ['-s', 'db:migrate']);
  step('building the web app', 'pnpm', ['-s', '--filter', '@arena/web', 'build']);

  say('opening the Cloudflare link');
  const tunnel = start('tunnel', 'cloudflared', [
    'tunnel',
    '--no-autoupdate',
    '--url',
    'http://127.0.0.1:5173',
  ]);
  const url = await new Promise<string>((done) => {
    const timer = setTimeout(() => fail('Cloudflare gave no link within 60 seconds.'), 60_000);
    let buffer = '';
    tunnel.stderr?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      for (const line of buffer.split('\n')) {
        const found = tunnelUrl(line);
        if (found) {
          clearTimeout(timer);
          done(found);
          return;
        }
      }
      buffer = buffer.slice(buffer.lastIndexOf('\n') + 1);
    });
  });

  say('starting the game server');
  start('server', 'pnpm', ['-s', 'server', '--role=all'], serverEnv(url));
  await until(
    'the game server',
    async () => (await fetch('http://127.0.0.1:3000/readyz')).ok,
    120_000,
  );

  say('starting the web app');
  start(
    'web',
    'pnpm',
    [
      '-s',
      '--filter',
      '@arena/web',
      'exec',
      'vite',
      'preview',
      '--host',
      '127.0.0.1', // IPv4, as the tunnel and the check use (a Mac's localhost is IPv6)
      '--port',
      '5173',
      '--strictPort',
    ],
    { ARENA_SHARE_HOST: new URL(url).host },
  );
  await until('the web app', async () => (await fetch('http://127.0.0.1:5173/')).ok, 60_000);
  // Through Cloudflare too. A new link's name takes a few seconds to exist; asking too early can
  // leave "not found" in the Mac's DNS cache, and some networks (offices) block trycloudflare.com.
  // So wait first, and if this computer still cannot open it, show the link anyway: friends on
  // other networks usually can.
  await new Promise((r) => setTimeout(r, 8_000));
  const reachable = await reaches(`${url}/api/config`, 30_000);

  // macOS: keep the computer awake while the link is open.
  if (process.platform === 'darwin')
    children.push({
      name: 'caffeinate',
      proc: spawn('caffeinate', ['-dimsu', '-w', String(process.pid)], { stdio: 'ignore' }),
    });

  const line = '─'.repeat(url.length + 4);
  console.log(`\n  ┌${line}┐\n  │  ${url}  │\n  └${line}┘\n`);
  if (!reachable)
    say(
      'this Mac cannot open the link yet (its DNS cache, or a network that blocks trycloudflare.com). Try it on your phone with Wi-Fi off; friends on other networks can usually open it.',
    );
  const google = googleRedirect(url, process.env);
  if (google) {
    say(
      'for Google sign-in, add this address in Google Cloud Console first (docs/share.md, step 4):',
    );
    console.log(`\n      ${google}\n`);
    say(
      'APIs & Services > Credentials > your web client > Authorised redirect URIs > Add URI > Save. Google can take a few minutes to accept it; email codes work meanwhile.',
    );
  }
  say('send this link to your friends. They sign in with Google or with a code sent by email.');
  say('keep this window open and your Mac on. Press Ctrl-C to stop; the link then stops working.');
  say('a new link is made every time you run pnpm share.');
}

void main();
