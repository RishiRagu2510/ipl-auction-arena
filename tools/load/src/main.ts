// pnpm load <scenario> [--leagues N] [--seconds S] [--pairs P]
// Scenarios: bidders, double-bid, failover, storm, all. Needs DATABASE_URL and VALKEY_URL of a
// TEST database and Valkey (never the real one): it creates throwaway example.test accounts.
// Starts the server roles itself, prints a report and exits 1 when a check fails (P1-15).
import { mkdirSync, writeFileSync } from 'node:fs';
import { bidders } from './scenarios/bidders';
import { doubleBid } from './scenarios/double-bid';
import { failover } from './scenarios/failover';
import { storm } from './scenarios/storm';
import { prepareDatabase, startStack } from './stack';

const [scenario = 'all', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? Number(rest[i + 1]) : fallback;
};
const databaseUrl = process.env.DATABASE_URL ?? '';
const valkeyUrl = process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379';
if (!databaseUrl) throw new Error('Set DATABASE_URL to a test database (never the real one).');

const out = new URL('../../../.load/', import.meta.url);
mkdirSync(out, { recursive: true });
const plan = scenario === 'all' ? ['double-bid', 'bidders', 'storm', 'failover'] : [scenario];
await prepareDatabase(databaseUrl);
let failed = false;
for (const name of plan) {
  const run = `${name.replace(/\W/g, '')}${Date.now().toString(36)}`;
  const codes = new URL(`codes-${run}.log`, out).pathname;
  const stack = await startStack({
    databaseUrl,
    valkeyUrl,
    wsCount: 2,
    workerCount: name === 'failover' ? 2 : 1,
    basePort: 4100,
    codes,
  });
  console.log(
    `[load] ${name}: server started (${stack.ws.length} ws, ${stack.workers.length} workers)`,
  );
  try {
    const result =
      name === 'double-bid'
        ? await doubleBid(stack, {
            leagues: flag('leagues', 50),
            pairs: flag('pairs', 10_000),
            run,
          })
        : name === 'bidders'
          ? await bidders(stack, {
              leagues: flag('leagues', 100),
              seconds: flag('seconds', 120),
              run,
            })
          : name === 'storm'
            ? await storm(stack, { leagues: flag('leagues', 100), run })
            : name === 'failover'
              ? await failover(stack, { leagues: flag('leagues', 30), run })
              : null;
    if (!result) throw new Error(`unknown scenario ${name}`);
    const ok = Object.values(result.checks).every(Boolean);
    failed ||= !ok;
    writeFileSync(new URL(`report-${name}.json`, out), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    console.log(`[load] ${name}: ${ok ? 'PASS' : 'FAIL'}`);
  } finally {
    await stack.stop();
  }
}
process.exit(failed ? 1 : 0);
