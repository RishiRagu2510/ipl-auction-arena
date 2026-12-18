// The retention window's records (README "Retention window"; ROADMAP P2-02; docs/adr/0031).
// League tables only: the server works out defaults and bot picks with the catalog and the rules.
import { LeagueError } from './leagues';
import type { SqlClient } from './sql';

export interface RetentionSeason {
  seasonId: string;
  leagueId: string;
  seasonNo: number;
  kind: 'MEGA' | 'MINI';
  purse: number;
  deadline: number;
  closed: boolean;
  ruleset: Record<string, unknown>;
}

export async function retentionSeason(
  db: SqlClient,
  seasonId: string,
  lock = false,
): Promise<RetentionSeason | null> {
  const { rows } = await db.query<{
    id: string;
    league_id: string;
    season_no: number;
    kind: 'MEGA' | 'MINI';
    purse: number;
    status: string;
    retention_deadline: Date | null;
    retention_closed_at: Date | null;
    ruleset: Record<string, unknown>;
  }>(
    `SELECT id, league_id, season_no, kind, purse, status, retention_deadline, retention_closed_at, ruleset
       FROM league.seasons WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [seasonId],
  );
  const s = rows[0];
  if (!s?.retention_deadline) return null;
  return {
    seasonId: s.id,
    leagueId: s.league_id,
    seasonNo: s.season_no,
    kind: s.kind,
    purse: s.purse,
    deadline: s.retention_deadline.getTime(),
    closed: s.retention_closed_at !== null || s.status !== 'RETENTION',
    ruleset: s.ruleset,
  };
}

export interface SquadPlayer {
  playerId: number;
  lastPrice: number;
}

/** Each franchise's players under contract now (the squads carried into this window). */
export async function currentSquads(
  db: SqlClient,
  leagueId: string,
): Promise<Map<number, SquadPlayer[]>> {
  const { rows } = await db.query<{ franchise_id: number; player_id: string; price: number }>(
    `SELECT franchise_id, player_id, price FROM league.contracts
      WHERE league_id = $1 AND to_season IS NULL ORDER BY franchise_id, player_id`,
    [leagueId],
  );
  const out = new Map<number, SquadPlayer[]>();
  for (let f = 1; f <= 10; f++) out.set(f, []);
  for (const r of rows)
    out.get(r.franchise_id)?.push({ playerId: Number(r.player_id), lastPrice: r.price });
  return out;
}

/** Franchises with a human owner now: franchise id to user id. */
export async function humanOwners(db: SqlClient, leagueId: string): Promise<Map<number, string>> {
  const { rows } = await db.query<{ franchise_id: number; owner_user_id: string }>(
    'SELECT franchise_id, owner_user_id FROM league.league_franchises WHERE league_id = $1 AND owner_user_id IS NOT NULL',
    [leagueId],
  );
  return new Map(rows.map((r) => [r.franchise_id, r.owner_user_id]));
}

export interface StoredPicks {
  franchiseId: number;
  playerIds: number[];
  prices: number[];
  source: 'OWNER' | 'DEFAULT' | 'BOT';
}

export async function retentionPicks(db: SqlClient, seasonId: string): Promise<StoredPicks[]> {
  const { rows } = await db.query<{
    franchise_id: number;
    player_ids: string[];
    prices: number[];
    source: StoredPicks['source'];
  }>(
    'SELECT franchise_id, player_ids, prices, source FROM league.retention_picks WHERE season_id = $1 ORDER BY franchise_id',
    [seasonId],
  );
  return rows.map((r) => ({
    franchiseId: r.franchise_id,
    playerIds: r.player_ids.map(Number),
    prices: r.prices,
    source: r.source,
  }));
}

/** Saves (or replaces) one franchise's picks. */
export async function savePicks(
  db: SqlClient,
  seasonId: string,
  p: StoredPicks,
  userId: string | null,
): Promise<void> {
  await db.query(
    `INSERT INTO league.retention_picks (season_id, franchise_id, player_ids, prices, source, submitted_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (season_id, franchise_id) DO UPDATE SET player_ids = EXCLUDED.player_ids, prices = EXCLUDED.prices,
       source = EXCLUDED.source, submitted_by = EXCLUDED.submitted_by, submitted_at = now()`,
    [seasonId, p.franchiseId, p.playerIds, p.prices, p.source, userId],
  );
}

export async function markRetentionClosed(db: SqlClient, seasonId: string): Promise<void> {
  const { rows } = await db.query(
    `UPDATE league.seasons SET retention_closed_at = now()
      WHERE id = $1 AND status = 'RETENTION' AND retention_closed_at IS NULL RETURNING 1`,
    [seasonId],
  );
  if (!rows.length) throw new LeagueError('RETENTION_CLOSED');
}

/** Seasons whose window is past its deadline and not yet closed. */
export async function dueRetentions(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM league.seasons
      WHERE status = 'RETENTION' AND retention_closed_at IS NULL AND retention_deadline <= now()`,
  );
  return rows.map((r) => r.id);
}

/**
 * The picks take effect (P2-03; docs/adr/0032): every contract carried into the window ends with
 * the last season; each kept player starts a RETAINED contract this season at his retention
 * price (so the season purse pays for him). Released players go back to the pool (P2-05).
 */
export async function applyRetentions(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
  picks: StoredPicks[],
): Promise<void> {
  await db.query(
    'UPDATE league.contracts SET to_season = $2 WHERE league_id = $1 AND to_season IS NULL AND from_season < $3',
    [leagueId, seasonNo - 1, seasonNo],
  );
  for (const p of picks)
    for (const [i, playerId] of p.playerIds.entries())
      await db.query(
        `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
         VALUES ($1, $2, $3, $4, $5, 'RETAINED')`,
        [leagueId, p.franchiseId, playerId, seasonNo, p.prices[i]],
      );
}

/**
 * Players released going into season `seasonNo` (RTM, P2-04): their contract ended with the season
 * before and they were not kept. Each comes with the franchise that released him.
 */
export async function releasedPlayers(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
): Promise<{ playerId: number; franchiseId: number }[]> {
  const { rows } = await db.query<{ player_id: string; franchise_id: number }>(
    `SELECT DISTINCT ON (c.player_id) c.player_id, c.franchise_id FROM league.contracts c
      WHERE c.league_id = $1 AND c.to_season = $2 - 1
        AND NOT EXISTS (SELECT 1 FROM league.contracts n
                         WHERE n.league_id = c.league_id AND n.player_id = c.player_id AND n.from_season = $2)
      ORDER BY c.player_id, c.from_season DESC`,
    [leagueId, seasonNo],
  );
  return rows.map((r) => ({ playerId: Number(r.player_id), franchiseId: r.franchise_id }));
}
