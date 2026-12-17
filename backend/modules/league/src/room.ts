// What the live room needs from the league module (P1-06): membership, activity and the roster
// for a room snapshot. Reads only league tables (README boundary rule 2).
import type { SqlClient } from './sql';

/** The member's franchise in this league, or null if they are not a member. */
export async function memberFranchise(
  db: SqlClient,
  leagueId: string,
  userId: string,
): Promise<number | null> {
  const { rows } = await db.query<{ franchise_id: number }>(
    'SELECT franchise_id FROM league.league_franchises WHERE league_id = $1 AND owner_user_id = $2',
    [leagueId, userId],
  );
  return rows[0]?.franchise_id ?? null;
}

/** Marks the member active now (used when creator duty passes on). */
export async function touchMember(db: SqlClient, leagueId: string, userId: string): Promise<void> {
  await db.query(
    'UPDATE league.league_franchises SET last_active_at = now() WHERE league_id = $1 AND owner_user_id = $2',
    [leagueId, userId],
  );
}

export async function leagueName(db: SqlClient, leagueId: string): Promise<string | null> {
  const { rows } = await db.query<{ name: string }>(
    'SELECT name FROM league.leagues WHERE id = $1',
    [leagueId],
  );
  return rows[0]?.name ?? null;
}

export interface RoomRoster {
  leagueId: string;
  seasonNo: number;
  phase: string;
  /** Lakh per team before any player is paid for this season. */
  seasonPurse: number;
  franchises: {
    franchiseId: number;
    isBot: boolean;
    players: { playerId: number; price: number }[];
  }[];
}

/** The latest season and each franchise's players under active contract. */
export async function roomRoster(db: SqlClient, leagueId: string): Promise<RoomRoster | null> {
  const season = (
    await db.query<{ season_no: number; status: string; purse: number }>(
      'SELECT season_no, status, purse FROM league.seasons WHERE league_id = $1 ORDER BY season_no DESC LIMIT 1',
      [leagueId],
    )
  ).rows[0];
  if (!season) return null;
  const seats = await db.query<{ franchise_id: number; is_bot: boolean }>(
    'SELECT franchise_id, owner_user_id IS NULL AS is_bot FROM league.league_franchises WHERE league_id = $1 ORDER BY franchise_id',
    [leagueId],
  );
  const contracts = await db.query<{ franchise_id: number; player_id: string; price: number }>(
    'SELECT franchise_id, player_id, price FROM league.contracts WHERE league_id = $1 AND to_season IS NULL',
    [leagueId],
  );
  return {
    leagueId,
    seasonNo: season.season_no,
    phase: season.status,
    seasonPurse: season.purse,
    franchises: seats.rows.map((s) => ({
      franchiseId: s.franchise_id,
      isBot: s.is_bot,
      players: contracts.rows
        .filter((c) => c.franchise_id === s.franchise_id)
        .map((c) => ({ playerId: Number(c.player_id), price: c.price })),
    })),
  };
}
