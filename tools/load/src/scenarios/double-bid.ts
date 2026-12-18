// 10,000 pairs of bids up to 20 ms apart, over the network (README section 8; ROADMAP P1-07 and
// P1-15). In each league three members are live; for every price, the two who are not leading
// both bid the same amount on the same price, the second 0 to 20 ms after the first. Pass:
// exactly one of each pair is accepted, every time.
import { nextBid } from '@arena/rules';
import { makeLeagues } from '../accounts';
import type { RoomClient } from '../room-client';
import type { Stack } from '../stack';
import { verifyLedger } from '../verify';
import { closeAll, enterAll, report, sleep, startAuctions } from './common';

interface Pair {
  a: { client: RoomClient; id: string };
  b: { client: RoomClient; id: string };
}

export async function doubleBid(stack: Stack, o: { leagues: number; pairs: number; run: string }) {
  const leagues = await makeLeagues(stack.http.url, stack.codes, o.run, o.leagues);
  const runs = await enterAll(stack, leagues, 3);
  const perLeague = Math.ceil(o.pairs / o.leagues);
  const pairs: Pair[] = [];
  let stalls = 0;
  for (const r of runs) {
    const [watcher] = r.clients as [RoomClient];
    let made = 0;
    let lastPrice = -1;
    let watchdog: NodeJS.Timeout | null = null;
    const fire = () => {
      const lot = watcher.lot;
      if (!lot || made >= perLeague) return;
      if (lot.priceSeq === lastPrice) return;
      lastPrice = lot.priceSeq;
      const leader = lot.current?.franchiseId ?? 0;
      const [x, y] = r.clients.filter((c) => c.me.franchiseId !== leader) as [
        RoomClient,
        RoomClient,
      ];
      const amount = lot.current ? nextBid(lot.current.amount) : lot.base;
      const [first, second] = Math.random() < 0.5 ? [x, y] : [y, x];
      const a = { client: first, id: first.bidAt(lot.lotId, amount, lot.priceSeq) };
      setTimeout(() => {
        const b = { client: second, id: second.bidAt(lot.lotId, amount, lot.priceSeq) };
        pairs.push({ a, b });
      }, Math.random() * 20);
      made++;
      if (watchdog) clearTimeout(watchdog);
      // A pair with no winner would stop this league: notice it and carry on.
      watchdog = setTimeout(() => {
        if (made < perLeague && watcher.lot?.priceSeq === lastPrice) {
          stalls++;
          lastPrice = -1;
          fire();
        }
      }, 2000);
    };
    watcher.onChange = (_, e) => {
      if (e.type === 'lot.opened' || e.type === 'bid.placed') setTimeout(fire, 30);
    };
  }
  await startAuctions(runs);
  const until = Date.now() + 15 * 60_000;
  while (pairs.length < o.pairs && Date.now() < until) await sleep(500);
  await sleep(1500);
  closeAll(runs);
  const outcome = (s: { client: RoomClient; id: string }) =>
    s.client.outcomes.get(s.id) ?? 'NO_REPLY';
  let oneWinner = 0;
  const wrong: Record<string, number> = {};
  for (const p of pairs) {
    const k = [outcome(p.a), outcome(p.b)].sort().join('+');
    const winners = [outcome(p.a), outcome(p.b)].filter((x) => x === 'accepted').length;
    if (winners === 1) oneWinner++;
    else wrong[k] = (wrong[k] ?? 0) + 1;
  }
  const r = report(runs);
  const ledger = await verifyLedger(stack.env.DATABASE_URL as string, runs);
  const checks = {
    [`${o.pairs} pairs made`]: pairs.length >= o.pairs,
    'exactly one winner in every pair': oneWinner === pairs.length,
    'no missed events': r.eventGaps === 0,
    'no repeated events': r.eventRepeats === 0,
    'every announced bid stored': ledger.problems.length === 0 && ledger.stored === ledger.placed,
  };
  return {
    scenario: 'double-bid',
    pairs: pairs.length,
    oneWinner,
    wrong,
    stalls,
    ...r,
    ledger,
    checks,
  };
}
