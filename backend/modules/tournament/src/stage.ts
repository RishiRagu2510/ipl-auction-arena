// The league stage's matchdays in the database (ROADMAP P4-03; docs/adr/0043): the stage row,
// lineups, ready presses and results. The server decides when a step ends; this only stores.
import type { SqlClient } from './sql';

export type StageStatus = 'RUNNING' | 'PAUSED' | 'DONE';
export type StageStep = 'LINEUPS' | 'READY';
export type LineupSource = 'OWNER' | 'LAST' | 'AI';

export interface Stage {
  tournamentId: string;
  status: StageStatus;
  matchday: number;
  step: StageStep | null;
  /** Epoch ms; null unless running. */
  deadline: number | null;
  remainingMs: number | null;
  baseRatesVersion: string;
  ratingsVersion: string;
  lineupMs: number;
  readyMs: number;
}

export interface StoredLineup {
  franchiseId: number;
  battingOrder: number[];
  substitutes: number[];
  captainId: number;
  keeperId: number;
  source: LineupSource;
}

/** The season's tournament id (locked for update when asked), or null. */
export async function tournamentOf(
  db: SqlClient,
  seasonId: string,
  lock = false,
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM tournament.tournaments WHERE season_id = $1${lock ? ' FOR UPDATE' : ''}`,
    [seasonId],
  );
  return rows[0]?.id ?? null;
}

export async function stageOf(db: SqlClient, tournamentId: string): Promise<Stage | null> {
  const { rows } = await db.query<{
    status: StageStatus;
    matchday: number;
    step: StageStep | null;
    deadline: Date | null;
    remaining_ms: number | null;
    base_rates_version: string;
    ratings_version: string;
    lineup_ms: number;
    ready_ms: number;
  }>(
    `SELECT status, matchday, step, deadline, remaining_ms, base_rates_version, ratings_version,
            lineup_ms, ready_ms
       FROM tournament.stage WHERE tournament_id = $1`,
    [tournamentId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    tournamentId,
    status: r.status,
    matchday: r.matchday,
    step: r.step,
    deadline: r.deadline ? r.deadline.getTime() : null,
    remainingMs: r.remaining_ms,
    baseRatesVersion: r.base_rates_version,
    ratingsVersion: r.ratings_version,
    lineupMs: r.lineup_ms,
    readyMs: r.ready_ms,
  };
}

/** Starts the stage at matchday 1; false if it had started already. */
export async function startStage(
  db: SqlClient,
  s: Pick<
    Stage,
    'tournamentId' | 'baseRatesVersion' | 'ratingsVersion' | 'lineupMs' | 'readyMs'
  > & {
    deadline: number;
  },
): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO tournament.stage (tournament_id, status, matchday, step, deadline, base_rates_version,
                                   ratings_version, lineup_ms, ready_ms)
     VALUES ($1, 'RUNNING', 1, 'LINEUPS', to_timestamp($2 / 1000.0), $3, $4, $5, $6)
     ON CONFLICT (tournament_id) DO NOTHING RETURNING tournament_id`,
    [s.tournamentId, s.deadline, s.baseRatesVersion, s.ratingsVersion, s.lineupMs, s.readyMs],
  );
  return rows.length === 1;
}

export async function setStage(
  db: SqlClient,
  tournamentId: string,
  s: Pick<Stage, 'status' | 'matchday' | 'step' | 'deadline' | 'remainingMs'>,
): Promise<void> {
  await db.query(
    `UPDATE tournament.stage
        SET status = $2, matchday = $3, step = $4,
            deadline = CASE WHEN $5::bigint IS NULL THEN NULL ELSE to_timestamp($5::bigint / 1000.0) END,
            remaining_ms = $6
      WHERE tournament_id = $1`,
    [tournamentId, s.status, s.matchday, s.step, s.deadline, s.remainingMs],
  );
}

/** Running stages whose step has ended: the season ids. */
export async function dueStages(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ season_id: string }>(
    `SELECT t.season_id FROM tournament.stage s JOIN tournament.tournaments t ON t.id = s.tournament_id
      WHERE s.status = 'RUNNING' AND s.deadline <= now()`,
  );
  return rows.map((r) => r.season_id);
}

export async function saveLineup(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
  l: StoredLineup,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.lineups
       (tournament_id, matchday, franchise_id, batting_order, substitutes, captain_id, keeper_id, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tournament_id, matchday, franchise_id) DO UPDATE
       SET batting_order = EXCLUDED.batting_order, substitutes = EXCLUDED.substitutes,
           captain_id = EXCLUDED.captain_id, keeper_id = EXCLUDED.keeper_id,
           source = EXCLUDED.source, submitted_at = now()`,
    [
      tournamentId,
      matchday,
      l.franchiseId,
      l.battingOrder,
      l.substitutes,
      l.captainId,
      l.keeperId,
      l.source,
    ],
  );
}

type LineupRow = {
  franchise_id: number;
  batting_order: string[];
  substitutes: string[];
  captain_id: string;
  keeper_id: string;
  source: LineupSource;
};
const lineupOf = (r: LineupRow): StoredLineup => ({
  franchiseId: r.franchise_id,
  battingOrder: r.batting_order.map(Number),
  substitutes: r.substitutes.map(Number),
  captainId: Number(r.captain_id),
  keeperId: Number(r.keeper_id),
  source: r.source,
});
const LINEUP_COLUMNS = 'franchise_id, batting_order, substitutes, captain_id, keeper_id, source';

/** A matchday's lineups by franchise. */
export async function matchdayLineups(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
): Promise<Map<number, StoredLineup>> {
  const { rows } = await db.query<LineupRow>(
    `SELECT ${LINEUP_COLUMNS} FROM tournament.lineups WHERE tournament_id = $1 AND matchday = $2`,
    [tournamentId, matchday],
  );
  return new Map(rows.map((r) => [r.franchise_id, lineupOf(r)]));
}

/** The franchise's latest lineup its owner submitted before this matchday, if any. */
export async function lastOwnerLineup(
  db: SqlClient,
  tournamentId: string,
  franchiseId: number,
  beforeMatchday: number,
): Promise<StoredLineup | null> {
  const { rows } = await db.query<LineupRow>(
    `SELECT ${LINEUP_COLUMNS} FROM tournament.lineups
      WHERE tournament_id = $1 AND franchise_id = $2 AND matchday < $3 AND source = 'OWNER'
      ORDER BY matchday DESC LIMIT 1`,
    [tournamentId, franchiseId, beforeMatchday],
  );
  return rows[0] ? lineupOf(rows[0]) : null;
}

export async function markReady(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
  franchiseId: number,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.ready (tournament_id, matchday, franchise_id) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [tournamentId, matchday, franchiseId],
  );
}

export async function readyFranchises(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
): Promise<Set<number>> {
  const { rows } = await db.query<{ franchise_id: number }>(
    'SELECT franchise_id FROM tournament.ready WHERE tournament_id = $1 AND matchday = $2',
    [tournamentId, matchday],
  );
  return new Set(rows.map((r) => r.franchise_id));
}

export interface NewResult {
  matchNo: number;
  seed: number;
  engineVersion: string;
  winner: number | null;
  homeCovered: boolean;
  awayCovered: boolean;
  summary: object;
  card: object;
}

/** Stores a played match and marks its fixture; false if it was stored already. */
export async function saveResult(
  db: SqlClient,
  tournamentId: string,
  r: NewResult,
): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO tournament.results
       (tournament_id, match_no, seed, engine_version, winner, home_covered, away_covered, summary, card)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT DO NOTHING RETURNING match_no`,
    [
      tournamentId,
      r.matchNo,
      r.seed,
      r.engineVersion,
      r.winner,
      r.homeCovered,
      r.awayCovered,
      JSON.stringify(r.summary),
      JSON.stringify(r.card),
    ],
  );
  if (!rows.length) return false;
  await db.query(
    `UPDATE tournament.fixtures SET status = $3 WHERE tournament_id = $1 AND match_no = $2`,
    [tournamentId, r.matchNo, r.winner === null ? 'NO_RESULT' : 'PLAYED'],
  );
  return true;
}

/** The stored summaries, in match order. */
export async function resultSummaries<T>(db: SqlClient, tournamentId: string): Promise<T[]> {
  const { rows } = await db.query<{ summary: T }>(
    'SELECT summary FROM tournament.results WHERE tournament_id = $1 ORDER BY match_no',
    [tournamentId],
  );
  return rows.map((r) => r.summary);
}

/** One match's full scorecard, or null. */
export async function matchCard<T>(
  db: SqlClient,
  tournamentId: string,
  matchNo: number,
): Promise<{ seed: number; engineVersion: string; card: T } | null> {
  const { rows } = await db.query<{ seed: string; engine_version: string; card: T }>(
    'SELECT seed, engine_version, card FROM tournament.results WHERE tournament_id = $1 AND match_no = $2',
    [tournamentId, matchNo],
  );
  const r = rows[0];
  return r ? { seed: Number(r.seed), engineVersion: r.engine_version, card: r.card } : null;
}
