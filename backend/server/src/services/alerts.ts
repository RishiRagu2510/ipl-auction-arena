// "Your turn" alerts (docs/adr/0072): a web push when the auction starts, the retention window
// opens, my match's lineups open or a friend asks for a quick match. Only to people who left push
// reminders on, on browsers where they allowed it. A job, so a slow push service never holds up the
// game. Nothing in it is secret: the league's name, team names and a link to the room.
import { franchises } from '@arena/catalog';
import { adminIds, deletePushSubscription, pushRecipients } from '@arena/identity';
import { humanOwners, leagueName, seasonInfo } from '@arena/league';
import { allFixtures, tournamentOf } from '@arena/tournament';
import type { Db } from '../db/client';
import type { PushSender } from '../notify/push';
import type { ValkeyClient } from '../valkey/client';

export type Alert =
  | { kind: 'AUCTION'; leagueId: string; seasonId: string; startedBy: string }
  | { kind: 'RETENTION'; leagueId: string; seasonId: string; startedBy: string; keep: number }
  | { kind: 'MATCH'; seasonId: string; matchday: number }
  | { kind: 'QUICK'; leagueId: string; franchiseId: number; from: number }
  /** To the admins: someone reported a problem (docs/adr/0073). */
  | { kind: 'PROBLEM'; problemId: number; message: string };

export interface AlertDeps {
  db: Db;
  valkey: ValkeyClient;
  prefix: string;
  push: PushSender | null;
  log?: { warn: (o: object, m: string) => void } | undefined;
}

/** Someone away from the room hears about his matches at most this often. */
const AWAY_S = 30 * 60;
const DAY_S = 24 * 60 * 60;

interface Message {
  userId: string;
  body: string;
}

async function messages(
  d: AlertDeps,
  a: Alert,
): Promise<{ leagueId: string | null; claim: string; ttl: number; list: Message[] } | null> {
  if (a.kind === 'PROBLEM')
    return {
      leagueId: null,
      claim: `problem:${a.problemId}`,
      ttl: 24 * 60 * 60,
      list: (await adminIds(d.db)).map((userId) => ({ userId, body: a.message })),
    };
  const names = new Map((await franchises(d.db)).map((f) => [f.franchiseId, f.name]));
  const name = (id: number) => names.get(id) ?? `Franchise ${id}`;
  if (a.kind === 'MATCH') {
    const info = await seasonInfo(d.db, a.seasonId);
    const tournamentId = await tournamentOf(d.db, a.seasonId);
    if (!info || !tournamentId) return null;
    const humans = await humanOwners(d.db, info.leagueId);
    const today = (await allFixtures(d.db, tournamentId)).filter((f) => f.matchday === a.matchday);
    return {
      leagueId: info.leagueId,
      claim: `match:${a.seasonId}:${a.matchday}`,
      ttl: 3 * 60, // the lineup window
      list: today.flatMap((f) =>
        [
          [f.home, f.away],
          [f.away, f.home],
        ].flatMap(([mine, other]) => {
          const userId = humans.get(mine as number);
          return userId
            ? [{ userId, body: `Your match is ready: you play ${name(other as number)}.` }]
            : [];
        }),
      ),
    };
  }
  const humans = await humanOwners(d.db, a.leagueId);
  if (a.kind === 'QUICK') {
    const userId = humans.get(a.franchiseId);
    return {
      leagueId: a.leagueId,
      // One friend cannot ring another's phone again and again.
      claim: `quick:${a.leagueId}:${a.from}:${a.franchiseId}`,
      ttl: 5 * 60,
      list: userId ? [{ userId, body: `${name(a.from)} asks you for a quick 5-over match.` }] : [],
    };
  }
  const body =
    a.kind === 'AUCTION'
      ? 'The auction has started. Come and bid.'
      : `Retention is open: choose up to ${a.keep} players to keep.`;
  return {
    leagueId: a.leagueId,
    claim: `${a.kind.toLowerCase()}:${a.seasonId}`,
    ttl: 10 * 60,
    list: [...humans.values()]
      .filter((userId) => userId !== a.startedBy)
      .map((userId) => ({ userId, body })),
  };
}

/** Sends one alert to everyone it is for, once; returns how many push messages went out. */
export async function sendAlert(d: AlertDeps, a: Alert): Promise<number> {
  if (!d.push) return 0;
  const m = await messages(d, a);
  if (!m?.list.length) return 0;
  const once = (key: string, seconds: number) =>
    d.valkey.set(`${d.prefix}:alert:${key}`, '1', 'EX', seconds, 'NX').then((r) => r === 'OK');
  if (!(await once(m.claim, a.kind === 'QUICK' ? m.ttl : DAY_S))) return 0;
  const title = m.leagueId
    ? ((await leagueName(d.db, m.leagueId)) ?? 'Auction Arena')
    : 'Someone reported a problem';
  const url = m.leagueId ? `/league/${m.leagueId}/room` : '/admin';
  const bodies = new Map(m.list.map((x) => [x.userId, x.body]));
  let sent = 0;
  for (const t of await pushRecipients(d.db, [...bodies.keys()])) {
    if (a.kind === 'MATCH') {
      const inRoom = await d.valkey.exists(`${d.prefix}:live:${t.userId}`);
      if (!inRoom && !(await once(`away:${m.leagueId}:${t.userId}`, AWAY_S))) continue;
    }
    for (const s of t.subscriptions) {
      try {
        const result = await d.push.send(
          s,
          { title, body: bodies.get(t.userId) ?? '', url },
          m.ttl,
        );
        if (result === 'gone') await deletePushSubscription(d.db, s.endpoint);
        else sent++;
      } catch (err) {
        d.log?.warn({ err }, 'alert not sent');
      }
    }
  }
  return sent;
}
