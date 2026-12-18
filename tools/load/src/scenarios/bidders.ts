// 1,000 simultaneous bidders (owner decision: 100 leagues of 10 people, all bidding live). Pass:
// bid replies p95 < 150 ms and p99 < 300 ms, every event exactly once in order, no unexpected
// errors, and every announced bid stored (README section 8 "Auction under load"; docs/adr/0028).
import { makeLeagues } from '../accounts';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, report, sleep, startAuctions } from './common';

export async function bidders(stack: Stack, o: { leagues: number; seconds: number; run: string }) {
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, o.leagues);
  const runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await sleep(o.seconds * 1000);
  closeAll(runs);
  const r = report(runs);
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs);
  const checks = {
    'p95 < 150 ms': (r.bidReplyMs.p95 ?? Infinity) < 150,
    'p99 < 300 ms': (r.bidReplyMs.p99 ?? Infinity) < 300,
    'bids were made': r.accepted > 0,
    'no missed events': r.eventGaps === 0,
    'no repeated events': r.eventRepeats === 0,
    'no unexpected errors': Object.keys(r.errors).length === 0,
    'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
  };
  return { scenario: 'bidders', ...r, ledger, checks };
}
