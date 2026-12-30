// A finished auction as PostgreSQL has it, checked against its own bid ledger (P1-10).
import type { SqlClient } from './sql';

export interface AuctionOutcome {
  roomId: string;
  seasonId: string;
  /** The auction's seed (what each franchise thinks a player is worth; fills are priced with it). */
  seed: number;
  /** The auction has finished and the ledger has written every lot's result. */
  complete: boolean;
  sold: {
    lotNo: number;
    playerId: number;
    franchiseId: number;
    price: number;
    source: 'AUCTION' | 'ACCELERATED' | 'RTM';
  }[];
  /** Players offered but never sold (in either round). */
  unsoldPlayerIds: number[];
  /** Any lot whose result is not its highest bid (empty when the ledger matches exactly). */
  mismatches: string[];
}

export async function auctionOutcome(
  db: SqlClient,
  roomId: string,
): Promise<AuctionOutcome | null> {
  const room = (
    await db.query<{ season_id: string; seed: string; finished: boolean }>(
      'SELECT season_id, seed, finished_at IS NOT NULL AS finished FROM auction.rooms WHERE id = $1',
      [roomId],
    )
  ).rows[0];
  if (!room) return null;
  const lots = (
    await db.query<{
      lot_no: number;
      player_id: string;
      round: number;
      status: string;
      franchise_id: number | null;
      price: number | null;
      rtm: boolean;
    }>(
      'SELECT lot_no, player_id, round, status, franchise_id, price, rtm FROM auction.lots WHERE room_id = $1 ORDER BY lot_no',
      [roomId],
    )
  ).rows;
  const top = new Map(
    (
      await db.query<{ lot_no: number; franchise_id: number; amount: number }>(
        'SELECT DISTINCT ON (lot_no) lot_no, franchise_id, amount FROM auction.bids WHERE room_id = $1 ORDER BY lot_no, amount DESC',
        [roomId],
      )
    ).rows.map((b) => [b.lot_no, b]),
  );
  const mismatches: string[] = [];
  const sold: AuctionOutcome['sold'] = [];
  for (const l of lots) {
    const best = top.get(l.lot_no);
    if (l.status === 'SOLD') {
      // An RTM sale is at the highest bid, to the franchise that released the player: that bid is the
      // price he named, or the winner's own if he only matched it (ADR 0079).
      const buyerOk = l.rtm || best?.franchise_id === l.franchise_id;
      if (!best || !buyerOk || best.amount !== l.price) {
        mismatches.push(
          `lot ${l.lot_no}: sold${l.rtm ? ' by RTM' : ''} to ${l.franchise_id} for ${l.price}, highest bid ${best ? `${best.franchise_id} for ${best.amount}` : 'none'}`,
        );
      }
      sold.push({
        lotNo: l.lot_no,
        playerId: Number(l.player_id),
        franchiseId: l.franchise_id as number,
        price: l.price as number,
        source: l.rtm ? 'RTM' : l.round === 2 ? 'ACCELERATED' : 'AUCTION',
      });
    } else if (l.status === 'UNSOLD' && best) {
      mismatches.push(`lot ${l.lot_no}: unsold, but ${best.franchise_id} bid ${best.amount}`);
    }
  }
  const soldIds = new Set(sold.map((s) => s.playerId));
  return {
    roomId,
    seasonId: room.season_id,
    seed: Number(room.seed),
    complete: room.finished && lots.every((l) => l.status !== 'PENDING'),
    sold,
    unsoldPlayerIds: [...new Set(lots.map((l) => Number(l.player_id)))].filter(
      (id) => !soldIds.has(id),
    ),
    mismatches,
  };
}

/** The room of a season's auction. */
/** The season's auction room once its auction is over; null while it runs. */
export async function finishedRoom(db: SqlClient, seasonId: string): Promise<string | null> {
  return (
    (
      await db.query<{ id: string }>(
        'SELECT id FROM auction.rooms WHERE season_id = $1 AND finished_at IS NOT NULL',
        [seasonId],
      )
    ).rows[0]?.id ?? null
  );
}

export async function roomOfSeason(db: SqlClient, seasonId: string): Promise<string | null> {
  return (
    (
      await db.query<{ id: string }>('SELECT id FROM auction.rooms WHERE season_id = $1', [
        seasonId,
      ])
    ).rows[0]?.id ?? null
  );
}

/** A season's sales so far (both rounds), as the ledger has written them. */
export async function soldLots(
  db: SqlClient,
  seasonId: string,
): Promise<{ playerId: number; franchiseId: number; price: number; round: 1 | 2; rtm: boolean }[]> {
  const { rows } = await db.query<{
    player_id: string;
    franchise_id: number;
    price: number;
    round: 1 | 2;
    rtm: boolean;
  }>(
    `SELECT l.player_id, l.franchise_id, l.price, l.round, l.rtm FROM auction.lots l JOIN auction.rooms r ON r.id = l.room_id
      WHERE r.season_id = $1 AND l.status = 'SOLD' ORDER BY l.lot_no`,
    [seasonId],
  );
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    franchiseId: r.franchise_id,
    price: r.price,
    round: r.round,
    rtm: r.rtm,
  }));
}

/** A season's auction ledger for its archive file (P4-06): every lot and every accepted bid. */
export async function seasonLedger(
  db: SqlClient,
  seasonId: string,
): Promise<{ lots: unknown[]; bids: unknown[] }> {
  const roomId = await roomOfSeason(db, seasonId);
  if (!roomId) return { lots: [], bids: [] };
  const lots = await db.query<{ row: unknown }>(
    'SELECT row_to_json(l) AS row FROM auction.lots l WHERE room_id = $1 ORDER BY lot_no',
    [roomId],
  );
  const bids = await db.query<{ row: unknown }>(
    'SELECT row_to_json(b) AS row FROM auction.bids b WHERE room_id = $1 ORDER BY room_seq',
    [roomId],
  );
  return { lots: lots.rows.map((r) => r.row), bids: bids.rows.map((r) => r.row) };
}
