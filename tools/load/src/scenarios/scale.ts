// Stage 2 step-up (ROADMAP P7-01; owner decision 20 December 2026: aim for the README's 5,000
// concurrent users in about 500 rooms, as far as the machine holds; docs/adr/0055). Leagues of 10
// live bidders are added step by step (1,000, 2,000, 3,500, 5,000 members), every auction kept
// running. Each step is measured for a minute: bid replies (targets p95 < 150 ms, p99 < 300 ms),
// the server processes' CPU, and the runner's own event-loop delay (the runner shares the
// machine, so a slow runner is reported apart from a slow server). Pass: every event exactly once,
// every announced bid stored, and the targets met at the P1-15 size (1,000); the largest step that
// meets them is reported.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { makeLeagues } from '../accounts';
import { summary } from '../measure';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, report, sleep, startAuctions } from './common';

export async function scale(stack: Stack, o: { steps: number[]; seconds: number; run: string }) {
  const most = Math.max(...o.steps);
  const t0 = Date.now();
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, most);
  const setupSeconds = Math.round((Date.now() - t0) / 1000);
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  const runs: Awaited<ReturnType<typeof enterAll>> = [];
  const steps = [];
  for (const target of o.steps) {
    const added = await enterAll(stack, leagues.slice(runs.length, target));
    bidLikePeople(added);
    await startAuctions(added);
    runs.push(...added);
    await sleep(5_000); // let the new auctions open their first lots
    const clients = runs.flatMap((r) => r.clients);
    const mark = clients.map((c) => c.ackMs.length);
    stack.cpu();
    lag.reset();
    await sleep(o.seconds * 1000);
    const ack = clients.flatMap((c, i) => c.ackMs.slice(mark[i]));
    const s = summary(ack);
    steps.push({
      members: clients.length,
      rooms: runs.length,
      bids: ack.length,
      bidReplyMs: s,
      meetsTargets: (s.p95 ?? Infinity) < 150 && (s.p99 ?? Infinity) < 300,
      serverCpuPct: stack.cpu(),
      runnerDelayMs: {
        p50: lag.percentile(50) / 1e6,
        p99: lag.percentile(99) / 1e6,
        max: lag.max / 1e6,
      },
    });
    console.log(`[load] scale: ${JSON.stringify(steps.at(-1))}`);
  }
  lag.disable();
  closeAll(runs);
  const r = report(runs);
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs, 120_000);
  const holds = steps.filter((x) => x.meetsTargets).map((x) => x.members);
  const first = steps.find((x) => x.members >= 1000);
  return {
    scenario: 'scale',
    setupSeconds,
    steps,
    holdsUpTo: holds.length ? Math.max(...holds) : 0,
    accepted: r.accepted,
    eventGaps: r.eventGaps,
    eventRepeats: r.eventRepeats,
    errors: r.errors,
    ledger,
    checks: {
      'targets met at 1,000 members': first?.meetsTargets ?? false,
      'no missed events': r.eventGaps === 0,
      'no repeated events': r.eventRepeats === 0,
      'no unexpected errors': Object.keys(r.errors).length === 0,
      'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
    },
  };
}
