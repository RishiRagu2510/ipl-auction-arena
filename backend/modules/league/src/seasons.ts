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

/** A season's move in the tournament (P4-04): LEAGUE_STAGE to PLAYOFFS, PLAYOFFS to COMPLETE. */
export async function moveSeason(
  db: SqlClient,
  seasonId: string,
  from: 'LEAGUE_STAGE' | 'PLAYOFFS',
  to: 'PLAYOFFS' | 'COMPLETE',
): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE league.seasons SET status = $3${to === 'COMPLETE' ? ', completed_at = now()' : ''}
      WHERE id = $1 AND status = $2 RETURNING id`,
    [seasonId, from, to],
  );
  return rows.length === 1;
}

export interface Award {
  award: 'CHAMPION' | 'RUNNER_UP' | 'ORANGE_CAP' | 'PURPLE_CAP' | 'MOST_SIXES' | 'MVP';
  franchiseId: number;
  /** null for the champion and runner-up. */
  playerId: number | null;
  /** Runs, wickets, sixes or MVP points; null for the champion and runner-up. */
  value: number | null;
}

/**
 * COMPLETE to ARCHIVED (P4-04; owner decision 19 December 2026: archive at once) with the awards
 * (P4-06): champion, runner-up and every holder of a cap, Most Sixes and MVP. False if the season
 * was not COMPLETE.
 */
export async function archiveSeason(
  db: SqlClient,
  seasonId: string,
  awards: Award[],
): Promise<boolean> {
  const { rows } = await db.query(
    // statsAsOf (README "Frozen per season", P5-01): the season's Arena record is fixed from here.
    `UPDATE league.seasons SET status = 'ARCHIVED',
            ruleset = ruleset || jsonb_build_object('statsAsOf', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      WHERE id = $1 AND status = 'COMPLETE' RETURNING id`,
    [seasonId],
  );
  if (!rows.length) return false;
  for (const a of awards)
    await db.query(
      `INSERT INTO league.season_awards (season_id, award, franchise_id, player_id, value)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [seasonId, a.award, a.franchiseId, a.playerId, a.value],
    );
  return true;
}

/** The season's awards, in a fixed order (team awards first). */
export async function seasonAwards(db: SqlClient, seasonId: string): Promise<Award[]> {
  const { rows } = await db.query<{
    award: Award['award'];
    franchise_id: number;
    player_id: string | null;
    value: string | null;
  }>(
    `SELECT award, franchise_id, player_id, value FROM league.season_awards WHERE season_id = $1
      ORDER BY array_position(ARRAY['CHAMPION','RUNNER_UP','ORANGE_CAP','PURPLE_CAP','MOST_SIXES','MVP'], award), player_id`,
    [seasonId],
  );
  return rows.map((r) => ({
    award: r.award,
    franchiseId: r.franchise_id,
    playerId: r.player_id === null ? null : Number(r.player_id),
    value: r.value === null ? null : Number(r.value),
  }));
}

/** A season's archive file (P4-06), if written. */
export async function seasonArchive(
  db: SqlClient,
  seasonId: string,
): Promise<{ objectKey: string; bytes: number; sha256: string; engineVersion: string } | null> {
  const { rows } = await db.query<{
    object_key: string;
    bytes: number;
    sha256: string;
    engine_version: string;
  }>(
    'SELECT object_key, bytes, sha256, engine_version FROM league.season_archives WHERE season_id = $1',
    [seasonId],
  );
  const r = rows[0];
  return r
    ? { objectKey: r.object_key, bytes: r.bytes, sha256: r.sha256, engineVersion: r.engine_version }
    : null;
}

export async function saveSeasonArchive(
  db: SqlClient,
  seasonId: string,
  a: { objectKey: string; bytes: number; sha256: string; engineVersion: string },
): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO league.season_archives (season_id, object_key, engine_version, bytes, sha256)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING season_id`,
    [seasonId, a.objectKey, a.engineVersion, a.bytes, a.sha256],
  );
  return rows.length === 1;
}

/** Seasons waiting at COMPLETE (the archive job's sweep). */
export async function completeSeasons(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM league.seasons WHERE status = 'COMPLETE'`,
  );
  return rows.map((r) => r.id);
}

/** The season's champion and runner-up, once archived. */
export async function seasonPlaces(
  db: SqlClient,
  seasonId: string,
): Promise<{ champion: number | null; runnerUp: number | null }> {
  const { rows } = await db.query<{ award: string; franchise_id: number }>(
    `SELECT award, franchise_id FROM league.season_awards WHERE season_id = $1 AND award IN ('CHAMPION', 'RUNNER_UP')`,
    [seasonId],
  );
  return {
    champion: rows.find((r) => r.award === 'CHAMPION')?.franchise_id ?? null,
    runnerUp: rows.find((r) => r.award === 'RUNNER_UP')?.franchise_id ?? null,
  };
}
