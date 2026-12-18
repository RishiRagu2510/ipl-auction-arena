// Shared pieces of the load scenarios (P1-15; docs/adr/0028).

import type { League } from '../accounts';
import { decideBid } from '../bidder';
import { summary } from '../measure';
import { RoomClient } from '../room-client';
import type { Stack } from '../stack';
import type { LeagueRun } from '../verify';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Connects the first `active` members of each league (all by default). */
export async function enterAll(stack: Stack, leagues: League[], active = 10): Promise<LeagueRun[]> {
  const runs: LeagueRun[] = leagues.map((l) => ({
    leagueId: l.leagueId,
    clients: l.members.slice(0, active).map(
      (m, i) =>
        new RoomClient({
          httpUrl: stack.http.url,
          wsUrls: stack.ws.map((w) => w.url),
          leagueId: l.leagueId,
          cookie: m.cookie,
          franchiseId: i + 1,
        }),
    ),
  }));
  const all = runs.flatMap((r) => r.clients);
  for (let i = 0; i < all.length; i += 50)
    await Promise.all(all.slice(i, i + 50).map((c) => c.connect()));
  return runs;
}

/** The creator (franchise 1) of each league starts its auction. */
export async function startAuctions(runs: LeagueRun[]) {
  for (const r of runs) r.clients[0]?.send('auction.start', {});
  await sleep(2000);
}

/**
 * Human-like bidding: on each new lot a member joins in with some chance and a private limit of
 * one to four times the base price; on each price change it bids after 100 ms to 1.5 s if the
 * rules allow (so ten people often bid at once, as in a real room).
 */
export function bidLikePeople(runs: LeagueRun[]) {
  for (const r of runs)
    for (const c of r.clients) {
      let limit = 0;
      let timer: NodeJS.Timeout | null = null;
      c.onChange = (me, e) => {
        if (e.type === 'lot.opened')
          limit = me.lot && Math.random() < 0.6 ? Math.round(me.lot.base * rand(1, 4)) : 0;
        if (e.type !== 'lot.opened' && e.type !== 'bid.placed' && e.type !== 'room.state') return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(
          () => {
            timer = null;
            if (!me.lot) return;
            const amount = decideBid(me.lot, me.me, limit);
            if (amount !== null) me.bid(amount);
          },
          rand(100, 1500),
        );
      };
    }
}

export function report(runs: LeagueRun[]) {
  const clients = runs.flatMap((r) => r.clients);
  const ack = clients.flatMap((c) => c.ackMs);
  const back = clients.flatMap((c) => c.backMs);
  const rejected: Record<string, number> = {};
  for (const c of clients) for (const [k, v] of c.rejected) rejected[k] = (rejected[k] ?? 0) + v;
  const order = clients.map((c) => c.tracker.report());
  const errors: Record<string, number> = {};
  for (const c of clients) for (const e of c.unexpectedErrors) errors[e] = (errors[e] ?? 0) + 1;
  return {
    clients: clients.length,
    bidReplyMs: summary(ack),
    accepted: clients.reduce((n, c) => n + c.accepted, 0),
    rejected,
    errors,
    eventGaps: order.reduce((n, o) => n + o.gaps, 0),
    eventRepeats: order.reduce((n, o) => n + o.repeats, 0),
    freshSnapshots: order.reduce((n, o) => n + o.snapshots, 0) - clients.length,
    reconnects: clients.reduce((n, c) => n + c.reconnects, 0),
    backMs: summary(back),
  };
}

export function closeAll(runs: LeagueRun[]) {
  for (const r of runs) for (const c of r.clients) c.close();
}
