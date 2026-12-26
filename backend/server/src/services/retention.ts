// The retention window on the server (README "Retention window"; ROADMAP P2-02; docs/adr/0031).
// Opens with the next season; owners submit hidden picks; it closes at the deadline (a job, plus
// a once-a-minute sweep so nothing can stall it) or as soon as every human owner has submitted.
// At the close, owners who missed it get retention_default (AUTO_TOP or NONE), bots keep good
// value (botRetentions), and all picks are revealed together. Contracts and purses follow the
// picks in P2-03.
import { createHash } from 'node:crypto';
import { auctionPool, playersById, roleRatings } from '@arena/catalog';
import type { ErrorCode, RetentionView } from '@arena/contracts';
import {
  applyRetentions,
  currentSquads,
  dueRetentions,
  humanOwners,
  markRetentionClosed,
  memberFranchise,
  type RetentionSeason,
  retentionPicks,
  retentionSeason,
  type StoredPicks,
  savePicks,
} from '@arena/league';
import {
  autoTopRetentions,
  botAppetitePct,
  botRetentions,
  checkRetentions,
  MAX_RETENTIONS,
  type RetainCandidate,
  type RetentionRules,
  retentionLimit,
  retentionPrices,
  rtmCards,
} from '@arena/rules';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { RoomEvents } from '../ws/room-events';
import { track } from './analytics';
import { leagueRatingOf } from './ratings';
import { roomState } from './room-state';

export interface RetentionDeps {
  db: Db;
  events: RoomEvents;
}

const rulesOf = (s: RetentionSeason): RetentionRules => ({
  miniMaxRetentions: Number(s.ruleset.miniMaxRetentions ?? MAX_RETENTIONS),
  hasPriorSquads: s.seasonNo > 1,
  rtmInMini: s.ruleset.rtmInMini !== false,
  purse: s.purse,
});
const maxOf = (s: RetentionSeason) => retentionLimit(s.kind, rulesOf(s));

/** A league's squads with what the rules need about each player (league ratings, P5-05). */
async function candidates(db: Db, s: RetentionSeason) {
  const squads = await currentSquads(db, s.leagueId);
  const info = await playersById(
    db,
    [...squads.values()].flat().map((p) => p.playerId),
  );
  const roles = await roleRatings(db, String(s.ruleset.ratingsVersion ?? 'v1'));
  if (!roles) throw new Error('role ratings missing');
  // This season's league ratings, frozen when it was created (P5-05); role values for the rest.
  const rating = await leagueRatingOf(db, s.leagueId, roles);
  const byFranchise = new Map<number, (RetainCandidate & { name: string })[]>();
  for (const [f, players] of squads)
    byFranchise.set(
      f,
      players.flatMap((p) => {
        const x = info.get(p.playerId);
        if (!x) return [];
        const r = rating(p.playerId, x.role);
        return [
          {
            playerId: p.playerId,
            name: x.name,
            role: x.role,
            isOverseas: x.isOverseas,
            isCapped: x.isCapped,
            basePrice: x.basePrice,
            bat: r.bat,
            bowl: r.bowl,
            lastPrice: p.lastPrice,
          },
        ];
      }),
    );
  return { byFranchise, roles };
}

const asPicks = (c: RetainCandidate[]) =>
  c.map((p) => ({ playerId: p.playerId, capped: p.isCapped, lastPrice: p.lastPrice }));

export async function retentionView(
  db: Db,
  seasonId: string,
  userId: string,
): Promise<RetentionView> {
  const s = await retentionSeason(db, seasonId);
  if (!s) throw new HttpError('NOT_FOUND');
  const franchise = await memberFranchise(db, s.leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const { byFranchise } = await candidates(db, s);
  const picks = await retentionPicks(db, seasonId);
  const humans = await humanOwners(db, s.leagueId);
  const mine = picks.find((p) => p.franchiseId === franchise && p.source === 'OWNER');
  return {
    seasonNo: s.seasonNo,
    kind: s.kind,
    status: s.closed ? 'CLOSED' : 'OPEN',
    deadline: s.deadline,
    maxRetentions: maxOf(s),
    rtmInMini: rulesOf(s).rtmInMini,
    purse: s.purse,
    submitted: picks.filter((p) => p.source === 'OWNER' && humans.has(p.franchiseId)).length,
    squad: (byFranchise.get(franchise) ?? []).map((p) => ({
      playerId: p.playerId,
      name: p.name,
      role: p.role,
      isOverseas: p.isOverseas,
      isCapped: p.isCapped,
      lastPrice: p.lastPrice,
    })),
    mine: mine ? { playerIds: mine.playerIds, cost: mine.prices.reduce((a, b) => a + b, 0) } : null,
    revealed: s.closed ? reveal(picks) : null,
  };
}

const reveal = (picks: StoredPicks[]) =>
  picks.map((p) => ({
    franchiseId: p.franchiseId,
    players: p.playerIds.map((playerId, i) => ({ playerId, price: p.prices[i] as number })),
  }));

/** An owner's picks (replacing earlier ones) while the window is open. */
export async function submitPicks(
  d: RetentionDeps,
  seasonId: string,
  userId: string,
  playerIds: number[],
): Promise<{ playerIds: number[]; cost: number }> {
  const result = await d.db.transaction(async (tx) => {
    const s = await retentionSeason(tx, seasonId, true);
    if (!s) throw new HttpError('NOT_FOUND');
    const franchise = await memberFranchise(tx, s.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    if (s.closed || Date.now() >= s.deadline) throw new HttpError('RETENTION_CLOSED');
    const { byFranchise } = await candidates(tx, s);
    const own = new Map((byFranchise.get(franchise) ?? []).map((p) => [p.playerId, p]));
    if (playerIds.some((id) => !own.has(id))) throw new HttpError('NOT_IN_SQUAD');
    const chosen = playerIds.map((id) => own.get(id) as RetainCandidate);
    const check = checkRetentions(s.kind, asPicks(chosen), rulesOf(s));
    if (check.errors.length) throw new HttpError(check.errors[0] as ErrorCode);
    const prices = retentionPrices(s.kind, asPicks(chosen));
    await savePicks(
      tx,
      seasonId,
      { franchiseId: franchise, playerIds, prices, source: 'OWNER' },
      userId,
    );
    const humans = await humanOwners(tx, s.leagueId);
    const owners = (await retentionPicks(tx, seasonId)).filter(
      (p) => p.source === 'OWNER' && humans.has(p.franchiseId),
    ).length;
    return { s, cost: check.cost, owners, everyone: owners >= humans.size };
  });
  await d.events.publish(result.s.leagueId, 'retention.submitted', { count: result.owners });
  await track(d.db, userId, {
    event: 'RETENTION_SUBMITTED',
    props: { seasonNo: result.s.seasonNo, kept: playerIds.length },
  });
  if (result.everyone) await closeRetention(d, seasonId);
  return { playerIds, cost: result.cost };
}

/** A seed for this window's bot appetites (the season's own id: fixed, different each season). */
const seedOf = (seasonId: string) =>
  Number.parseInt(createHash('sha256').update(seasonId).digest('hex').slice(0, 8), 16);

/**
 * Closes the window once: missing owners get retention_default, bots keep good value, then all
 * picks are revealed. Returns false if it was already closed.
 */
export async function closeRetention(d: RetentionDeps, seasonId: string): Promise<boolean> {
  const done = await d.db.transaction(async (tx) => {
    const s = await retentionSeason(tx, seasonId, true);
    if (!s || s.closed) return null;
    const rules = rulesOf(s);
    const { byFranchise, roles } = await candidates(tx, s);
    const humans = await humanOwners(tx, s.leagueId);
    const have = new Map((await retentionPicks(tx, seasonId)).map((p) => [p.franchiseId, p]));
    const pool = await auctionPool(tx);
    const poolAverageBase = Math.max(
      1,
      Math.round(pool.reduce((sum, p) => sum + p.summary.basePrice, 0) / Math.max(1, pool.length)),
    );
    const seed = seedOf(seasonId);
    for (let f = 1; f <= 10; f++) {
      const owned = humans.has(f);
      const existing = have.get(f);
      if (owned && existing?.source === 'OWNER') continue;
      const squad = byFranchise.get(f) ?? [];
      const chosen = owned
        ? s.ruleset.retentionDefault === 'NONE'
          ? []
          : autoTopRetentions(s.kind, squad, rules, roles, poolAverageBase)
        : botRetentions(s.kind, squad, rules, roles, {
            appetitePct: botAppetitePct(seed, f),
            poolAverageBase,
          });
      await savePicks(
        tx,
        seasonId,
        {
          franchiseId: f,
          playerIds: chosen.map((p) => p.playerId),
          prices: retentionPrices(s.kind, asPicks(chosen)),
          source: owned ? 'DEFAULT' : 'BOT',
        },
        null,
      );
    }
    await markRetentionClosed(tx, seasonId);
    const picks = await retentionPicks(tx, seasonId);
    // The picks take effect: RETAINED contracts, the rest released, purses charged (P2-03).
    await applyRetentions(tx, s.leagueId, s.seasonNo, picks);
    return { s, picks, rules };
  });
  if (!done) return false;
  const { s, picks, rules } = done;
  await d.events.publish(s.leagueId, 'retention.closed', {});
  await d.events.publish(s.leagueId, 'retention.revealed', {
    picks: reveal(picks),
    rtmCards: picks.map((p) => ({
      franchiseId: p.franchiseId,
      cards: rtmCards(s.kind, p.playerIds.length, rules),
    })),
  });
  // Purses and squads changed: the room gets them at once.
  const state = await roomState(d.db, s.leagueId);
  if (state)
    await d.events.publish(s.leagueId, 'season.phase', {
      seasonNo: s.seasonNo,
      phase: 'RETENTION',
      franchises: state.franchises,
    });
  return true;
}

/** The sweep: closes every window past its deadline. Returns how many it closed. */
export async function closeDueRetentions(d: RetentionDeps): Promise<number> {
  let closed = 0;
  for (const id of await dueRetentions(d.db)) if (await closeRetention(d, id)) closed++;
  return closed;
}

/** When a season starts: tell the room the window is open; close at once if nobody is human. */
export async function announceRetention(
  d: RetentionDeps,
  s: {
    seasonId: string;
    leagueId: string;
    seasonNo: number;
    retentionDeadline: number;
    maxRetentions: number;
  },
): Promise<void> {
  await d.events.publish(s.leagueId, 'retention.opened', {
    seasonNo: s.seasonNo,
    deadline: s.retentionDeadline,
    maxRetentions: s.maxRetentions,
  });
  if ((await humanOwners(d.db, s.leagueId)).size === 0) await closeRetention(d, s.seasonId);
}

/** Each franchise's RTM cards for a season: the league's limit less its retentions in a mini season, else none. */
export async function seasonRtmCards(db: Db, seasonId: string): Promise<Map<number, number>> {
  const s = await retentionSeason(db, seasonId);
  if (!s) return new Map(); // season 1: no retention window, no cards
  const rules = rulesOf(s);
  return new Map(
    (await retentionPicks(db, seasonId)).map((p) => [
      p.franchiseId,
      rtmCards(s.kind, p.playerIds.length, rules),
    ]),
  );
}
