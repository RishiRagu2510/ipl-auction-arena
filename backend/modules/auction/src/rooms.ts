// The auction's rows in PostgreSQL: the room with its seed, and its lots in order (P1-07).
import type { SqlClient } from './sql';

export interface LotRow {
  lotNo: number;
  lotId: string;
  playerId: number;
  auctionSet: number;
  basePrice: number;
}

export async function createRoom(
  db: SqlClient,
  seasonId: string,
  seed: number,
  lots: LotRow[],
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO auction.rooms (season_id, seed) VALUES ($1, $2) RETURNING id',
    [seasonId, seed],
  );
  const roomId = (rows[0] as { id: string }).id;
  await db.query(
    `INSERT INTO auction.lots (room_id, lot_no, lot_id, player_id, auction_set, base_price)
     SELECT $1, * FROM unnest($2::int[], $3::uuid[], $4::bigint[], $5::int[], $6::int[])`,
    [
      roomId,
      lots.map((l) => l.lotNo),
      lots.map((l) => l.lotId),
      lots.map((l) => l.playerId),
      lots.map((l) => l.auctionSet),
      lots.map((l) => l.basePrice),
    ],
  );
  return roomId;
}

export interface RoomRecord {
  roomId: string;
  seed: number;
  /** The last room event number the ledger holds (0 before the first bid). */
  lastSeq: number;
  lots: (LotRow & {
    round: 1 | 2;
    status: 'PENDING' | 'SOLD' | 'UNSOLD';
    franchiseId: number | null;
    price: number | null;
    /** Sold by right to match (P2-04). */
    rtm: boolean;
  })[];
}

/** A season's auction as PostgreSQL has it (to rebuild Valkey's state if it was lost). */
export async function roomRecord(db: SqlClient, seasonId: string): Promise<RoomRecord | null> {
  const room = (
    await db.query<{ id: string; seed: string }>(
      'SELECT id, seed FROM auction.rooms WHERE season_id = $1',
      [seasonId],
    )
  ).rows[0];
  if (!room) return null;
  const { rows } = await db.query<{
    lot_no: number;
    lot_id: string;
    player_id: string;
    auction_set: number;
    base_price: number;
    status: 'PENDING' | 'SOLD' | 'UNSOLD';
    franchise_id: number | null;
    price: number | null;
    round: 1 | 2;
    rtm: boolean;
  }>(
    'SELECT lot_no, lot_id, player_id, auction_set, base_price, status, franchise_id, price, round, rtm FROM auction.lots WHERE room_id = $1 ORDER BY lot_no',
    [room.id],
  );
  const last = await db.query<{ seq: string | null }>(
    'SELECT max(room_seq) AS seq FROM auction.bids WHERE room_id = $1',
    [room.id],
  );
  return {
    roomId: room.id,
    seed: Number(room.seed),
    lastSeq: Number(last.rows[0]?.seq ?? 0),
    lots: rows.map((r) => ({
      lotNo: r.lot_no,
      lotId: r.lot_id,
      playerId: Number(r.player_id),
      auctionSet: r.auction_set,
      basePrice: r.base_price,
      round: r.round,
      status: r.status,
      franchiseId: r.franchise_id,
      price: r.price,
      rtm: r.rtm,
    })),
  };
}
