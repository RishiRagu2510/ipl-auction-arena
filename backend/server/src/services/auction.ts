// Starting, pausing and resuming a season's auction (P1-07, P1-08; docs/adr/0020, 0021). The
// creator starts it from the room. The lot order is drawn from a fresh seed within each auction set
// (owner decision), written to PostgreSQL with the room, and the live state goes to Valkey with
// the franchises bots run.
import { randomInt, randomUUID } from 'node:crypto';
import { type AuctionEngine, type AuctionSetup, createRoom, roomRecord } from '@arena/auction';
import { auctionPool, ratingsVersion } from '@arena/catalog';
import { auctionSettings, releasedPlayers, roomRoster, startSeasonAuction } from '@arena/league';
import { AUCTION_DEFAULTS, auctionOrder } from '@arena/rules';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { seasonRtmCards } from './retention';

export interface AuctionDeps {
  db: Db;
  engine: AuctionEngine;
  /** Tests only: a faster clock than the league settings allow (5 to 60 s). */
  timing?: { timerMs: number; gapMs: number };
}

async function creatorSettings(db: Db, leagueId: string, userId: string) {
  const s = await auctionSettings(db, leagueId);
  if (!s) throw new HttpError('NOT_FOUND');
  if (s.ownerId !== userId) throw new HttpError('NOT_CREATOR');
  return s;
}

/** Builds the Valkey setup for a season's auction from PostgreSQL (start, or rebuild after a loss). */
async function setupFromDb(
  db: Db,
  leagueId: string,
  seasonId: string,
  timing?: AuctionDeps['timing'],
): Promise<AuctionSetup | null> {
  const settings = await auctionSettings(db, leagueId);
  const record = await roomRecord(db, seasonId);
  const roster = await roomRoster(db, leagueId);
  if (!settings || !record || !roster) return null;
  const summaries = new Map((await auctionPool(db)).map((p) => [p.playerId, p.summary]));
  const overseas = new Set(
    [...summaries.values()].filter((p) => p.isOverseas).map((p) => p.playerId),
  );
  // RTM (P2-04): cards from the retention window, less those used in lots already closed.
  const cards = await seasonRtmCards(db, seasonId);
  const released = await releasedPlayers(db, leagueId, settings.seasonNo);
  // Lots already closed stay closed; the open lot (if any) starts again with no bids.
  const lotsClosed = record.lots.findIndex((l) => l.status === 'PENDING');
  return {
    seasonNo: settings.seasonNo,
    roomId: record.roomId,
    timerMs: timing?.timerMs ?? settings.bidTimerSeconds * 1000,
    gapMs: timing?.gapMs ?? settings.lotGapSeconds * 1000,
    lotsClosed: lotsClosed === -1 ? record.lots.length : lotsClosed,
    seed: record.seed,
    accelerated: settings.acceleratedRound,
    round: record.lots.some((l) => l.round === 2) ? 2 : 1,
    unsoldLots: record.lots.some((l) => l.round === 2)
      ? []
      : record.lots.filter((l) => l.round === 1 && l.status === 'UNSOLD').map((l) => l.lotNo),
    franchises: roster.franchises.map((f) => {
      const won = record.lots.filter((l) => l.status === 'SOLD' && l.franchiseId === f.franchiseId);
      const players = [...f.players.map((p) => p.playerId), ...won.map((l) => l.playerId)];
      return {
        franchiseId: f.franchiseId,
        purse:
          roster.seasonPurse -
          f.players.reduce((t, p) => t + p.price, 0) -
          won.reduce((t, l) => t + (l.price ?? 0), 0),
        squad: players.length,
        overseas: players.filter((id) => overseas.has(id)).length,
        isBot: f.isBot,
        players,
        rtmCards: Math.max(
          0,
          (cards.get(f.franchiseId) ?? 0) -
            record.lots.filter((l) => l.rtm && l.franchiseId === f.franchiseId).length,
        ),
      };
    }),
    released,
    lots: record.lots.map((l) => {
      const player = summaries.get(l.playerId);
      if (!player) throw new Error(`player ${l.playerId} is no longer in the catalog`);
      // A main lot's id for the accelerated round: its round-2 lot if already made, else a new one.
      const second = record.lots.find((x) => x.round === 2 && x.playerId === l.playerId);
      const accId = l.round === 2 ? '' : (second?.lotId ?? randomUUID());
      return { lotId: l.lotId, accId, player };
    }),
  };
}

export async function startAuction(
  { db, engine, timing }: AuctionDeps,
  leagueId: string,
  userId: string,
): Promise<'started' | 'running'> {
  const s = await creatorSettings(db, leagueId, userId);
  if (s.status === 'AUCTION') {
    // Already started. If Valkey lost the live state, rebuild it from PostgreSQL.
    if (await engine.exists(leagueId)) return 'running';
    const setup = await setupFromDb(db, leagueId, s.seasonId, timing);
    if (!setup) throw new HttpError('NOT_FOUND');
    await engine.init(leagueId, setup);
    return 'started';
  }
  // Season 1 is a mega auction with nothing to retain. Later seasons start after retention.
  if (s.status !== 'SETUP' || s.kind !== 'MEGA' || s.seasonNo !== 1)
    throw new HttpError('FORBIDDEN');

  const pool = await auctionPool(db);
  const seed = randomInt(0, 2 ** 32);
  const order = auctionOrder(pool, seed);
  const started = await db.transaction(async (tx) => {
    const ok = await startSeasonAuction(tx, s.seasonId, {
      seed,
      bidTimerSeconds: s.bidTimerSeconds,
      lotGapSeconds: s.lotGapSeconds,
      acceleratedRound: s.acceleratedRound,
      purse: s.purse,
      minSquad: AUCTION_DEFAULTS.minSquad,
      maxSquad: AUCTION_DEFAULTS.maxSquad,
      maxOverseas: AUCTION_DEFAULTS.maxOverseas,
      minBasePrice: AUCTION_DEFAULTS.minBasePrice,
      ratingsVersion: await ratingsVersion(tx),
    });
    if (!ok) return false; // someone else started it a moment ago
    await createRoom(
      tx,
      s.seasonId,
      seed,
      order.map((p, i) => ({
        lotNo: i + 1,
        lotId: randomUUID(),
        playerId: p.playerId,
        auctionSet: p.auctionSet,
        basePrice: p.summary.basePrice,
      })),
    );
    return true;
  });
  if (!started) return 'running';
  const setup = await setupFromDb(db, leagueId, s.seasonId, timing);
  if (!setup) throw new Error('auction room missing after start');
  await engine.init(leagueId, setup);
  return 'started';
}

export async function pauseAuction(
  { db, engine }: AuctionDeps,
  leagueId: string,
  userId: string,
): Promise<void> {
  await creatorSettings(db, leagueId, userId);
  await engine.pause(leagueId);
}

export async function resumeAuction(
  { db, engine }: AuctionDeps,
  leagueId: string,
  userId: string,
): Promise<void> {
  await creatorSettings(db, leagueId, userId);
  await engine.resume(leagueId);
}
