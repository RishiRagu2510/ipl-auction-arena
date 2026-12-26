// The nightly job itself: schedule.ts bundles this into one file outside the project, because macOS
// does not let a background job read the Desktop (docs/adr/0074). Its settings lie beside it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const settings = join(__dirname, 'job.env');
if (existsSync(settings)) process.loadEnvFile(settings);

async function main() {
  // Loaded after the settings: BACKUP_DIR is read once.
  const [{ runNightly }, { told }] = await Promise.all([import('./nightly'), import('./backup')]);
  await runNightly().catch((e) => {
    console.error(`Stopped: ${told(e)}`);
    process.exitCode = 1;
  });
}
void main();
