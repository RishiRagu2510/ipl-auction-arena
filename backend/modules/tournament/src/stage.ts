// The league stage's matchdays in the database (ROADMAP P4-03; docs/adr/0043): the stage row,
// lineups, ready presses and results. The server decides when a step ends; this only stores.
import type { SqlClient } from './sql';

export type StageStatus = 'RUNNING' | 'PAUSED' | 'DONE';
export type StageStep = 'LINEUPS' | 'READY' | 'PLAYING';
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
  /** A tactical match's call window (P4-05). */
  callMs: number;
  /** Playoff seeds #1 to #4, once the league stage is over. */
  seeds: [number, number, number, number] | null;
}

export type FixtureStage = 'LEAGUE' | 'Q1' | 'ELIM' | 'Q2' | 'FINAL';
/** Any fixture of the season, league or playoff. */
export interface MatchFixture {
  matchNo: number;
  matchday: number;
  stage: FixtureStage;
  table: 'A' | 'B' | null;
  home: number;
  away: number;
  status: 'SCHEDULED' | 'PLAYED' | 'NO_RESULT';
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
    seeds: number[] | null;
    call_ms: number;
  }>(
    `SELECT status, matchday, step, deadline, remaining_ms, base_rates_version, ratings_version,
            lineup_ms, ready_ms, seeds, call_ms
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
    callMs: r.call_ms,
    seeds: r.seeds ? (r.seeds as [number, number, number, number]) : null,
  };
}

export async function setSeeds(
  db: SqlClient,
  tournamentId: string,
  seeds: [number, number, number, number],
): Promise<void> {
  await db.query('UPDATE tournament.stage SET seeds = $2 WHERE tournament_id = $1', [
    tournamentId,
    seeds,
  ]);
}

/** Every fixture of the tournament, league and playoffs, in match order. */
export async function allFixtures(db: SqlClient, tournamentId: string): Promise<MatchFixture[]> {
  const { rows } = await db.query<{
    match_no: number;
    matchday: number;
    stage: FixtureStage;
    tbl: 'A' | 'B' | null;
    home: number;
    away: number;
    status: MatchFixture['status'];
  }>(
    `SELECT match_no, matchday, stage, tbl, home, away, status FROM tournament.fixtures
      WHERE tournament_id = $1 ORDER BY match_no`,
    [tournamentId],
  );
  return rows.map((r) => ({
    matchNo: r.match_no,
    matchday: r.matchday,
    stage: r.stage,
    table: r.tbl,
    home: r.home,
    away: r.away,
    status: r.status,
  }));
}

/** Adds a playoff fixture once its teams are known; safe to repeat (one row per playoff). */
export async function addPlayoffFixture(
  db: SqlClient,
  tournamentId: string,
  f: Pick<MatchFixture, 'matchNo' | 'matchday' | 'stage' | 'home' | 'away'>,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.fixtures (tournament_id, match_no, matchday, round, tbl, home, away, stage)
     VALUES ($1, $2, $3, $3, NULL, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [tournamentId, f.matchNo, f.matchday, f.home, f.away, f.stage],
  );
}

/** Starts the stage at matchday 1; false if it had started already. */
export async function startStage(
  db: SqlClient,
  s: Pick<
    Stage,
    'tournamentId' | 'baseRatesVersion' | 'ratingsVersion' | 'lineupMs' | 'readyMs' | 'callMs'
  > & {
    deadline: number;
  },
): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO tournament.stage (tournament_id, status, matchday, step, deadline, base_rates_version,
                                   ratings_version, lineup_ms, ready_ms, call_ms)
     VALUES ($1, 'RUNNING', 1, 'LINEUPS', to_timestamp($2 / 1000.0), $3, $4, $5, $6, $7)
     ON CONFLICT (tournament_id) DO NOTHING RETURNING tournament_id`,
    [
      s.tournamentId,
      s.deadline,
      s.baseRatesVersion,
      s.ratingsVersion,
      s.lineupMs,
      s.readyMs,
      s.callMs,
    ],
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
  mode: 'QUICK' | 'TACTICAL' | 'THREED' = 'QUICK',
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.ready (tournament_id, matchday, franchise_id, mode) VALUES ($1, $2, $3, $4)
     ON CONFLICT (tournament_id, matchday, franchise_id) DO UPDATE SET mode = EXCLUDED.mode`,
    [tournamentId, matchday, franchiseId, mode],
  );
}

/** Owners who chose to play their match themselves on this matchday (P4-05), as hand cricket or in 3D. */
export async function tacticalFranchises(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
): Promise<Set<number>> {
  const { rows } = await db.query<{ franchise_id: number }>(
    `SELECT franchise_id FROM tournament.ready WHERE tournament_id = $1 AND matchday = $2 AND mode <> 'QUICK'`,
    [tournamentId, matchday],
  );
  return new Set(rows.map((r) => r.franchise_id));
}

/** A match played over by over (P4-05). Calls are stored as the engine takes them. */
export interface LiveMatch {
  matchNo: number;
  tactical: number[];
  status: 'LIVE' | 'DONE';
  window: {
    innings: 1 | 2;
    over: number;
    batting: number;
    fielding: number;
    deadline: number;
  } | null;
  confirmed: number[];
  calls: Array<Record<string, unknown> & { innings: 1 | 2; over: number; franchiseId: number }>;
}

type LiveRow = {
  match_no: number;
  tactical: number[];
  status: 'LIVE' | 'DONE';
  innings: 1 | 2 | null;
  over: number | null;
  batting: number | null;
  fielding: number | null;
  deadline: Date | null;
  confirmed: number[];
  calls: LiveMatch['calls'];
};
const liveOf = (r: LiveRow): LiveMatch => ({
  matchNo: r.match_no,
  tactical: r.tactical,
  status: r.status,
  window:
    r.status === 'LIVE' && r.innings !== null && r.over !== null && r.deadline
      ? {
          innings: r.innings,
          over: r.over,
          batting: r.batting as number,
          fielding: r.fielding as number,
          deadline: r.deadline.getTime(),
        }
      : null,
  confirmed: r.confirmed,
  calls: r.calls,
});

export async function liveMatches(db: SqlClient, tournamentId: string): Promise<LiveMatch[]> {
  const { rows } = await db.query<LiveRow>(
    `SELECT match_no, tactical, status, innings, over, batting, fielding, deadline, confirmed, calls
       FROM tournament.live WHERE tournament_id = $1 ORDER BY match_no`,
    [tournamentId],
  );
  return rows.map(liveOf);
}

/** Creates or updates a live match's row. */
export async function saveLive(db: SqlClient, tournamentId: string, m: LiveMatch): Promise<void> {
  await db.query(
    `INSERT INTO tournament.live
       (tournament_id, match_no, tactical, status, innings, over, batting, fielding, deadline, confirmed, calls)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             CASE WHEN $9::bigint IS NULL THEN NULL ELSE to_timestamp($9::bigint / 1000.0) END, $10, $11)
     ON CONFLICT (tournament_id, match_no) DO UPDATE SET
       status = EXCLUDED.status, innings = EXCLUDED.innings, over = EXCLUDED.over,
       batting = EXCLUDED.batting, fielding = EXCLUDED.fielding, deadline = EXCLUDED.deadline,
       confirmed = EXCLUDED.confirmed, calls = EXCLUDED.calls`,
    [
      tournamentId,
      m.matchNo,
      m.tactical,
      m.status,
      m.window?.innings ?? null,
      m.window?.over ?? null,
      m.window?.batting ?? null,
      m.window?.fielding ?? null,
      m.window?.deadline ?? null,
      m.confirmed,
      JSON.stringify(m.calls),
    ],
  );
}

/** Seasons with a live window past its deadline (the sweep). */
export async function dueLive(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ season_id: string }>(
    `SELECT DISTINCT t.season_id FROM tournament.live l JOIN tournament.tournaments t ON t.id = l.tournament_id
      WHERE l.status = 'LIVE' AND l.deadline <= now()`,
  );
  return rows.map((r) => r.season_id);
}

/** A star of one side: why, and his one bonus in this match. */
export interface HandStarRow {
  playerId: number;
  franchiseId: number;
  kind: 'PRICE' | 'FORM';
  bonus: 'BAT' | 'BOWL' | 'BOTH';
}

export interface HandMatch {
  matchNo: number;
  humans: number[];
  status: 'TOSS_CALL' | 'TOSS_CHOICE' | 'PLAYING' | 'DONE';
  caller: number;
  call: 'HEADS' | 'TAILS' | null;
  coin: 'HEADS' | 'TAILS' | null;
  tossWinner: number | null;
  choseTo: 'BAT' | 'BOWL' | null;
  /** Each ball's numbers, and the owners who sent none (missed). */
  balls: Array<{
    bat: number | null;
    bowl: number | null;
    missed?: number[];
    danger?: boolean;
  }>;
  bowlers: Array<{ innings: 1 | 2; over: number; bowler: number }>;
  /** The owners' changes to their sides, in the order made (the engine's HandChange). */
  changes: Array<{
    ball: number;
    franchiseId: number;
    order?: number[];
    impact?: { in: number; out: number };
  }>;
  /** The numbers sent for the ball being played, by franchise; `danger`: 1 for a danger ball. */
  pending: Record<string, number>;
  /** Both sides' stars, fixed when the match begins. */
  stars: HandStarRow[];
  deadline: number | null;
  remainingMs: number | null;
}

type HandRow = {
  match_no: number;
  humans: number[];
  status: HandMatch['status'];
  caller: number;
  call: HandMatch['call'];
  coin: HandMatch['coin'];
  toss_winner: number | null;
  chose_to: HandMatch['choseTo'];
  balls: HandMatch['balls'];
  bowlers: HandMatch['bowlers'];
  changes: HandMatch['changes'];
  stars: HandMatch['stars'];
  pending: HandMatch['pending'];
  deadline: Date | null;
  remaining_ms: number | null;
};

const handOf = (r: HandRow): HandMatch => ({
  matchNo: r.match_no,
  humans: r.humans,
  status: r.status,
  caller: r.caller,
  call: r.call,
  coin: r.coin,
  tossWinner: r.toss_winner,
  choseTo: r.chose_to,
  balls: r.balls,
  bowlers: r.bowlers,
  changes: r.changes,
  stars: r.stars,
  pending: r.pending,
  deadline: r.deadline ? r.deadline.getTime() : null,
  remainingMs: r.remaining_ms,
});

export async function handMatches(db: SqlClient, tournamentId: string): Promise<HandMatch[]> {
  const { rows } = await db.query<HandRow>(
    `SELECT match_no, humans, status, caller, call, coin, toss_winner, chose_to,
            balls, bowlers, changes, stars, pending, deadline, remaining_ms
       FROM tournament.hand WHERE tournament_id = $1 ORDER BY match_no`,
    [tournamentId],
  );
  return rows.map(handOf);
}

export async function handMatch(
  db: SqlClient,
  tournamentId: string,
  matchNo: number,
  lock = false,
): Promise<HandMatch | null> {
  const { rows } = await db.query<HandRow>(
    `SELECT match_no, humans, status, caller, call, coin, toss_winner, chose_to,
            balls, bowlers, changes, stars, pending, deadline, remaining_ms
       FROM tournament.hand WHERE tournament_id = $1 AND match_no = $2${lock ? ' FOR UPDATE' : ''}`,
    [tournamentId, matchNo],
  );
  return rows[0] ? handOf(rows[0]) : null;
}

/** A new hand cricket match, unless another request has just made it. */
export async function createHand(
  db: SqlClient,
  tournamentId: string,
  m: Pick<HandMatch, 'matchNo' | 'humans' | 'caller' | 'deadline' | 'stars'>,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.hand (tournament_id, match_no, humans, status, caller, deadline, stars)
     VALUES ($1, $2, $3, 'TOSS_CALL', $4, $5, $6) ON CONFLICT (tournament_id, match_no) DO NOTHING`,
    [
      tournamentId,
      m.matchNo,
      m.humans,
      m.caller,
      m.deadline ? new Date(m.deadline) : null,
      JSON.stringify(m.stars),
    ],
  );
}

export async function saveHand(db: SqlClient, tournamentId: string, m: HandMatch): Promise<void> {
  await db.query(
    `INSERT INTO tournament.hand
       (tournament_id, match_no, humans, status, caller, call, coin, toss_winner, chose_to,
        balls, bowlers, pending, deadline, remaining_ms, changes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             CASE WHEN $13::bigint IS NULL THEN NULL ELSE to_timestamp($13::bigint / 1000.0) END, $14, $15)
     ON CONFLICT (tournament_id, match_no) DO UPDATE SET
       status = EXCLUDED.status, call = EXCLUDED.call, coin = EXCLUDED.coin,
       toss_winner = EXCLUDED.toss_winner, chose_to = EXCLUDED.chose_to,
       balls = EXCLUDED.balls, bowlers = EXCLUDED.bowlers, pending = EXCLUDED.pending,
       deadline = EXCLUDED.deadline, remaining_ms = EXCLUDED.remaining_ms,
       changes = EXCLUDED.changes`,
    [
      tournamentId,
      m.matchNo,
      m.humans,
      m.status,
      m.caller,
      m.call,
      m.coin,
      m.tossWinner,
      m.choseTo,
      JSON.stringify(m.balls),
      JSON.stringify(m.bowlers),
      JSON.stringify(m.pending),
      m.deadline,
      m.remainingMs,
      JSON.stringify(m.changes),
    ],
  );
}

/** The matches go on after a pause: every open step gets this much time again. */
export async function resumeHands(
  db: SqlClient,
  tournamentId: string,
  deadline: number,
): Promise<void> {
  await db.query(
    `UPDATE tournament.hand SET deadline = $2
      WHERE tournament_id = $1 AND status <> 'DONE' AND deadline IS NOT NULL`,
    [tournamentId, new Date(deadline)],
  );
}

export async function dueHand(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ season_id: string }>(
    `SELECT DISTINCT t.season_id FROM tournament.hand h
       JOIN tournament.tournaments t ON t.id = h.tournament_id
       WHERE h.status <> 'DONE' AND h.deadline IS NOT NULL AND h.deadline <= now()`,
  );
  return rows.map((r) => r.season_id);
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

export interface StoredPlayerLine {
  playerId: number;
  franchiseId: number;
  batted: boolean;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
  dots: number;
}

export async function savePlayerLines(
  db: SqlClient,
  tournamentId: string,
  matchNo: number,
  lines: StoredPlayerLine[],
): Promise<void> {
  if (!lines.length) return;
  const col = <K extends keyof StoredPlayerLine>(k: K) => lines.map((l) => l[k]);
  await db.query(
    `INSERT INTO tournament.player_lines
       (tournament_id, match_no, player_id, franchise_id, batted, runs, balls, fours, sixes, out,
        balls_bowled, runs_conceded, wickets, dots)
     SELECT $1, $2, x.*
       FROM unnest($3::bigint[], $4::smallint[], $5::boolean[], $6::int[], $7::int[], $8::int[],
                   $9::int[], $10::boolean[], $11::int[], $12::int[], $13::int[], $14::int[])
         AS x(player_id, franchise_id, batted, runs, balls, fours, sixes, out, balls_bowled, runs_conceded, wickets, dots)
     ON CONFLICT DO NOTHING`,
    [
      tournamentId,
      matchNo,
      col('playerId'),
      col('franchiseId'),
      col('batted'),
      col('runs'),
      col('balls'),
      col('fours'),
      col('sixes'),
      col('out'),
      col('ballsBowled'),
      col('runsConceded'),
      col('wickets'),
      col('dots'),
    ],
  );
}

/** Each player's season totals so far (league and playoffs; never Super Overs). */
export async function playerTotals(
  db: SqlClient,
  tournamentId: string,
): Promise<
  Array<{
    playerId: number;
    franchiseId: number;
    innings: number;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    ballsBowled: number;
    runsConceded: number;
    wickets: number;
    dots: number;
  }>
> {
  const { rows } = await db.query<{
    player_id: string;
    franchise_id: number;
    innings: string;
    runs: string;
    balls: string;
    fours: string;
    sixes: string;
    balls_bowled: string;
    runs_conceded: string;
    wickets: string;
    dots: string;
  }>(
    `SELECT player_id, min(franchise_id) AS franchise_id, count(*) FILTER (WHERE batted) AS innings,
            sum(runs) AS runs, sum(balls) AS balls, sum(fours) AS fours, sum(sixes) AS sixes,
            sum(balls_bowled) AS balls_bowled, sum(runs_conceded) AS runs_conceded, sum(wickets) AS wickets,
            sum(dots) AS dots
       FROM tournament.player_lines WHERE tournament_id = $1 GROUP BY player_id`,
    [tournamentId],
  );
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    franchiseId: r.franchise_id,
    innings: Number(r.innings),
    runs: Number(r.runs),
    balls: Number(r.balls),
    fours: Number(r.fours),
    sixes: Number(r.sixes),
    ballsBowled: Number(r.balls_bowled),
    runsConceded: Number(r.runs_conceded),
    wickets: Number(r.wickets),
    dots: Number(r.dots),
  }));
}

export interface BigLine {
  matchNo: number;
  playerId: number;
  franchiseId: number;
  runs: number;
  balls: number;
  out: boolean;
  wickets: number;
  runsConceded: number;
}

/** Every score of 50 or more and every 5 wickets or more this season, in match order. */
export async function bigLines(db: SqlClient, tournamentId: string): Promise<BigLine[]> {
  const { rows } = await db.query<{
    match_no: number;
    player_id: string;
    franchise_id: number;
    runs: number;
    balls: number;
    out: boolean;
    wickets: number;
    runs_conceded: number;
  }>(
    `SELECT match_no, player_id, franchise_id, runs, balls, out, wickets, runs_conceded
       FROM tournament.player_lines
      WHERE tournament_id = $1 AND (runs >= 50 OR wickets >= 5) ORDER BY match_no, player_id`,
    [tournamentId],
  );
  return rows.map((r) => ({
    matchNo: r.match_no,
    playerId: Number(r.player_id),
    franchiseId: r.franchise_id,
    runs: r.runs,
    balls: r.balls,
    out: r.out,
    wickets: r.wickets,
    runsConceded: r.runs_conceded,
  }));
}

/** The full scorecards of these matches that are still in the database. */
export async function matchCards<T>(
  db: SqlClient,
  tournamentId: string,
  matchNos: readonly number[],
): Promise<{ matchNo: number; card: T }[]> {
  const { rows } = await db.query<{ match_no: number; card: T }>(
    `SELECT match_no, card FROM tournament.results
      WHERE tournament_id = $1 AND match_no = ANY($2::int[]) AND card IS NOT NULL`,
    [tournamentId, [...matchNos]],
  );
  return rows.map((r) => ({ matchNo: r.match_no, card: r.card }));
}

/** The stored summaries, in match order. */
export async function resultSummaries<T>(db: SqlClient, tournamentId: string): Promise<T[]> {
  const { rows } = await db.query<{ summary: T }>(
    'SELECT summary FROM tournament.results WHERE tournament_id = $1 ORDER BY match_no',
    [tournamentId],
  );
  return rows.map((r) => r.summary);
}

/** Seasons whose matches still hold their ball-by-ball in the database (the archive sweep). */
export async function seasonsWithCards(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ season_id: string }>(
    `SELECT DISTINCT t.season_id FROM tournament.results r JOIN tournament.tournaments t ON t.id = r.tournament_id
      WHERE r.card IS NOT NULL`,
  );
  return rows.map((r) => r.season_id);
}

/** What goes into a season's archive file: every match with its full scorecard, and the calls. */
export async function archiveContent(
  db: SqlClient,
  tournamentId: string,
): Promise<{
  matches: Array<{
    matchNo: number;
    seed: number;
    engineVersion: string;
    summary: unknown;
    card: unknown;
  }>;
  calls: Array<{ matchNo: number; calls: unknown }>;
}> {
  const results = await db.query<{
    match_no: number;
    seed: string;
    engine_version: string;
    summary: unknown;
    card: unknown;
  }>(
    `SELECT match_no, seed, engine_version, summary, card FROM tournament.results
      WHERE tournament_id = $1 ORDER BY match_no`,
    [tournamentId],
  );
  const live = await db.query<{ match_no: number; calls: unknown }>(
    'SELECT match_no, calls FROM tournament.live WHERE tournament_id = $1 ORDER BY match_no',
    [tournamentId],
  );
  return {
    matches: results.rows.map((r) => ({
      matchNo: r.match_no,
      seed: Number(r.seed),
      engineVersion: r.engine_version,
      summary: r.summary,
      card: r.card,
    })),
    calls: live.rows.map((r) => ({ matchNo: r.match_no, calls: r.calls })),
  };
}

/** After the archive file is written and checked: the ball-by-ball leaves the database. */
export async function dropCards(db: SqlClient, tournamentId: string): Promise<void> {
  await db.query('UPDATE tournament.results SET card = NULL WHERE tournament_id = $1', [
    tournamentId,
  ]);
  await db.query(`UPDATE tournament.live SET calls = '[]' WHERE tournament_id = $1`, [
    tournamentId,
  ]);
}

/** One match's full scorecard, or null (none, or archived: card null). */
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
  return r?.card ? { seed: Number(r.seed), engineVersion: r.engine_version, card: r.card } : null;
}

/** One player's figures in one match. */
export interface RecentLine {
  playerId: number;
  batted: boolean;
  runs: number;
  balls: number;
  out: boolean;
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
}

/** These players' latest matches over these seasons, at most `each` a player, the newest first. */
export async function recentLines(
  db: SqlClient,
  seasonIds: readonly string[],
  playerIds: readonly number[],
  each: number,
): Promise<RecentLine[]> {
  const { rows } = await db.query<{
    player_id: string;
    batted: boolean;
    runs: number;
    balls: number;
    out: boolean;
    balls_bowled: number;
    runs_conceded: number;
    wickets: number;
  }>(
    `SELECT player_id, batted, runs, balls, out, balls_bowled, runs_conceded, wickets
       FROM (SELECT l.*, row_number() OVER (PARTITION BY l.player_id
                                            ORDER BY r.played_at DESC, l.match_no DESC) AS n
               FROM tournament.tournaments t
               JOIN tournament.player_lines l ON l.tournament_id = t.id
               JOIN tournament.results r ON r.tournament_id = t.id AND r.match_no = l.match_no
              WHERE t.season_id = ANY($1::uuid[]) AND l.player_id = ANY($2::bigint[])) x
      WHERE n <= $3 ORDER BY player_id, n`,
    [[...seasonIds], [...playerIds], each],
  );
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    batted: r.batted,
    runs: r.runs,
    balls: r.balls,
    out: r.out,
    ballsBowled: r.balls_bowled,
    runsConceded: r.runs_conceded,
    wickets: r.wickets,
  }));
}

/** Every match between two teams over these seasons, the latest first, whoever played it. */
export async function matchesBetween(
  db: SqlClient,
  seasonIds: readonly string[],
  a: number,
  b: number,
): Promise<{ home: number; away: number; winner: number | null }[]> {
  const { rows } = await db.query<{ home: number; away: number; winner: number | null }>(
    `SELECT f.home, f.away, r.winner
       FROM tournament.tournaments t
       JOIN tournament.fixtures f ON f.tournament_id = t.id
       JOIN tournament.results r ON r.tournament_id = t.id AND r.match_no = f.match_no
      WHERE t.season_id = ANY($1::uuid[])
        AND ((f.home = $2 AND f.away = $3) OR (f.home = $3 AND f.away = $2))
      ORDER BY r.played_at DESC, f.match_no DESC`,
    [[...seasonIds], a, b],
  );
  return rows;
}

/**
 * Every match of these seasons that both owners took part in, latest first: both pressed Ready, so
 * neither side was a bot or covered by the AI.
 */
export async function matchesBothPlayed(
  db: SqlClient,
  seasonIds: readonly string[],
): Promise<{ home: number; away: number; winner: number | null }[]> {
  const { rows } = await db.query<{ home: number; away: number; winner: number | null }>(
    `SELECT f.home AS home, f.away AS away, r.winner
       FROM tournament.tournaments t
       JOIN tournament.fixtures f ON f.tournament_id = t.id
       JOIN tournament.results r ON r.tournament_id = t.id AND r.match_no = f.match_no
       JOIN tournament.ready h ON h.tournament_id = t.id AND h.matchday = f.matchday
        AND h.franchise_id = f.home
       JOIN tournament.ready a ON a.tournament_id = t.id AND a.matchday = f.matchday
        AND a.franchise_id = f.away
      WHERE t.season_id = ANY($1::uuid[])
      ORDER BY r.played_at DESC, f.match_no DESC`,
    [[...seasonIds]],
  );
  return rows;
}
