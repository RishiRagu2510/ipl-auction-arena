// A league's history (README "Leagues, seasons and history"; ROADMAP P3-02; docs/adr/0038): its
// seasons and each season's squads from the contracts. The server adds the auction's lots and the
// player names (other modules' tables).
import type { SqlClient } from './sql';

export interface SeasonSummary {
  seasonId: string;
  seasonNo: number;
  kind: 'MEGA' | 'MINI';
  phase: string;
  purse: number;
  /** Season 1 has no window; later seasons: picks are revealed only once it has closed. */
  retentionClosed: boolean;
}

export async function leagueSeasons(db: SqlClient, leagueId: string): Promise<SeasonSummary[]> {
  const { rows } = await db.query<{
    id: string;
    season_no: number;
    kind: 'MEGA' | 'MINI';
    status: string;
    purse: number;
    closed: boolean;
  }>(
    `SELECT id, season_no, kind, status, purse,
            (retention_closed_at IS NOT NULL OR status NOT IN ('SETUP', 'RETENTION')) AS closed
       FROM league.seasons WHERE league_id = $1 ORDER BY season_no`,
    [leagueId],
  );
  return rows.map((r) => ({
    seasonId: r.id,
    seasonNo: r.season_no,
    kind: r.kind,
    phase: r.status,
    purse: r.purse,
    retentionClosed: r.closed,
  }));
}

export interface SeasonContract {
  franchiseId: number;
  playerId: number;
  price: number;
  source: 'AUCTION' | 'ACCELERATED' | 'RETAINED' | 'RTM' | 'FILL' | 'TRADE';
  fromSeason: number;
}

/** Every contract that ran in season `seasonNo` (a player is on one team at a time). */
export async function seasonContracts(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
): Promise<SeasonContract[]> {
  const { rows } = await db.query<{
    franchise_id: number;
    player_id: string;
    price: number;
    source: SeasonContract['source'];
    from_season: number;
  }>(
    `SELECT franchise_id, player_id, price, source, from_season FROM league.contracts
      WHERE league_id = $1 AND from_season <= $2 AND (to_season IS NULL OR to_season >= $2)
      ORDER BY franchise_id, from_season, price DESC, player_id`,
    [leagueId, seasonNo],
  );
  return rows.map((r) => ({
    franchiseId: r.franchise_id,
    playerId: Number(r.player_id),
    price: r.price,
    source: r.source,
    fromSeason: r.from_season,
  }));
}
