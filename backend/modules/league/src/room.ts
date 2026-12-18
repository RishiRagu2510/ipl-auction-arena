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
    /** fromSeason: the season the contract began (only this season's signings use its purse). */
    players: { playerId: number; price: number; source: string; fromSeason: number }[];
  }[];
}

/** What a franchise has left this season: the season purse less this season's signings. */
export function pursesLeft(roster: RoomRoster): Map<number, number> {
  return new Map(
    roster.franchises.map((f) => [
      f.franchiseId,
      roster.seasonPurse -
        f.players.filter((p) => p.fromSeason === roster.seasonNo).reduce((s, p) => s + p.price, 0),
    ]),
  );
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
  const contracts = await db.query<{
    franchise_id: number;
    player_id: string;
    price: number;
    source: string;
    from_season: number;
  }>(
    'SELECT franchise_id, player_id, price, source, from_season FROM league.contracts WHERE league_id = $1 AND to_season IS NULL',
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
        .map((c) => ({
          playerId: Number(c.player_id),
          price: c.price,
          source: c.source,
          fromSeason: c.from_season,
        })),
    })),
  };
}

export interface LeagueDetail {
  leagueId: string;
  name: string;
  roomCode: string;
  ownerId: string;
  seasonNo: number;
  phase: string;
  seasonKind: 'MEGA' | 'MINI';
  seasonId: string;
  bidTimerSeconds: number;
  lotGapSeconds: number;
  seats: { franchiseId: number; ownerUserId: string | null }[];
}

/** A league's lobby facts (never its password hash). */
export async function leagueDetail(db: SqlClient, leagueId: string): Promise<LeagueDetail | null> {
  const l = (
    await db.query<{
      name: string;
      room_code: string;
      owner_id: string;
      bid_timer_seconds: number;
      lot_gap_seconds: number;
      season_no: number;
      status: string;
      kind: 'MEGA' | 'MINI';
      season_id: string;
    }>(
      `SELECT l.name, l.room_code, l.owner_id, l.bid_timer_seconds, l.lot_gap_seconds, s.season_no, s.status, s.kind, s.id AS season_id
         FROM league.leagues l
         JOIN LATERAL (SELECT id, season_no, status, kind FROM league.seasons WHERE league_id = l.id ORDER BY season_no DESC LIMIT 1) s ON true
        WHERE l.id = $1`,
      [leagueId],
    )
  ).rows[0];
  if (!l) return null;
  const seats = await db.query<{ franchise_id: number; owner_user_id: string | null }>(
    'SELECT franchise_id, owner_user_id FROM league.league_franchises WHERE league_id = $1 ORDER BY franchise_id',
    [leagueId],
  );
  return {
    leagueId,
    name: l.name,
    roomCode: l.room_code,
    ownerId: l.owner_id,
    seasonNo: l.season_no,
    phase: l.status,
    seasonKind: l.kind,
    seasonId: l.season_id,
    bidTimerSeconds: l.bid_timer_seconds,
    lotGapSeconds: l.lot_gap_seconds,
    seats: seats.rows.map((r) => ({ franchiseId: r.franchise_id, ownerUserId: r.owner_user_id })),
  };
}
