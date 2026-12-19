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
  /** Seasons 2 on: the retention window has closed, so the auction may start (P2-05). */
  retentionClosed: boolean;
  /** The season's frozen rules (P2-01): its bid timer, lot gap and accelerated round win over the league's. */
  ruleset: Record<string, unknown>;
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
    retention_closed: boolean;
    ruleset: Record<string, unknown>;
  }>(
    `SELECT l.owner_id, s.id AS season_id, s.season_no, s.kind, s.status, s.purse, l.bid_timer_seconds, l.lot_gap_seconds, l.accelerated_round,
            s.retention_closed_at IS NOT NULL AS retention_closed, s.ruleset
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
        bidTimerSeconds: Number(r.ruleset.bidTimerSeconds ?? r.bid_timer_seconds),
        lotGapSeconds: Number(r.ruleset.lotGapSeconds ?? r.lot_gap_seconds),
        acceleratedRound:
          typeof r.ruleset.acceleratedRound === 'boolean'
            ? r.ruleset.acceleratedRound
            : r.accelerated_round,
        retentionClosed: r.retention_closed,
        ruleset: r.ruleset,
      }
    : null;
}

/**
 * To AUCTION, adding to the season's frozen rules: from SETUP (season 1) or from RETENTION once
 * its window has closed (later seasons, P2-05). False if the season was not ready (or already started).
 */
export async function startSeasonAuction(
  db: SqlClient,
  seasonId: string,
  ruleset: Record<string, unknown>,
): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE league.seasons SET status = 'AUCTION', ruleset = ruleset || $2::jsonb
      WHERE id = $1 AND (status = 'SETUP' OR (status = 'RETENTION' AND retention_closed_at IS NOT NULL))
      RETURNING id`,
    [seasonId, JSON.stringify(ruleset)],
  );
  return rows.length === 1;
}

/** A season with its league, status and creator (P4-03); locks the season row when asked. */
export interface SeasonInfo {
  seasonId: string;
  leagueId: string;
  seasonNo: number;
  status: string;
  creatorId: string;
  ruleset: Record<string, unknown>;
}

export async function seasonInfo(
  db: SqlClient,
  seasonId: string,
  lock = false,
): Promise<SeasonInfo | null> {
  const { rows } = await db.query<{
    league_id: string;
    season_no: number;
    status: string;
    owner_id: string;
    ruleset: Record<string, unknown>;
  }>(
    `SELECT s.league_id, s.season_no, s.status, l.owner_id, s.ruleset
       FROM league.seasons s JOIN league.leagues l ON l.id = s.league_id
      WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`,
    [seasonId],
  );
  const r = rows[0];
  return r
    ? {
        seasonId,
        leagueId: r.league_id,
        seasonNo: r.season_no,
        status: r.status,
        creatorId: r.owner_id,
        ruleset: r.ruleset,
      }
    : null;
}
