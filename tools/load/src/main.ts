// pnpm load <scenario> [--leagues N] [--seconds S] [--pairs P]
// Scenarios: bidders, double-bid, failover, storm, all (P1-15); matchdays, scale, valkey-restart,
// valkey-crash, postgres-restart, matchday-failover (P7-01; docs/adr/0055). The Valkey drills start
// a Valkey of their own: --valkey-bin /path/to/valkey-server. postgres-restart runs PG_RESTART_CMD.
// restore (P7-02; docs/adr/0056): the backup and restore drill, on a PostgreSQL cluster of its own;
// needs --valkey-bin, RESTORE_PG_BIN, WALG_BIN and, when run as root, RESTORE_PG_USER. Needs DATABASE_URL and VALKEY_URL of a
// TEST database and Valkey (never the real one): it creates throwaway example.test accounts.
// Starts the server roles itself, prints a report and exits 1 when a check fails (P1-15).
import { mkdirSync, writeFileSync } from 'node:fs';
import { bidders } from './scenarios/bidders';
import { doubleBid } from './scenarios/double-bid';
import { type Drill, drill } from './scenarios/drills';
import { failover } from './scenarios/failover';
import { matchdays } from './scenarios/matchdays';
import { restoreDrill } from './scenarios/restore';
import { scale } from './scenarios/scale';
import { storm } from './scenarios/storm';
import { prepareDatabase, startStack } from './stack';

const [scenario = 'all', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? Number(rest[i + 1]) : fallback;
};
const text = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const DRILLS: Drill[] = ['valkey-restart', 'valkey-crash', 'postgres-restart', 'matchday-failover'];
/** Short matchday steps (as in the browser tests), so a whole season fits in a few minutes. */
const MATCH_ENV = { DEV_LINEUP_MS: '15000', DEV_READY_MS: '10000', DEV_CALL_MS: '1000' };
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
  if (name === 'restore') {
    const valkeyBin = text('valkey-bin');
    if (!valkeyBin) throw new Error('restore needs --valkey-bin');
    const result = await restoreDrill({
      run,
      auctionLeagues: flag('leagues', 10),
      matchLeagues: flag('match-leagues', 10),
      valkeyBin,
      codes,
      prepareDatabase,
    });
    const ok = Object.values(result.checks).every(Boolean);
    failed ||= !ok;
    writeFileSync(new URL(`report-${name}.json`, out), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    console.log(`[load] ${name}: ${ok ? 'PASS' : 'FAIL'}`);
    continue;
  }
  const isDrill = (DRILLS as string[]).includes(name);
  const valkeyBin = text('valkey-bin');
  const stack = await startStack({
    databaseUrl,
    valkeyUrl,
    wsCount: 2,
    workerCount: name === 'failover' || name === 'matchday-failover' ? 2 : 1,
    basePort: 4100,
    codes,
    ...(name === 'matchdays' || isDrill ? { extraEnv: MATCH_ENV } : {}),
    ...(name.startsWith('valkey-') && valkeyBin
      ? { ownValkey: { bin: valkeyBin, port: 56390 } }
      : {}),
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
              : name === 'matchdays'
                ? await matchdays(stack, { leagues: flag('leagues', 100), run })
                : name === 'scale'
                  ? await scale(stack, {
                      steps: (text('steps') ?? '100,200,350,500').split(',').map(Number),
                      seconds: flag('seconds', 60),
                      run,
                    })
                  : isDrill
                    ? await drill(stack, {
                        kind: name as Drill,
                        auctionLeagues: flag('leagues', 30),
                        matchLeagues: flag('match-leagues', 30),
                        run,
                      })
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
