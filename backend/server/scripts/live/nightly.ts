// What the nightly job does each hour (docs/adr/0074): nothing, unless no good backup has been taken
// since 3 in the morning. So a Mac that was asleep or off at night, or without Docker, catches up
// at the next hour it can.
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { backup, backups, DIR, DOCKER_OFF, Stop } from './backup';

const HOUR = 3;
const DAY = 24 * 3_600_000;

/** The latest 3 in the morning, on this computer's clock. */
export function lastNight(now: Date): Date {
  const d = new Date(now);
  d.setHours(HOUR, 0, 0, 0);
  if (d > now) d.setDate(d.getDate() - 1);
  return d;
}

/** When the newest good backup was taken. */
export async function lastGood(): Promise<Date | null> {
  const good = (await backups()).filter((b) => b.facts && b.facts.proved !== false).at(-1);
  return good?.facts ? new Date(good.facts.takenAt) : null;
}

/** A message on the Mac, at most once a day, when there has been no good backup for 2 days. */
async function warn(now: Date, last: Date | null) {
  if (process.platform !== 'darwin' || !last || now.getTime() - last.getTime() < 2 * DAY) return;
  const mark = join(DIR, '.warned');
  const before = Number(await readFile(mark, 'utf8').catch(() => '0'));
  if (now.getTime() - before < DAY) return;
  await writeFile(mark, String(now.getTime()));
  const text = 'No backup of the live game for 2 days. Open Docker Desktop and leave it running.';
  spawnSync('osascript', ['-e', `display notification "${text}" with title "Auction Arena"`]);
}

/** Backs up if it is due. True when it did. */
export async function runNightly(now = new Date()): Promise<boolean> {
  const last = await lastGood();
  if (last && last >= lastNight(now)) return false;
  console.log(`${now.toLocaleString('en-GB')}: nightly backup`);
  try {
    // First of all: without Docker the live database need not be woken.
    if (process.env.LIVE_PG !== 'local' && spawnSync('docker', ['info']).status !== 0)
      throw new Stop(`${DOCKER_OFF} (The next try is in an hour.)`);
    await backup();
    return true;
  } catch (e) {
    await warn(now, last);
    throw e;
  }
}
