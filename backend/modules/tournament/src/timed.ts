// Tournament matches played in 3D (docs/adr/0110): what is stored of them. The rules are in
// @arena/cricket-physics, which backend modules may not use, so a ball is kept here as it was sent.
import type { SqlClient } from './sql';

export interface TimedMan {
  id: number;
  name: string;
  role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
  star: boolean;
  style?: string;
  lefty?: true;
  overseas?: true;
}
export interface TimedSide {
  franchiseId: number;
  /** The XI in batting order, and those of it who may bowl. */
  bat: TimedMan[];
  bowl: TimedMan[];
  /** The substitutes named before the match, for the Impact Player. */
  subs?: TimedMan[];
  captain?: number;
}
export interface TimedRow<Ball = unknown> {
  matchNo: number;
  status: 'TOSS' | 'PLAYING' | 'DONE';
  /** The owners who play it. */
  humans: number[];
  /** Who calls the coin, and what; null in matches begun before there was a call. */
  caller: number | null;
  call: 'HEADS' | 'TAILS' | null;
  /** Null until the coin has been called. */
  tossWinner: number | null;
  choseTo: 'BAT' | 'BOWL' | null;
  surface: 'NORMAL' | 'FLAT' | 'GREEN' | 'DRY';
  sides: TimedSide[];
  balls: Ball[];
  /** Between two owners: what one of them has sent for the ball being played. */
  pending: Partial<Record<'bowl' | 'bat' | 'next' | 'comes' | 'impact' | 'openers', unknown>>;
  /** How many of his turns in a row an owner has let pass, by franchise. */
  missed: Record<string, number>;
  /** When the owner we wait for is late; null: nobody waits. */
  deadline: number | null;
  /** When an owner last did something. */
  touchedAt: number;
  /** Paused by an owner, and until when at most. */
  pausedBy: number | null;
  pausedUntil: number | null;
  /** The rules it was begun with. */
  rules: number;
}

const COLUMNS = `match_no, status, humans, toss_winner, chose_to, surface, sides, balls, pending, missed,
  deadline, touched_at, caller, call, paused_by, paused_until, rules`;
type Row = {
  match_no: number;
  status: TimedRow['status'];
  humans: number[];
  toss_winner: number | null;
  caller: number | null;
  call: TimedRow['call'];
  paused_by: number | null;
  paused_until: Date | null;
  rules: number;
  chose_to: TimedRow['choseTo'];
  surface: TimedRow['surface'];
  sides: TimedSide[];
  balls: unknown[];
  pending: TimedRow['pending'];
  missed: TimedRow['missed'];
  deadline: Date | null;
  touched_at: Date;
};
const rowOf = <Ball>(r: Row): TimedRow<Ball> => ({
  matchNo: r.match_no,
  status: r.status,
  humans: r.humans,
  tossWinner: r.toss_winner,
  choseTo: r.chose_to,
  surface: r.surface,
  sides: r.sides,
  balls: r.balls as Ball[],
  pending: r.pending,
  missed: r.missed,
  deadline: r.deadline ? r.deadline.getTime() : null,
  touchedAt: r.touched_at.getTime(),
  caller: r.caller,
  call: r.call,
  pausedBy: r.paused_by,
  pausedUntil: r.paused_until ? r.paused_until.getTime() : null,
  rules: r.rules,
});

export async function timedMatches<Ball>(
  db: SqlClient,
  tournamentId: string,
): Promise<TimedRow<Ball>[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM tournament.timed WHERE tournament_id = $1 ORDER BY match_no`,
    [tournamentId],
  );
  return rows.map((r) => rowOf<Ball>(r));
}

export async function timedMatch<Ball>(
  db: SqlClient,
  tournamentId: string,
  matchNo: number,
  lock = false,
): Promise<TimedRow<Ball> | null> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM tournament.timed WHERE tournament_id = $1 AND match_no = $2${lock ? ' FOR UPDATE' : ''}`,
    [tournamentId, matchNo],
  );
  return rows[0] ? rowOf<Ball>(rows[0]) : null;
}

export async function saveTimed<Ball>(
  db: SqlClient,
  tournamentId: string,
  m: TimedRow<Ball>,
): Promise<void> {
  await db.query(
    `INSERT INTO tournament.timed
       (tournament_id, match_no, status, humans, toss_winner, chose_to, surface, sides, balls, pending, missed,
        deadline, touched_at, caller, call, paused_by, paused_until, rules)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     ON CONFLICT (tournament_id, match_no) DO UPDATE SET
       status = EXCLUDED.status, chose_to = EXCLUDED.chose_to, balls = EXCLUDED.balls,
       pending = EXCLUDED.pending, missed = EXCLUDED.missed, deadline = EXCLUDED.deadline,
       touched_at = EXCLUDED.touched_at, toss_winner = EXCLUDED.toss_winner, call = EXCLUDED.call,
       paused_by = EXCLUDED.paused_by, paused_until = EXCLUDED.paused_until`,
    [
      tournamentId,
      m.matchNo,
      m.status,
      m.humans,
      m.tossWinner,
      m.choseTo,
      m.surface,
      JSON.stringify(m.sides),
      JSON.stringify(m.balls),
      JSON.stringify(m.pending),
      JSON.stringify(m.missed),
      m.deadline === null ? null : new Date(m.deadline),
      new Date(m.touchedAt),
      m.caller,
      m.call,
      m.pausedBy,
      m.pausedUntil === null ? null : new Date(m.pausedUntil),
      m.rules,
    ],
  );
}

/** The matches go on after a pause: nobody is late for what he could not do. */
export async function resumeTimed(
  db: SqlClient,
  tournamentId: string,
  now: number,
  waitMs: number,
): Promise<void> {
  await db.query(
    `UPDATE tournament.timed
        SET touched_at = $2, deadline = CASE WHEN deadline IS NULL THEN NULL ELSE $3::timestamptz END
      WHERE tournament_id = $1 AND status <> 'DONE'`,
    [tournamentId, new Date(now), new Date(now + waitMs)],
  );
}

/** Owners who chose to play in 3D on this matchday. */
export async function threeDFranchises(
  db: SqlClient,
  tournamentId: string,
  matchday: number,
): Promise<Set<number>> {
  const { rows } = await db.query<{ franchise_id: number }>(
    `SELECT franchise_id FROM tournament.ready WHERE tournament_id = $1 AND matchday = $2 AND mode = 'THREED'`,
    [tournamentId, matchday],
  );
  return new Set(rows.map((r) => r.franchise_id));
}
