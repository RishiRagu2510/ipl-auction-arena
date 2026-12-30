// Finishing a season's auction (ROADMAP P1-10; docs/adr/0023). Runs as a job on a worker once the
// ledger has written the auction's last entry; safe to repeat.
//   1. The auction's result must match its bid ledger exactly (each sold lot = its highest bid).
//   2. Every sale becomes a contract (AUCTION, or ACCELERATED for the second round).
//   3. Squads below 18 are completed (decision D1): real unsold players, at the price they would
//      have fetched (ADR 0080), then the reserve list.
//   4. The season moves to TRADES (the trade window, when a franchise has a human owner;
//      ADR 0065) or LEAGUE_STAGE. A squad still short plays as it is if it can field an XI
//      (owner decision, 20 Dec 2026; there is no reserve list), and the room is told which ones.
//      Only if a squad cannot field an XI is the season held in AUCTION, and retried hourly.
import { type AuctionEngine, auctionOutcome, finishedRoom } from '@arena/auction';
import { playersById, ratingsVersion, reservePlayers, roleRatings } from '@arena/catalog';
import {
  auctionSettings,
  completeAuctionSeason,
  currentRatings,
  holdSeason,
  humanOwners,
  roomRoster,
  seasonById,
  writeContracts,
} from '@arena/league';
import { AUCTION_DEFAULTS, canFieldXi, type FillPlayer, fillSquads } from '@arena/rules';
import type { PgBoss } from 'pg-boss';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { RoomEvents } from '../ws/room-events';
import { track } from './analytics';
import { roomState } from './room-state';
import { openTradesIfAny, runBotTrades } from './trades';

export interface FinishDeps {
  db: Db;
  engine: AuctionEngine;
  roomEvents: RoomEvents;
}

/**
 * "Continue to trade window" (any member): asks a worker to finish the auction now, in case the
 * first job is late or gave up. True once the season has left its auction. Safe to repeat.
 */
export async function requestFinish(db: Db, boss: PgBoss, leagueId: string): Promise<boolean> {
  const s = await auctionSettings(db, leagueId);
  if (!s) throw new HttpError('NOT_FOUND');
  if (s.status !== 'AUCTION') return true;
  const roomId = await finishedRoom(db, s.seasonId);
  if (roomId)
    await boss.send('auction.finish', { roomId }, { singletonKey: roomId, singletonSeconds: 5 });
  return false;
}

export type FinishResult = 'finished' | 'held' | 'not-in-auction';

export async function finishAuction(
  { db, engine, roomEvents }: FinishDeps,
  roomId: string,
): Promise<FinishResult> {
  const outcome = await auctionOutcome(db, roomId);
  if (!outcome) throw new Error(`no auction room ${roomId}`);
  const season = await seasonById(db, outcome.seasonId);
  if (season?.status !== 'AUCTION') return 'not-in-auction';
  // The ledger may still be writing (a worker died and its entries are being taken over): retry.
  if (!outcome.complete)
    throw new Error(`auction ${roomId}: the ledger has not written every lot yet`);
  if (outcome.mismatches.length > 0)
    throw new Error(
      `auction ${roomId} does not match its bid ledger: ${outcome.mismatches.slice(0, 5).join('; ')}`,
    );

  const roster = await roomRoster(db, season.leagueId);
  if (!roster) throw new Error(`no roster for league ${season.leagueId}`);
  const version = await ratingsVersion(db);
  const roles = version ? await roleRatings(db, version) : null;
  if (!roles) throw new Error('no approved role ratings');

  // Squads: players already under contract (retained, or written by an earlier held attempt) and this auction's sales.
  const contracted = new Set(roster.franchises.flatMap((f) => f.players.map((p) => p.playerId)));
  const sales = outcome.sold.filter((s) => !contracted.has(s.playerId));
  const unsold = outcome.unsoldPlayerIds.filter((id) => !contracted.has(id));
  const reserves = (await reservePlayers(db)).filter((p) => !contracted.has(p.playerId));
  const info = await playersById(db, [
    ...contracted,
    ...outcome.sold.map((s) => s.playerId),
    ...unsold,
  ]);
  const asFill = (id: number): FillPlayer => {
    const p = info.get(id);
    if (!p) throw new Error(`player ${id} is not in the catalog`);
    return { playerId: id, role: p.role, isOverseas: p.isOverseas, basePrice: p.basePrice };
  };
  const franchises = roster.franchises.map((f) => {
    const won = sales.filter((s) => s.franchiseId === f.franchiseId);
    return {
      franchiseId: f.franchiseId,
      purse:
        roster.seasonPurse -
        f.players.reduce((t, p) => t + p.price, 0) -
        won.reduce((t, s) => t + s.price, 0),
      squad: [...f.players.map((p) => asFill(p.playerId)), ...won.map((s) => asFill(s.playerId))],
    };
  });
  const fill = fillSquads({
    franchises,
    unsold: unsold.map(asFill),
    reserves: reserves.map((p) => ({
      playerId: p.playerId,
      role: p.role,
      isOverseas: p.isOverseas,
      basePrice: p.basePrice,
    })),
    roles,
    seed: outcome.seed,
    // Who fills a gap is judged by this season's league ratings (P5-05), else role values.
    ratings: new Map(
      [...(await currentRatings(db, season.leagueId)).values()].map((r) => [
        r.playerId,
        { bat: r.bat, bowl: r.bowl },
      ]),
    ),
  });

  const result = await db.transaction(async (tx) => {
    await writeContracts(
      tx,
      season.leagueId,
      season.seasonNo,
      sales.map((s) => ({
        franchiseId: s.franchiseId,
        playerId: s.playerId,
        price: s.price,
        source: s.source,
      })),
    );
    // A squad still short plays as it is, if it can field an XI; otherwise the season waits.
    const filled = (f: (typeof franchises)[number]) => [
      ...f.squad,
      ...fill.fills
        .filter((x) => x.franchiseId === f.franchiseId)
        .map((x) => ({ isOverseas: asFillSafe(info, x.playerId) })),
    ];
    if (franchises.some((f) => !canFieldXi(filled(f)))) {
      await holdSeason(tx, season.seasonId, fill.short);
      return 'held' as const;
    }
    // Every squad must now be legal before the season moves on (short ones as decided above).
    const short = new Set(fill.short.map((x) => x.franchiseId));
    for (const f of franchises) {
      const got = fill.fills.filter((x) => x.franchiseId === f.franchiseId);
      const size = f.squad.length + got.length;
      const overseas =
        f.squad.filter((p) => p.isOverseas).length +
        got.filter((x) => asFillSafe(info, x.playerId)).length;
      const purse = f.purse - got.reduce((t, x) => t + x.price, 0);
      if (
        (size < AUCTION_DEFAULTS.minSquad && !short.has(f.franchiseId)) ||
        size > AUCTION_DEFAULTS.maxSquad ||
        overseas > AUCTION_DEFAULTS.maxOverseas ||
        purse < 0
      ) {
        throw new Error(
          `franchise ${f.franchiseId}: illegal squad after the fill (${size} players, ${overseas} overseas, purse ${purse})`,
        );
      }
    }
    await writeContracts(
      tx,
      season.leagueId,
      season.seasonNo,
      fill.fills.map((x) => ({
        franchiseId: x.franchiseId,
        playerId: x.playerId,
        price: x.price,
        source: 'FILL' as const,
      })),
    );
    // The trade window when a person owns a franchise; else straight to the league stage.
    const tradesUntil = await openTradesIfAny(tx, season.leagueId, season.seasonId);
    if (tradesUntil === null) await completeAuctionSeason(tx, season.seasonId);
    return { tradesUntil } as const;
  });

  if (result === 'held') {
    if (JSON.stringify(season.held) !== JSON.stringify(fill.short))
      await roomEvents.publish(season.leagueId, 'season.held', { short: fill.short });
    return 'held';
  }
  if (fill.fills.length > 0 || fill.short.length > 0) {
    await roomEvents.publish(season.leagueId, 'auction.filled', {
      fills: fill.fills.map((x) => ({
        franchiseId: x.franchiseId,
        playerId: x.playerId,
        price: x.price,
      })),
      ...(fill.short.length > 0 ? { short: fill.short } : {}),
    });
  }
  // Bots' own trades are an extra: in a transaction of their own, so a problem there can never undo
  // the finished auction.
  if (result.tradesUntil !== null) {
    try {
      await db.transaction((tx) => runBotTrades(tx, season.seasonId));
    } catch (e) {
      console.error(`[trades] bot trades skipped: ${(e as Error).message}`);
    }
  }
  const state = await roomState(db, season.leagueId);
  await roomEvents.publish(season.leagueId, 'season.phase', {
    seasonNo: season.seasonNo,
    phase: result.tradesUntil === null ? 'LEAGUE_STAGE' : 'TRADES',
    ...(state ? { franchises: state.franchises } : {}),
  });
  if (result.tradesUntil !== null)
    await roomEvents.publish(season.leagueId, 'trades.opened', {
      seasonNo: season.seasonNo,
      deadline: result.tradesUntil,
    });
  await engine.clear(season.leagueId);
  // Every owner who took part (bots have no account).
  const owners = await humanOwners(db, season.leagueId);
  await track(db, [...owners.values()], {
    event: 'AUCTION_FINISHED',
    props: { seasonNo: season.seasonNo },
  });
  return 'finished';
}

/** Overseas, for players that may be reserves (always Indian) or unsold pool players. */
function asFillSafe(info: Map<number, { isOverseas: boolean }>, id: number): boolean {
  return info.get(id)?.isOverseas ?? false;
}
