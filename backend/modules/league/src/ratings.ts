// League ratings (README "Ratings after each season"; ROADMAP P5-05; docs/adr/0053): one row per
// player per season, written once when the season is created and never changed (frozen). A player
// with no row plays at his role's starting value: everyone in season 1, and newcomers later.
import type { SqlClient } from './sql';

export interface SeasonRating {
  playerId: number;
  bat: number;
  bowl: number;
  adjBat: number;
  adjBowl: number;
  startVersion: string;
}

const COLUMNS = 'player_id, bat, bowl, adj_bat, adj_bowl, start_version';
type Row = {
  player_id: string;
  bat: number;
  bowl: number;
  adj_bat: number;
  adj_bowl: number;
  start_version: string;
};
const of = (r: Row): SeasonRating => ({
  playerId: Number(r.player_id),
  bat: r.bat,
  bowl: r.bowl,
  adjBat: r.adj_bat,
  adjBowl: r.adj_bowl,
  startVersion: r.start_version,
});

/** A season's frozen ratings, by player. */
export async function seasonRatings(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
): Promise<Map<number, SeasonRating>> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM league.league_player_ratings WHERE league_id = $1 AND season_no = $2`,
    [leagueId, seasonNo],
  );
  return new Map(rows.map((r) => [Number(r.player_id), of(r)]));
}

/** The league's current season's ratings (the latest season created). */
export async function currentRatings(
  db: SqlClient,
  leagueId: string,
): Promise<Map<number, SeasonRating>> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM league.league_player_ratings
      WHERE league_id = $1
        AND season_no = (SELECT max(season_no) FROM league.seasons WHERE league_id = $1)`,
    [leagueId],
  );
  return new Map(rows.map((r) => [Number(r.player_id), of(r)]));
}

/**
 * Freezes a season's ratings. Written once: a second call for the same season changes nothing
 * (past seasons never change). vs_pace and vs_spin equal bat (README).
 */
export async function writeSeasonRatings(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
  rows: readonly SeasonRating[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const res = await db.query<{ player_id: string }>(
    `INSERT INTO league.league_player_ratings
       (league_id, player_id, season_no, bat, bowl, vs_pace, vs_spin, adj_bat, adj_bowl, start_version, source)
     SELECT $1, x.player_id, $2, x.bat, x.bowl, x.bat, x.bat, x.adj_bat, x.adj_bowl, x.start_version, 'ARENA_UPDATE'
       FROM unnest($3::bigint[], $4::smallint[], $5::smallint[], $6::smallint[], $7::smallint[], $8::text[])
         AS x(player_id, bat, bowl, adj_bat, adj_bowl, start_version)
     ON CONFLICT (league_id, player_id, season_no) DO NOTHING
     RETURNING player_id`,
    [
      leagueId,
      seasonNo,
      rows.map((r) => r.playerId),
      rows.map((r) => r.bat),
      rows.map((r) => r.bowl),
      rows.map((r) => r.adjBat),
      rows.map((r) => r.adjBowl),
      rows.map((r) => r.startVersion),
    ],
  );
  return res.rows.length;
}
