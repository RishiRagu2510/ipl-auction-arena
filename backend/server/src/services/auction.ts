// Starting, pausing and resuming a season's auction (P1-07, P1-08; docs/adr/0020, 0021). The
// creator starts it from the room. The lot order is drawn from a fresh seed within each auction set
// (owner decision), written to PostgreSQL with the room, and the live state goes to Valkey with
// the franchises bots run.
import { randomInt, randomUUID } from 'node:crypto';
import {
  type AuctionEngine,
  type AuctionSetup,
  botsLastBids,
  createRoom,
  roomRecord,
} from '@arena/auction';
import {
  auctionPool,
  catalogPlayers,
  playerSummaries,
  ratingsVersion,
  roleRatings,
} from '@arena/catalog';
import {
  arenaRecords,
  auctionSettings,
  currentRatings,
  releasedPlayers,
  roomRoster,
  startSeasonAuction,
} from '@arena/league';
import { AUCTION_DEFAULTS, auctionOrder, seasonPool } from '@arena/rules';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { seasonRtmCards } from './retention';

export interface AuctionDeps {
  db: Db;
  engine: AuctionEngine;
  /** Tests only: a faster clock than the league settings allow (5 to 60 s). */
  timing?: { timerMs: number; gapMs: number; rtmMs?: number };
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
  // The lots' players and the squads carried in, whatever their pool flags are now.
  const carriedIds = roster.franchises.flatMap((f) => f.players.map((p) => p.playerId));
  const summaries = await playerSummaries(db, [
    ...record.lots.map((l) => l.playerId),
    ...carriedIds,
  ]);
  const overseas = new Set(
    [...summaries.values()].filter((p) => p.isOverseas).map((p) => p.playerId),
  );
  // RTM (P2-04): cards from the retention window, less those used in lots already closed.
  const cards = await seasonRtmCards(db, seasonId);
  const released = await releasedPlayers(db, leagueId, settings.seasonNo);
  // The Arena record (P5-02): each player's figures in this league's finished seasons, fixed, so
  // every owner sees the same numbers; sent with each lot (none in season 1).
  const arena = await arenaRecords(
    db,
    leagueId,
    record.lots.map((l) => l.playerId),
  );
  // Lots already closed stay closed; the open lot (if any) starts again with no bids.
  const lotsClosed = record.lots.findIndex((l) => l.status === 'PENDING');
  return {
    seasonNo: settings.seasonNo,
    roomId: record.roomId,
    timerMs: timing?.timerMs ?? settings.bidTimerSeconds * 1000,
    gapMs: timing?.gapMs ?? settings.lotGapSeconds * 1000,
    // Each RTM step has the bid timer (owner decision, 19 Dec 2026); dev may set its own.
    rtmTimerMs: timing?.rtmMs ?? timing?.timerMs ?? settings.bidTimerSeconds * 1000,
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
    lastSeq: record.lastSeq,
    // Bots value their squads with the players carried in too.
    carried: carriedIds.flatMap((id) => {
      const p = summaries.get(id);
      return p ? [p] : [];
    }),
    lots: record.lots.map((l) => {
      const player = summaries.get(l.playerId);
      if (!player) throw new Error(`player ${l.playerId} is no longer in the catalog`);
      // A main lot's id for the accelerated round: its round-2 lot if already made, else a new one.
      const second = record.lots.find((x) => x.round === 2 && x.playerId === l.playerId);
      const accId = l.round === 2 ? '' : (second?.lotId ?? randomUUID());
      return { lotId: l.lotId, accId, player, arena: arena.get(l.playerId) ?? null };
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
  // Season 1 starts from SETUP; later seasons once their retention window has closed (P2-05).
  const ready =
    (s.status === 'SETUP' && s.seasonNo === 1) ||
    (s.status === 'RETENTION' && s.seasonNo > 1 && s.retentionClosed);
  if (!ready) throw new HttpError('FORBIDDEN');

  const pool = await auctionPlayers(db, leagueId, s.seasonNo);
  const seed = randomInt(0, 2 ** 32);
  // Capped sets first, then uncapped, each by set number (owner decision, 20 December 2026).
  const order = auctionOrder(
    pool.map((p) => ({ ...p, setCode: p.summary.setCode })),
    seed,
  );
  const started = await db.transaction(async (tx) => {
    // Later seasons keep their frozen rules (P2-01); this adds the seed and fills any gaps.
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
      ratingsVersion: s.ruleset.ratingsVersion ?? (await ratingsVersion(tx)),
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

/** The bots' last bids on the open lot, placed at once. A bid that arrives meanwhile starts it again. */
async function finishBidding(
  db: Db,
  engine: AuctionEngine,
  leagueId: string,
  mode: 'player' | 'set' | 'tournament',
): Promise<void> {
  const version = await ratingsVersion(db);
  const roles = version ? await roleRatings(db, version) : null;
  if (!roles) return;
  const ratings = await currentRatings(db, leagueId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await engine.botState(leagueId);
    // No open lot, a right-to-match step, or a skip that will be refused (no sets in the unsold round).
    if (!state || state.lot.rtm || (mode === 'set' && state.round === 2)) return;
    let seenSeq = state.lot.priceSeq;
    let stale = false;
    for (const b of botsLastBids(state, roles, ratings)) {
      const r = await engine.bid(
        leagueId,
        { ...b, seenSeq, commandId: randomUUID(), lotId: state.lot.lotId },
        true,
      );
      if (r.kind === 'accepted') seenSeq = r.seq;
      else {
        stale = r.code === 'STALE_BID' || r.code === 'ALREADY_HIGHEST_BIDDER';
        break;
      }
    }
    if (!stale) return;
  }
}

/**
 * The creator skips the rest of the open lot's set, or every lot left (owner decisions, 20 December
 * 2026; docs/adr/0064). The bots finish their bidding on the open lot first (docs/adr/0080), then it
 * closes as usual; skipped players count as unsold.
 */
export async function skipAuction(
  { db, engine }: AuctionDeps,
  leagueId: string,
  userId: string,
  mode: 'player' | 'set' | 'tournament',
): Promise<void> {
  await creatorSettings(db, leagueId, userId);
  await finishBidding(db, engine, leagueId, mode);
  const r = await engine.skip(leagueId, mode);
  if (r === 'skipping') return;
  if (r === 'paused') throw new HttpError('AUCTION_PAUSED');
  if (r === 'closed') throw new HttpError('LOT_CLOSED');
  throw new HttpError('SKIP_NOT_ALLOWED');
}

/**
 * A season's auction pool (README "Who is in a mini-auction pool"; P2-05; docs/adr/0034). Season 1:
 * the 2027 pool. Later seasons: every active, visible, non-reserve catalog player not under contract
 * in this league (released, earlier unsold, and new entrants from the admin import).
 */
export async function auctionPlayers(db: Db, leagueId: string, seasonNo: number) {
  if (seasonNo === 1) return auctionPool(db);
  const roster = await roomRoster(db, leagueId);
  if (!roster) throw new HttpError('NOT_FOUND');
  const contracted = new Set(roster.franchises.flatMap((f) => f.players.map((p) => p.playerId)));
  return seasonPool(await catalogPlayers(db), contracted, seasonNo);
}
