// Quick matches (docs/adr/0072): hand cricket over 5 overs a side, outside the season. Against the
// computer it starts at once; a friend is asked first. Kept in Valkey only, with both teams as they
// were when it started: nothing reaches the database, so the table, the statistics and the ratings
// never see it. One match per franchise at a time.
import { randomInt, randomUUID } from 'node:crypto';
import { ratingsVersion } from '@arena/catalog';
import type { HandView, QuickMatch, QuickMatches } from '@arena/contracts';
import { humanOwners, memberFranchise } from '@arena/league';
import { aiLineup, canFieldXi, starsOf } from '@arena/rules';
import { type HandInput, playHand, type TeamSheet } from '@arena/sim-engine';
import type { HandMatch } from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { ValkeyClient } from '../valkey/client';
import type { RoomEvents } from '../ws/room-events';
import type { Alert } from './alerts';
import {
  bowlerMove,
  HAND_TOSS_MS,
  handViewOf,
  isLate,
  lateMove,
  pickMove,
  teamMove,
  tossMove,
} from './hand-moves';
import { squads, teamSheet } from './matches';

export const QUICK_OVERS = 5;
/** An untouched match is forgotten after an hour, an unanswered invitation after 5 minutes. */
const KEEP_S = 60 * 60;
const INVITE_S = 5 * 60;
const FRANCHISES = Array.from({ length: 10 }, (_, i) => i + 1);

export interface QuickDeps {
  db: Db;
  valkey: ValkeyClient;
  prefix: string;
  events: RoomEvents;
  alert: (a: Alert) => Promise<void>;
}

interface Stored {
  host: number;
  guest: number;
  createdAt: number;
  seed: number;
  /** Null while the friend has not answered. */
  hand: HandMatch | null;
  hostSheet: TeamSheet;
  guestSheet: TeamSheet;
  names: Record<string, string>;
  /** The dearest players only: these matches keep no form. */
  stars?: HandMatch['stars'];
}

const keyOf = (d: QuickDeps, leagueId: string, host: number) =>
  `${d.prefix}:quick:${leagueId}:${host}`;
const statusOf = (m: Stored): QuickMatch['status'] =>
  m.hand === null ? 'INVITED' : m.hand.status === 'DONE' ? 'DONE' : 'PLAYING';

const RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

/** One change to a league's quick matches at a time. */
async function locked<T>(d: QuickDeps, leagueId: string, work: () => Promise<T>): Promise<T> {
  const key = `${d.prefix}:quick-lock:${leagueId}`;
  const token = randomUUID();
  for (let i = 0; (await d.valkey.set(key, token, 'PX', 5000, 'NX')) !== 'OK'; i++) {
    if (i >= 60) throw new HttpError('QUICK_BUSY');
    await new Promise((r) => setTimeout(r, 25));
  }
  try {
    return await work();
  } finally {
    await d.valkey.eval(RELEASE, 1, key, token);
  }
}

async function all(d: QuickDeps, leagueId: string): Promise<Stored[]> {
  const rows = await d.valkey.mget(...FRANCHISES.map((f) => keyOf(d, leagueId, f)));
  return rows.flatMap((r) => (r ? [JSON.parse(r) as Stored] : []));
}
async function save(d: QuickDeps, leagueId: string, m: Stored) {
  const ttl = m.hand === null ? INVITE_S : KEEP_S;
  await d.valkey.set(keyOf(d, leagueId, m.host), JSON.stringify(m), 'EX', ttl);
}
const tell = (d: QuickDeps, leagueId: string, m: Stored, ended = false) =>
  d.events.publish(leagueId, 'quick.update', {
    host: m.host,
    guest: m.guest,
    status: ended ? 'ENDED' : statusOf(m),
  });

async function me(d: QuickDeps, leagueId: string, userId: string): Promise<number> {
  const franchise = await memberFranchise(d.db, leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  return franchise;
}

const begin = (m: Pick<Stored, 'host' | 'guest' | 'stars'>, humans: number[]): HandMatch => ({
  matchNo: m.host,
  humans,
  status: 'TOSS_CALL',
  // The visitor calls, as in a season; against the computer, the owner does.
  caller: humans.includes(m.guest) ? m.guest : m.host,
  call: null,
  coin: null,
  tossWinner: null,
  choseTo: null,
  balls: [],
  bowlers: [],
  changes: [],
  stars: m.stars ?? [],
  pending: {},
  deadline: Date.now() + HAND_TOSS_MS,
  remainingMs: null,
});

export async function quickMatches(
  d: QuickDeps,
  leagueId: string,
  userId: string,
): Promise<QuickMatches> {
  await me(d, leagueId, userId);
  return {
    matches: (await all(d, leagueId)).map((m) => ({
      host: m.host,
      guest: m.guest,
      status: statusOf(m),
      createdAt: m.createdAt,
    })),
  };
}

/** Starts a match against the computer, or asks a friend. */
export async function startQuick(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  opponent: number,
): Promise<QuickMatch> {
  const host = await me(d, leagueId, userId);
  if (opponent === host) throw new HttpError('VALIDATION_FAILED');
  const version = await ratingsVersion(d.db);
  if (!version) throw new Error('no approved role ratings');
  const teams = await squads(d.db, leagueId, version);
  const sheet = (f: number) => {
    const squad = teams.get(f) ?? [];
    if (!canFieldXi(squad)) throw new HttpError('QUICK_NO_SQUAD');
    return teamSheet(f, squad, { franchiseId: f, ...aiLineup(squad), source: 'AI' });
  };
  const stars = [host, opponent].flatMap((franchiseId) =>
    starsOf(teams.get(franchiseId) ?? []).map((s) => ({ ...s, franchiseId })),
  );
  const friend = (await humanOwners(d.db, leagueId)).get(opponent);
  const made: Stored = {
    host,
    guest: opponent,
    createdAt: Date.now(),
    seed: randomInt(0, 2 ** 32),
    hand: friend ? null : begin({ host, guest: opponent, stars }, [host]),
    stars,
    hostSheet: sheet(host),
    guestSheet: sheet(opponent),
    names: Object.fromEntries(
      [host, opponent].flatMap((f) => (teams.get(f) ?? []).map((p) => [p.playerId, p.name])),
    ),
  };
  await locked(d, leagueId, async () => {
    const both = [host, ...(friend ? [opponent] : [])];
    const busy = (await all(d, leagueId)).some(
      (m) => statusOf(m) !== 'DONE' && both.some((f) => m.host === f || humansOf(m).includes(f)),
    );
    if (busy) throw new HttpError('QUICK_BUSY');
    await save(d, leagueId, made);
  });
  await tell(d, leagueId, made);
  if (friend)
    await d.alert({ kind: 'QUICK', leagueId, franchiseId: opponent, from: host }).catch(() => {});
  return { host, guest: opponent, status: statusOf(made), createdAt: made.createdAt };
}
/** The people in it: an invited friend counts, the computer does not. */
const humansOf = (m: Stored) => m.hand?.humans ?? [m.host, m.guest];

/** The friend accepts. */
export async function acceptQuick(d: QuickDeps, leagueId: string, userId: string, host: number) {
  await change(d, leagueId, userId, host, async (m, franchise) => {
    if (m.hand !== null) throw new HttpError('HAND_CLOSED');
    if (franchise !== m.guest) throw new HttpError('HAND_REFUSED');
    return begin(m, [m.host, m.guest]);
  });
}

/** Declines, takes back, leaves or closes a quick match: it is gone for both. */
export async function endQuick(d: QuickDeps, leagueId: string, userId: string, host: number) {
  const franchise = await me(d, leagueId, userId);
  const gone = await locked(d, leagueId, async () => {
    const m = (await all(d, leagueId)).find((x) => x.host === host);
    if (!m) return null;
    if (!humansOf(m).includes(franchise)) throw new HttpError('HAND_REFUSED');
    await d.valkey.del(keyOf(d, leagueId, host));
    return m;
  });
  if (gone) await tell(d, leagueId, gone, true);
}

function inputOf(m: Stored, h: HandMatch): HandInput {
  if (!h.tossWinner || !h.choseTo) throw new HttpError('HAND_CLOSED');
  return {
    seed: m.seed,
    home: m.hostSheet,
    away: m.guestSheet,
    toss: { winner: h.tossWinner, choseTo: h.choseTo },
    balls: h.balls as HandInput['balls'],
    bowlers: h.bowlers,
    changes: h.changes ?? [], // a match begun before there were any
    stars: h.stars ?? [],
    overs: QUICK_OVERS,
  };
}

/** One change to one match, locked, saved and told to the room. null: nothing to change. */
async function change(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
  move: (m: Stored, franchise: number) => Promise<HandMatch | null>,
): Promise<void> {
  const franchise = await me(d, leagueId, userId);
  const next = await locked(d, leagueId, async () => {
    const raw = await d.valkey.get(keyOf(d, leagueId, host));
    if (!raw) throw new HttpError('NOT_FOUND');
    const m = JSON.parse(raw) as Stored;
    const hand = await move(m, franchise);
    if (!hand) return null;
    const to = { ...m, hand };
    await save(d, leagueId, to);
    return to;
  });
  if (next) await tell(d, leagueId, next);
}
const playing = (m: Stored): HandMatch => {
  if (!m.hand) throw new HttpError('HAND_CLOSED');
  return m.hand;
};
const sides = (m: Stored) => ({ home: m.host, away: m.guest });

export async function quickToss(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
  body: Parameters<typeof tossMove>[4],
) {
  await change(d, leagueId, userId, host, async (m, franchise) =>
    tossMove(playing(m), sides(m), m.seed, franchise, body),
  );
}
export async function quickPick(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
  body: { ball: number; pick: number; danger?: boolean | undefined },
) {
  await change(d, leagueId, userId, host, async (m, franchise) =>
    pickMove(playing(m), async () => inputOf(m, playing(m)), franchise, body),
  );
}
export async function quickBowler(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
  bowler: number,
) {
  await change(d, leagueId, userId, host, async (m, franchise) =>
    bowlerMove(playing(m), async () => inputOf(m, playing(m)), franchise, bowler),
  );
}

export async function quickTeam(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
  body: Parameters<typeof teamMove>[3],
) {
  await change(d, leagueId, userId, host, async (m, franchise) =>
    teamMove(playing(m), async () => inputOf(m, playing(m)), franchise, body),
  );
}

export async function quickView(
  d: QuickDeps,
  leagueId: string,
  userId: string,
  host: number,
): Promise<HandView> {
  const franchise = await me(d, leagueId, userId);
  const read = async () => {
    const raw = await d.valkey.get(keyOf(d, leagueId, host));
    if (!raw) throw new HttpError('NOT_FOUND');
    return JSON.parse(raw) as Stored;
  };
  let m = await read();
  if (isLate(playing(m))) {
    await change(d, leagueId, userId, host, async (x) => {
      const h = playing(x);
      return isLate(h) ? lateMove(h, sides(x), x.seed, async () => inputOf(x, h)) : null;
    });
    m = await read();
  }
  const h = playing(m);
  const started = h.status === 'PLAYING' || h.status === 'DONE';
  return handViewOf(h, started ? playHand(inputOf(m, h)) : null, {
    ...sides(m),
    stage: 'LEAGUE',
    paused: false,
    franchise,
    nameOf: (id) => m.names[String(id)] ?? `Player ${id}`,
    overs: QUICK_OVERS,
    bowls: (id) => [m.hostSheet, m.guestSheet].some((s) => s.bowlers.includes(id)),
  });
}
