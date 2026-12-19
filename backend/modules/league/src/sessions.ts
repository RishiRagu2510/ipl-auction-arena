// Scheduled sessions (README "Scheduled sessions and reminders"; ROADMAP P3-03; docs/adr/0039).
// The creator schedules a time and a short note; members are reminded by email 24 hours and 15
// minutes before, and by web push 15 minutes before. A reminder whose time had already passed when
// the session was scheduled is skipped, and nothing is sent once the session has started or after
// it is cancelled. Each reminder reaches each person at most once (claimReminders).
import { LeagueError } from './leagues';
import type { SqlClient } from './sql';

export type ReminderKind = 'EMAIL_24H' | 'EMAIL_15M' | 'PUSH_15M';
/** How long before the start each reminder goes. */
export const REMINDER_LEAD_MS: Record<ReminderKind, number> = {
  EMAIL_24H: 24 * 60 * 60_000,
  EMAIL_15M: 15 * 60_000,
  PUSH_15M: 15 * 60_000,
};
/** A league can have at most this many upcoming sessions, up to a year ahead. */
export const MAX_UPCOMING_SESSIONS = 20;
export const MAX_SESSION_AHEAD_MS = 365 * 24 * 60 * 60_000;

export interface Session {
  sessionId: string;
  leagueId: string;
  startsAt: number;
  note: string | null;
  status: 'SCHEDULED' | 'STARTED' | 'CANCELLED';
}

async function creatorOf(db: SqlClient, leagueId: string, userId: string): Promise<void> {
  const { rows } = await db.query<{ owner_id: string }>(
    'SELECT owner_id FROM league.leagues WHERE id = $1',
    [leagueId],
  );
  if (!rows[0]) throw new LeagueError('NOT_FOUND');
  if (rows[0].owner_id !== userId) throw new LeagueError('NOT_CREATOR');
}

const asSession = (r: {
  id: string;
  league_id: string;
  starts_at: Date;
  note: string | null;
  status: Session['status'];
}): Session => ({
  sessionId: r.id,
  leagueId: r.league_id,
  startsAt: r.starts_at.getTime(),
  note: r.note,
  status: r.status,
});

export async function scheduleSession(
  db: SqlClient,
  userId: string,
  leagueId: string,
  s: { startsAt: number; note?: string | null | undefined },
  now = Date.now(),
): Promise<Session> {
  await creatorOf(db, leagueId, userId);
  if (s.startsAt <= now + 60_000 || s.startsAt > now + MAX_SESSION_AHEAD_MS)
    throw new LeagueError('SESSION_TIME_INVALID');
  const upcoming = (await listSessions(db, leagueId, now)).length;
  if (upcoming >= MAX_UPCOMING_SESSIONS) throw new LeagueError('TOO_MANY_SESSIONS');
  const { rows } = await db.query<Parameters<typeof asSession>[0]>(
    `INSERT INTO league.scheduled_sessions (league_id, starts_at, note, created_by, created_at)
     VALUES ($1, to_timestamp($2::bigint / 1000.0), $3, $4, to_timestamp($5::bigint / 1000.0))
     RETURNING id, league_id, starts_at, note, status`,
    [leagueId, s.startsAt, s.note?.trim() || null, userId, now],
  );
  return asSession(rows[0] as Parameters<typeof asSession>[0]);
}

/** The league's sessions still to come (not cancelled), soonest first. */
export async function listSessions(
  db: SqlClient,
  leagueId: string,
  now = Date.now(),
): Promise<Session[]> {
  const { rows } = await db.query<Parameters<typeof asSession>[0]>(
    `SELECT id, league_id, starts_at, note, status FROM league.scheduled_sessions
      WHERE league_id = $1 AND status = 'SCHEDULED' AND starts_at > to_timestamp($2::bigint / 1000.0)
      ORDER BY starts_at`,
    [leagueId, now],
  );
  return rows.map(asSession);
}

export async function cancelSession(
  db: SqlClient,
  userId: string,
  leagueId: string,
  sessionId: string,
): Promise<void> {
  await creatorOf(db, leagueId, userId);
  const { rows } = await db.query(
    `UPDATE league.scheduled_sessions SET status = 'CANCELLED'
      WHERE id = $1 AND league_id = $2 AND status = 'SCHEDULED' RETURNING 1`,
    [sessionId, leagueId],
  );
  if (!rows.length) throw new LeagueError('NOT_FOUND');
}

export interface DueReminder {
  sessionId: string;
  leagueId: string;
  leagueName: string;
  startsAt: number;
  note: string | null;
  kind: ReminderKind;
  /** Members who own a franchise in the league now. */
  memberIds: string[];
}

/**
 * Reminders due at `now`: their time has come, it was still ahead when the session was scheduled,
 * the session has not started and is not cancelled.
 */
export async function dueReminders(db: SqlClient, now = Date.now()): Promise<DueReminder[]> {
  const { rows } = await db.query<{
    id: string;
    league_id: string;
    name: string;
    starts_at: Date;
    note: string | null;
    kind: ReminderKind;
    members: string[];
  }>(
    `SELECT s.id, s.league_id, l.name, s.starts_at, s.note, k.kind,
            array(SELECT owner_user_id::text FROM league.league_franchises f
                   WHERE f.league_id = s.league_id AND f.owner_user_id IS NOT NULL ORDER BY f.franchise_id) AS members
       FROM league.scheduled_sessions s
       JOIN league.leagues l ON l.id = s.league_id
       CROSS JOIN (VALUES ('EMAIL_24H', $2::bigint), ('EMAIL_15M', $3::bigint), ('PUSH_15M', $3::bigint)) AS k(kind, lead_ms)
      WHERE s.status = 'SCHEDULED'
        AND s.starts_at > to_timestamp($1::bigint / 1000.0)
        AND s.starts_at - make_interval(secs => k.lead_ms / 1000.0) <= to_timestamp($1::bigint / 1000.0)
        AND s.starts_at - make_interval(secs => k.lead_ms / 1000.0) >= s.created_at
      ORDER BY s.starts_at, k.kind`,
    [now, REMINDER_LEAD_MS.EMAIL_24H, REMINDER_LEAD_MS.EMAIL_15M],
  );
  return rows.map((r) => ({
    sessionId: r.id,
    leagueId: r.league_id,
    leagueName: r.name,
    startsAt: r.starts_at.getTime(),
    note: r.note,
    kind: r.kind,
    memberIds: r.members,
  }));
}

/** Claims this reminder for these people; returns those not reminded before (send only to them). */
export async function claimReminders(
  db: SqlClient,
  sessionId: string,
  kind: ReminderKind,
  userIds: readonly string[],
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const { rows } = await db.query<{ user_id: string }>(
    `INSERT INTO league.session_reminders (session_id, kind, user_id)
     SELECT $1, $2, u FROM unnest($3::uuid[]) AS u
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [sessionId, kind, [...userIds]],
  );
  return rows.map((r) => r.user_id);
}
