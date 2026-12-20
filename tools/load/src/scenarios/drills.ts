// Failover drills (ROADMAP P7-01; owner decision 20 December 2026; docs/adr/0055). Auctions and
// matchdays run together; 40 s in, one thing fails:
// - valkey-restart: Valkey is stopped cleanly and started again 3 s later (maintenance);
// - valkey-crash: Valkey is killed (SIGKILL) and started again 3 s later, on its append-only file;
// - postgres-restart: PostgreSQL restarts (PG_RESTART_CMD);
// - matchday-failover: a WebSocket server is killed, then 20 s later a worker (two of each run).
// Pass: members come back with every room event exactly once, every announced bid is stored, the
// auctions sell again after the failure, every season finishes and is archived with all its
// matches, no server error outside the failure itself (a request in flight at that instant may
// fail and is reported), and no server process dies by itself.
import { execSync } from 'node:child_process';
import { makeLeagues } from '../accounts';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, report, sleep, startAuctions } from './common';
import { prepareMatchdays } from './matchdays';

export type Drill = 'valkey-restart' | 'valkey-crash' | 'postgres-restart' | 'matchday-failover';

export async function drill(
  stack: Stack,
  o: { kind: Drill; auctionLeagues: number; matchLeagues: number; run: string },
) {
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, o.auctionLeagues);
  const m = await prepareMatchdays(stack, o.matchLeagues, o.run);
  const runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await m.start();
  const sold = () => runs.reduce((n, r) => n + (r.clients[0]?.sold.size ?? 0), 0);
  await sleep(40_000);
  const soldBefore = sold();
  const killed: string[] = [];
  const t = Date.now();
  if (o.kind === 'valkey-restart' || o.kind === 'valkey-crash') {
    if (!stack.valkey) throw new Error('this drill needs the runner own Valkey (--valkey-bin)');
    if (o.kind === 'valkey-crash') await stack.valkey.crash();
    else await stack.valkey.shutdown();
    await sleep(3_000);
    await stack.valkey.start();
  } else if (o.kind === 'postgres-restart') {
    const cmd = process.env.PG_RESTART_CMD;
    if (!cmd)
      throw new Error('set PG_RESTART_CMD to the command that restarts the test PostgreSQL');
    execSync(cmd, { stdio: 'inherit' });
  } else {
    await (stack.ws[0] as Stack['ws'][number]).kill('SIGKILL');
    killed.push(stack.ws[0]?.name as string);
    await sleep(20_000);
    await (stack.workers[0] as Stack['workers'][number]).kill('SIGKILL');
    killed.push(stack.workers[0]?.name as string);
  }
  const outageMs = Date.now() - t;
  const outage = { from: t, to: Date.now() };
  await sleep(30_000);
  const soldAfter = sold();
  const done = await m.waitDone(20 * 60_000);
  closeAll(runs);
  const r = report(runs);
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs, 120_000);
  const md = await m.finish(outage);
  const alive = [stack.http, ...stack.ws, ...stack.workers]
    .filter((p) => !killed.includes(p.name))
    .filter((p) => p.child.exitCode !== null || p.child.signalCode !== null)
    .map((p) => p.name);
  return {
    scenario: o.kind,
    outageMs,
    auction: { ...r, soldBefore, soldAfter, ledger },
    matchdays: md,
    diedByThemselves: alive,
    checks: {
      'no missed auction events': r.eventGaps === 0,
      'no repeated auction events': r.eventRepeats === 0,
      'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
      'auctions sold again after the failure': soldAfter > soldBefore,
      'every season finished': done,
      // Correctness only here; reply times under a failure are reported, not checked.
      ...Object.fromEntries(
        Object.entries(md.checks)
          .filter(([k]) => !k.startsWith('API'))
          .map(([k, v]) => [`matchdays: ${k}`, v]),
      ),
      'no server process died by itself': alive.length === 0,
    },
  };
}
