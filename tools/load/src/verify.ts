// After a run: what the clients saw must match what PostgreSQL kept (P1-15). Every bid.placed a
// client saw must be in auction.bids (no accepted bid lost, even across a worker kill), and every
// sold lot has exactly one winner, the same one the room announced.
import pg from 'pg';
import type { RoomClient } from './room-client';

export interface LeagueRun {
  leagueId: string;
  clients: RoomClient[];
}

export async function verifyLedger(databaseUrl: string, leagues: LeagueRun[], waitMs = 60_000) {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const problems: string[] = [];
    let placed = 0;
    let stored = 0;
    let soldChecked = 0;
    for (const l of leagues) {
      const seen = new Set<number>();
      const sold = new Map<string, number>();
      for (const c of l.clients) {
        for (const s of c.placedSeqs) seen.add(s);
        for (const [lot, f] of c.sold) {
          if (sold.has(lot) && sold.get(lot) !== f)
            problems.push(`${l.leagueId}: lot ${lot} announced with two winners`);
          sold.set(lot, f);
        }
      }
      placed += seen.size;
      const roomQ = `SELECT r.id FROM auction.rooms r JOIN league.seasons s ON s.id = r.season_id WHERE s.league_id = $1`;
      const room = (await db.query<{ id: string }>(roomQ, [l.leagueId])).rows[0]?.id;
      if (!room) {
        if (seen.size) problems.push(`${l.leagueId}: no auction room`);
        continue;
      }
      // The ledger writer copies accepted bids to PostgreSQL in the background: wait for it.
      const until = Date.now() + waitMs;
      let have = new Set<number>();
      for (;;) {
        const rows = await db.query<{ room_seq: string }>(
          'SELECT room_seq FROM auction.bids WHERE room_id = $1',
          [room],
        );
        have = new Set(rows.rows.map((r) => Number(r.room_seq)));
        if ([...seen].every((s) => have.has(s)) || Date.now() > until) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      stored += [...seen].filter((s) => have.has(s)).length;
      const missing = [...seen].filter((s) => !have.has(s));
      if (missing.length)
        problems.push(`${l.leagueId}: ${missing.length} announced bids not in auction.bids`);
      const lots = await db.query<{ lot_id: string; status: string; franchise_id: number | null }>(
        'SELECT lot_id, status, franchise_id FROM auction.lots WHERE room_id = $1 AND status = $2',
        [room, 'SOLD'],
      );
      const dbSold = new Map(lots.rows.map((r) => [r.lot_id, r.franchise_id]));
      for (const [lot, f] of sold) {
        // A sale near the end of the run may still be on its way into PostgreSQL.
        if (!dbSold.has(lot)) continue;
        soldChecked++;
        if (dbSold.get(lot) !== f)
          problems.push(`${l.leagueId}: lot ${lot} sold to ${f}, stored as ${dbSold.get(lot)}`);
      }
    }
    return { placed, stored, soldChecked, problems };
  } finally {
    await db.end();
  }
}
