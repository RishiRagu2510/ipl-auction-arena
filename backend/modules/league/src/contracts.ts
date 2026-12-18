// Contracts and season moves at the end of an auction (P1-10). Reads and writes league tables only.
import type { SqlClient } from './sql';

export interface SeasonRow {
  seasonId: string;
  leagueId: string;
  seasonNo: number;
  status: string;
  purse: number;
  held: { franchiseId: number; missing: number }[] | null;
}

export async function seasonById(db: SqlClient, seasonId: string): Promise<SeasonRow | null> {
  const r = (
    await db.query<{
      league_id: string;
      season_no: number;
      status: string;
      purse: number;
      held: SeasonRow['held'];
    }>('SELECT league_id, season_no, status, purse, held FROM league.seasons WHERE id = $1', [
      seasonId,
    ])
  ).rows[0];
  return r
    ? {
        seasonId,
        leagueId: r.league_id,
        seasonNo: r.season_no,
        status: r.status,
        purse: r.purse,
        held: r.held,
      }
    : null;
}

export interface NewContract {
  franchiseId: number;
  playerId: number;
  price: number;
  source: 'AUCTION' | 'ACCELERATED' | 'RTM' | 'FILL';
}

/** Writes contracts from this season on. A player already under an active contract is left alone, so this is safe to repeat. */
export async function writeContracts(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
  rows: readonly NewContract[],
): Promise<void> {
  if (rows.length === 0) return;
  await db.query(
    `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
     SELECT $1, * FROM unnest($2::smallint[], $3::bigint[], $4::smallint[], $5::int[], $6::text[])
     ON CONFLICT (league_id, player_id) WHERE to_season IS NULL DO NOTHING`,
    [
      leagueId,
      rows.map((r) => r.franchiseId),
      rows.map((r) => r.playerId),
      rows.map(() => seasonNo),
      rows.map((r) => r.price),
      rows.map((r) => r.source),
    ],
  );
}

/** AUCTION to LEAGUE_STAGE ("squads valid"). False if the season was not in AUCTION. */
export async function completeAuctionSeason(db: SqlClient, seasonId: string): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE league.seasons SET status = 'LEAGUE_STAGE', held = NULL WHERE id = $1 AND status = 'AUCTION' RETURNING id`,
    [seasonId],
  );
  return rows.length === 1;
}

/** Keeps the season in AUCTION, naming the short franchises (owner decision). */
export async function holdSeason(
  db: SqlClient,
  seasonId: string,
  short: { franchiseId: number; missing: number }[],
): Promise<void> {
  await db.query(`UPDATE league.seasons SET held = $2 WHERE id = $1 AND status = 'AUCTION'`, [
    seasonId,
    JSON.stringify(short),
  ]);
}

export async function heldSeasons(db: SqlClient): Promise<string[]> {
  return (
    await db.query<{ id: string }>(
      `SELECT id FROM league.seasons WHERE status = 'AUCTION' AND held IS NOT NULL`,
    )
  ).rows.map((r) => r.id);
}
