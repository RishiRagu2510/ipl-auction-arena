// pnpm live:nightly on | off | status (docs/adr/0074): a macOS background job (launchd) that runs
// nightly.ts every hour. The job is one bundled file in ~/Library, with the live address beside it,
// readable by the owner only.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { address, DIR, Stop, told } from './backup';
import { lastGood, lastNight } from './nightly';

const LABEL = 'arena.nightly-backup';
const HOME = process.env.ARENA_JOB_HOME || homedir(); // tests only
const JOB_DIR = join(HOME, 'Library', 'Application Support', 'AuctionArena');
const JOB = join(JOB_DIR, 'job.cjs');
const SETTINGS = join(JOB_DIR, 'job.env');
const PLIST = join(HOME, 'Library', 'LaunchAgents', `${LABEL}.plist`);
const LOG = join(DIR, 'nightly.log');

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** What launchd is told: the job every hour, and when the owner signs in to the Mac. */
export function plist(node: string, path: string): string {
  const s = (v: string) => `<string>${xml(v)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${s(LABEL)}
  <key>ProgramArguments</key><array>${s(node)}${s(JOB)}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key>${s(path)}</dict>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key>${s('Background')}
  <key>StandardOutPath</key>${s(LOG)}
  <key>StandardErrorPath</key>${s(LOG)}
</dict>
</plist>
`;
}

/** The program and its settings, written again whenever a live command runs. */
async function writeJob() {
  const url = address('LIVE_DATABASE_URL');
  await mkdir(JOB_DIR, { recursive: true, mode: 0o700 });
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  // Loaded here, so that every other live command works before `pnpm install` has brought it.
  const { build } = await import('esbuild').catch(() => {
    throw new Stop('Run pnpm install first.');
  });
  await build({
    entryPoints: [fileURLToPath(new URL('./job.ts', import.meta.url))],
    outfile: JOB,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['pg-native', 'pg-cloudflare'],
    logLevel: 'silent',
  });
  const settings: Record<string, string> = { LIVE_DATABASE_URL: url, BACKUP_DIR: DIR };
  if (process.env.LIVE_PG) settings.LIVE_PG = process.env.LIVE_PG;
  await writeFile(
    SETTINGS,
    Object.entries(settings)
      .map(([k, v]) => `${k}='${v}'\n`)
      .join(''),
    { mode: 0o600 },
  );
  await chmod(SETTINGS, 0o600);
}

/** Keeps an installed job up to date with .env; does nothing when nightly backups are off. */
export async function refreshJob(): Promise<void> {
  if (!existsSync(PLIST) || !process.env.LIVE_DATABASE_URL) return;
  await writeJob().catch((e) => console.warn(`The nightly job was not updated: ${told(e)}`));
}

const launchctl = (...args: string[]) => spawnSync('launchctl', args, { encoding: 'utf8' });
const domain = () => `gui/${process.getuid?.() ?? 501}`;

export async function nightly(what: string | undefined): Promise<void> {
  if (process.platform !== 'darwin' && !process.env.ARENA_JOB_HOME)
    throw new Stop('Nightly backups are for a Mac. Elsewhere, run pnpm live:backup from cron.');
  if (what === 'on') {
    await writeJob();
    await mkdir(dirname(PLIST), { recursive: true });
    await writeFile(PLIST, plist(process.execPath, process.env.PATH ?? '/usr/bin:/bin'));
    launchctl('bootout', `${domain()}/${LABEL}`); // an older one, if any
    const on = launchctl('bootstrap', domain(), PLIST);
    if (on.status !== 0) {
      await rm(PLIST, { force: true });
      throw new Stop(`macOS did not accept the job: ${on.stderr?.trim() || 'no reason given'}`);
    }
    console.log(
      'Nightly backups are on. If none was taken since 3 am, the first one is running now.',
    );
    console.log('The Mac must be awake with Docker Desktop running; a missed night is caught up.');
    console.log(`Backups and nightly.log: ${DIR}. Check with: pnpm live:nightly status`);
  } else if (what === 'off') {
    launchctl('bootout', `${domain()}/${LABEL}`);
    await rm(PLIST, { force: true });
    await rm(JOB_DIR, { recursive: true, force: true }); // the address goes too
    console.log('Nightly backups are off. The backups already made are kept.');
  } else if (what === 'status') {
    const on = existsSync(PLIST) && launchctl('print', `${domain()}/${LABEL}`).status === 0;
    const last = await lastGood();
    console.log(`Nightly backups are ${on ? 'on' : 'off'}.`);
    console.log(
      last
        ? `Last good backup: ${last.toLocaleString('en-GB')}${last >= lastNight(new Date()) ? '' : ' (tonight’s is still to come)'}`
        : 'No good backup yet.',
    );
    const log = (await readFile(LOG, 'utf8').catch(() => '')).trim().split('\n').at(-1);
    if (log) console.log(`Latest line of nightly.log: ${log}`);
  } else throw new Stop('Use: pnpm live:nightly on | off | status');
}
