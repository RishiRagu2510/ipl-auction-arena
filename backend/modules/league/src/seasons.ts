// Season settings and state moves for the auction (P1-07).
import type { SqlClient } from './sql';

export interface AuctionSettings {
  ownerId: string;
  seasonId: string;
  seasonNo: number;
  kind: 'MEGA' | 'MINI';
  status: string;
  purse: number;
  bidTimerSeconds: number;
  lotGapSeconds: number;
  acceleratedRound: boolean;
}

/** The league's latest season and the settings its auction runs with. */
export async function auctionSettings(
  db: SqlClient,
  leagueId: string,
): Promise<AuctionSettings | null> {
  const { rows } = await db.query<{
    owner_id: string;
    season_id: string;
    season_no: number;
    kind: 'MEGA' | 'MINI';
    status: string;
    purse: number;
    bid_timer_seconds: number;
    lot_gap_seconds: number;
    accelerated_round: boolean;
  }>(
    `SELECT l.owner_id, s.id AS season_id, s.season_no, s.kind, s.status, s.purse, l.bid_timer_seconds, l.lot_gap_seconds, l.accelerated_round
       FROM league.leagues l
       JOIN LATERAL (SELECT * FROM league.seasons WHERE league_id = l.id ORDER BY season_no DESC LIMIT 1) s ON true
      WHERE l.id = $1`,
    [leagueId],
  );
  const r = rows[0];
  return r
    ? {
        ownerId: r.owner_id,
        seasonId: r.season_id,
        seasonNo: r.season_no,
        kind: r.kind,
        status: r.status,
        purse: r.purse,
        bidTimerSeconds: r.bid_timer_seconds,
        lotGapSeconds: r.lot_gap_seconds,
        acceleratedRound: r.accelerated_round,
      }
    : null;
}

/** SETUP to AUCTION, freezing the season's rules. False if the season was not in SETUP (already started). */
export async function startSeasonAuction(
  db: SqlClient,
  seasonId: string,
  ruleset: Record<string, unknown>,
): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE league.seasons SET status = 'AUCTION', ruleset = $2 WHERE id = $1 AND status = 'SETUP' RETURNING id`,
    [seasonId, JSON.stringify(ruleset)],
  );
  return rows.length === 1;
}
