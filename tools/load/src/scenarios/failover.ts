// Worker and gateway kills under load (README section 8). Two WebSocket servers and two workers;
// members bid as people do. About 18 s in, one WebSocket server is killed (SIGKILL): its members
// reconnect to the other and RESUME. 20 s later one worker is killed (SIGKILL): the other takes over
// its ledger entries. Pass: every member back, every event exactly once in order, every announced
// bid stored, and the auctions still selling after the kills.
import { makeLeagues } from '../accounts';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, report, sleep, startAuctions } from './common';

export async function failover(stack: Stack, o: { leagues: number; run: string }) {
  if (stack.ws.length < 2 || stack.workers.length < 2)
    throw new Error('failover needs 2 ws and 2 workers');
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, o.leagues);
  const runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await sleep(18_000);
  const soldBefore = runs.reduce((n, r) => n + (r.clients[0]?.sold.size ?? 0), 0);
  await (stack.ws[0] as Stack['ws'][number]).kill('SIGKILL');
  await sleep(20_000);
  await (stack.workers[0] as Stack['workers'][number]).kill('SIGKILL');
  await sleep(30_000);
  const soldAfter = runs.reduce((n, r) => n + (r.clients[0]?.sold.size ?? 0), 0);
  closeAll(runs);
  const r = report(runs);
  const onKilled = runs.flatMap((x) => x.clients).filter((c) => c.me.franchiseId % 2 === 0).length;
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs);
  const checks = {
    'members on the killed server came back': r.reconnects >= onKilled,
    'no missed events': r.eventGaps === 0,
    'no repeated events': r.eventRepeats === 0,
    'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
    'auctions kept selling': soldAfter > soldBefore,
  };
  return { scenario: 'failover', soldBefore, soldAfter, ...r, ledger, checks };
}
