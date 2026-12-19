// Leagues: create, join, leave, remove, password, room code, "My leagues" (ROADMAP P1-04;
// README "Leagues, seasons and history"; docs/adr/0017). Passwords are hashed and never logged.

import { randomBytes } from 'node:crypto';
import type { ErrorCode } from '@arena/contracts';
import { hashSecret, verifySecret } from '@arena/identity';
import { drawSeasonTables } from './draw';
import type { JoinAttempts } from './limits';
import type { SqlClient } from './sql';

/** README: one account can belong to at most 10 leagues (a setting). */
export const MAX_LEAGUES_PER_ACCOUNT = 10;
export const FRANCHISE_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
/** README season 1: a mega auction with the base purse. */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 letters and digits, no look-alikes (I, O, 0, 1)

export class LeagueError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly freeFranchises?: number[],
  ) {
    super(code);
  }
}

/** A transaction runner: the server's Db. Statements inside run in one transaction. */
export interface LeagueDb extends SqlClient {
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
}

export interface LeagueDeps {
  db: LeagueDb;
  attempts: JoinAttempts;
}

/** 8 characters from 32, so each byte's low 5 bits pick one without bias. */
export function newRoomCode(bytes: Uint8Array = randomBytes(8)): string {
  return Array.from(bytes.subarray(0, 8), (b) => ROOM_CODE_ALPHABET[b & 31]).join('');
}

const normaliseCode = (code: string) => code.trim().toUpperCase();

async function leagueCount(db: SqlClient, userId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM league.league_franchises WHERE owner_user_id = $1',
    [userId],
  );
  return rows[0]?.n ?? 0;
}

/** Inserts with a fresh room code, trying again on the (very rare) clash. */
async function insertWithFreshCode<T>(attempt: (code: string) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt(newRoomCode());
    } catch (e) {
      if (i < 4 && /room_code/.test(String((e as { constraint?: string }).constraint ?? e)))
        continue;
      throw e;
    }
  }
}

export async function createLeague(
  deps: LeagueDeps,
  userId: string,
  req: { name: string; password: string; franchiseId: number },
): Promise<{ leagueId: string; roomCode: string }> {
  const hash = await hashSecret(req.password);
  return deps.db.transaction(async (tx) => {
    if ((await leagueCount(tx, userId)) >= MAX_LEAGUES_PER_ACCOUNT)
      throw new LeagueError('LEAGUE_LIMIT_REACHED');
    const league = await insertWithFreshCode(async (code) => {
      const { rows } = await tx.query<{ id: string; room_code: string }>(
        `INSERT INTO league.leagues (name, owner_id, room_code, join_password_hash) VALUES ($1, $2, $3, $4)
         RETURNING id, room_code`,
        [req.name.trim(), userId, code, hash],
      );
      return rows[0] as { id: string; room_code: string };
    });
    await tx.query(
      `INSERT INTO league.league_franchises (league_id, franchise_id, owner_user_id, last_active_at)
       SELECT $1, f, CASE WHEN f = $2 THEN $3::uuid END, CASE WHEN f = $2 THEN now() END FROM unnest($4::smallint[]) AS f`,
      [league.id, req.franchiseId, userId, FRANCHISE_IDS],
    );
    // Season 1 is a mega auction with the base purse (README); its rules are frozen when it starts.
    const season = await tx.query<{ id: string }>(
      `INSERT INTO league.seasons (league_id, season_no, kind, status, purse, ruleset)
       SELECT id, 1, 'MEGA', 'SETUP', purse_base, jsonb_build_object('groupMeetings', group_meetings)
         FROM league.leagues WHERE id = $1 RETURNING id`,
      [league.id],
    );
    // Table A and Table B are drawn when the season is created (P4-01).
    await drawSeasonTables(tx, (season.rows[0] as { id: string }).id, league.id, 1);
    return { leagueId: league.id, roomCode: league.room_code };
  });
}

let dummyHash: Promise<string> | undefined;
/** Checks a password against a hash, or against a dummy when the code is unknown, so both take as long. */
async function passwordMatches(hash: string | undefined, password: string): Promise<boolean> {
  dummyHash ??= hashSecret(newRoomCode());
  const ok = await verifySecret(hash ?? (await dummyHash), password);
  return ok && hash !== undefined;
}

export async function joinLeague(
  deps: LeagueDeps,
  userId: string,
  ip: string,
  req: { roomCode: string; password: string; franchiseId?: number | undefined },
): Promise<{ leagueId: string; franchiseId: number }> {
  const key = { userId, roomCode: normaliseCode(req.roomCode), ip };
  if (await deps.attempts.isBlocked(key)) throw new LeagueError('TOO_MANY_ATTEMPTS');
  const { rows } = await deps.db.query<{ id: string; hash: string }>(
    'SELECT id, join_password_hash AS hash FROM league.leagues WHERE room_code = $1',
    [key.roomCode],
  );
  const league = rows[0];
  if (!(await passwordMatches(league?.hash, req.password)) || !league) {
    await deps.attempts.recordFailure(key);
    throw new LeagueError('INVALID_ROOM_CODE_OR_PASSWORD');
  }
  await deps.attempts.clearAccount(key);

  return deps.db.transaction(async (tx) => {
    const seats = await tx.query<{ franchise_id: number; owner_user_id: string | null }>(
      `SELECT franchise_id, owner_user_id FROM league.league_franchises WHERE league_id = $1 ORDER BY franchise_id FOR UPDATE`,
      [league.id],
    );
    if (seats.rows.some((s) => s.owner_user_id === userId))
      throw new LeagueError('ALREADY_IN_LEAGUE');
    const free = seats.rows.filter((s) => s.owner_user_id === null).map((s) => s.franchise_id);
    if (free.length === 0) throw new LeagueError('LEAGUE_FULL');
    if ((await leagueCount(tx, userId)) >= MAX_LEAGUES_PER_ACCOUNT)
      throw new LeagueError('LEAGUE_LIMIT_REACHED');
    let franchiseId = req.franchiseId;
    if (franchiseId === undefined) {
      if (free.length > 1) throw new LeagueError('FRANCHISE_CHOICE_NEEDED', free);
      franchiseId = free[0] as number;
    }
    if (!free.includes(franchiseId)) throw new LeagueError('FRANCHISE_TAKEN', free);
    // A human takes over a bot franchise. Within an auction or a match the hand-over waits for a
    // safe point (between lots or matches); that part comes with the live room (P1-08).
    await tx.query(
      `UPDATE league.league_franchises SET owner_user_id = $1, last_active_at = now()
        WHERE league_id = $2 AND franchise_id = $3 AND owner_user_id IS NULL`,
      [userId, league.id, franchiseId],
    );
    return { leagueId: league.id, franchiseId };
  });
}

async function requireCreator(db: SqlClient, userId: string, leagueId: string): Promise<void> {
  const { rows } = await db.query<{ owner_id: string }>(
    'SELECT owner_id FROM league.leagues WHERE id = $1',
    [leagueId],
  );
  const league = rows[0];
  if (!league) throw new LeagueError('NOT_FOUND');
  if (league.owner_id !== userId) throw new LeagueError('NOT_CREATOR');
}

/**
 * Hands a member's franchise to a bot. If they were the creator, creator duty passes to the most
 * recently active other human (until attendance records exist; ADR 0016); with no other human
 * the league keeps its creator link.
 */
export async function vacate(
  db: SqlClient,
  leagueId: string,
  userId: string,
): Promise<{ franchiseId: number }> {
  const { rows } = await db.query<{ franchise_id: number }>(
    `UPDATE league.league_franchises SET owner_user_id = NULL, last_active_at = NULL
      WHERE league_id = $1 AND owner_user_id = $2 RETURNING franchise_id`,
    [leagueId, userId],
  );
  const vacated = rows[0];
  if (!vacated) throw new LeagueError('NOT_A_MEMBER');
  const heir = await db.query<{ owner_user_id: string }>(
    `SELECT owner_user_id FROM league.league_franchises
      WHERE league_id = $1 AND owner_user_id IS NOT NULL
      ORDER BY last_active_at DESC NULLS LAST, franchise_id LIMIT 1`,
    [leagueId],
  );
  const next = heir.rows[0];
  if (next) {
    await db.query('UPDATE league.leagues SET owner_id = $1 WHERE id = $2 AND owner_id = $3', [
      next.owner_user_id,
      leagueId,
      userId,
    ]);
  }
  return { franchiseId: vacated.franchise_id };
}

export const leaveLeague = (
  deps: LeagueDeps,
  userId: string,
  leagueId: string,
): Promise<{ franchiseId: number }> => deps.db.transaction((tx) => vacate(tx, leagueId, userId));

export async function removeMember(
  deps: LeagueDeps,
  creatorId: string,
  leagueId: string,
  memberId: string,
): Promise<{ franchiseId: number }> {
  return deps.db.transaction(async (tx) => {
    await requireCreator(tx, creatorId, leagueId);
    if (memberId === creatorId) throw new LeagueError('FORBIDDEN'); // the creator leaves instead
    return vacate(tx, leagueId, memberId);
  });
}

/** Existing members are not affected (README). */
export async function changePassword(
  deps: LeagueDeps,
  creatorId: string,
  leagueId: string,
  password: string,
): Promise<void> {
  const hash = await hashSecret(password);
  await requireCreator(deps.db, creatorId, leagueId);
  await deps.db.query('UPDATE league.leagues SET join_password_hash = $1 WHERE id = $2', [
    hash,
    leagueId,
  ]);
}

/** The old code stops working at once; members are not affected (README). */
export async function rotateRoomCode(
  deps: LeagueDeps,
  creatorId: string,
  leagueId: string,
): Promise<{ roomCode: string }> {
  await requireCreator(deps.db, creatorId, leagueId);
  return insertWithFreshCode(async (code) => {
    await deps.db.query('UPDATE league.leagues SET room_code = $1 WHERE id = $2', [code, leagueId]);
    return { roomCode: code };
  });
}

export interface MyLeague {
  leagueId: string;
  name: string;
  seasonNo: number;
  phase: string;
  franchiseId: number;
  isCreator: boolean;
  needsYou: boolean;
}

/**
 * "My leagues": a list with links, status and a badge when a league needs you (README): a
 * retention window is open, or a session starts within 15 minutes or has started.
 */
export async function myLeagues(deps: LeagueDeps, userId: string): Promise<MyLeague[]> {
  const { rows } = await deps.db.query<MyLeague>(
    `SELECT l.id AS "leagueId", l.name, s.season_no AS "seasonNo", s.status AS phase,
            lf.franchise_id AS "franchiseId", l.owner_id = $1 AS "isCreator",
            (s.status = 'RETENTION' OR EXISTS (
               SELECT 1 FROM league.scheduled_sessions ss
                WHERE ss.league_id = l.id AND (ss.status = 'STARTED'
                  OR (ss.status = 'SCHEDULED' AND ss.starts_at <= now() + interval '15 minutes' AND ss.starts_at > now() - interval '1 hour'))
            )) AS "needsYou"
       FROM league.league_franchises lf
       JOIN league.leagues l ON l.id = lf.league_id
       JOIN LATERAL (SELECT season_no, status FROM league.seasons WHERE league_id = l.id ORDER BY season_no DESC LIMIT 1) s ON true
      WHERE lf.owner_user_id = $1
      ORDER BY "needsYou" DESC, l.created_at DESC`,
    [userId],
  );
  return rows;
}
