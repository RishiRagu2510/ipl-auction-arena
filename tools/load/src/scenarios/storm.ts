// Reconnect storm: 1,000 members in 100 live auctions all lose their connection at the same
// moment and come straight back (README section 8). Pass: everyone back, with every event
// exactly once in order (RESUME), and bidding carries on; the time to get back is reported.
import { makeLeagues } from '../accounts';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, report, sleep, startAuctions } from './common';

export async function storm(stack: Stack, o: { leagues: number; run: string }) {
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, o.leagues);
  const runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await sleep(30_000);
  const clients = runs.flatMap((r) => r.clients);
  for (const c of clients) c.drop();
  const until = Date.now() + 60_000;
  while (clients.some((c) => c.backMs.length === 0) && Date.now() < until) await sleep(200);
  const acceptedAtStorm = clients.reduce((n, c) => n + c.accepted, 0);
  await sleep(20_000);
  closeAll(runs);
  const r = report(runs);
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs);
  const checks = {
    'everyone came back': clients.every((c) => c.backMs.length === 1),
    'no missed events': r.eventGaps === 0,
    'no repeated events': r.eventRepeats === 0,
    'bidding carried on': r.accepted > acceptedAtStorm,
    'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
  };
  return { scenario: 'storm', ...r, ledger, checks };
}
