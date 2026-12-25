// Admin accounts, bans and the audit log (README "Admin page", "Moderation"; P1-14; docs/adr/0027).
// Admins are the accounts whose email is in ADMIN_EMAILS (owner decision); the admin_users table
// follows that list. An admin's current sign-in must be under 12 hours old.
import { IdentityError } from './profile';
import type { SqlClient } from './sql';

/** How recent an admin's sign-in must be (owner decision, 18 December 2026). */
export const ADMIN_SIGN_IN_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** ADMIN_EMAILS: a comma list; spaces and letter case do not matter. */
export function adminEmails(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Makes the allow-list table match the emails: adds existing accounts, removes the rest. */
export async function syncAdmins(db: SqlClient, emails: Set<string>): Promise<void> {
  const list = [...emails];
  await db.query(
    `DELETE FROM identity.admin_users a USING identity.users u
      WHERE u.id = a.user_id AND (u.email IS NULL OR NOT (lower(u.email) = ANY($1::text[])))`,
    [list],
  );
  await db.query(
    `INSERT INTO identity.admin_users (user_id)
     SELECT id FROM identity.users WHERE deleted_at IS NULL AND lower(email) = ANY($1::text[])
     ON CONFLICT DO NOTHING`,
    [list],
  );
}

/** Whether this account is an admin now (and keeps the table in step for it). */
export async function isAdmin(
  db: SqlClient,
  emails: Set<string>,
  userId: string,
): Promise<boolean> {
  const { rows } = await db.query<{ email: string | null }>(
    'SELECT email FROM identity.users WHERE id = $1 AND deleted_at IS NULL',
    [userId],
  );
  const email = rows[0]?.email?.toLowerCase();
  const yes = Boolean(email && emails.has(email));
  if (yes)
    await db.query(
      'INSERT INTO identity.admin_users (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [userId],
    );
  else await db.query('DELETE FROM identity.admin_users WHERE user_id = $1', [userId]);
  return yes;
}

/**
 * Refuses anyone who may not use the admin pages: FORBIDDEN for a non-admin (or a banned one),
 * SIGN_IN_AGAIN when the admin's sign-in is 12 hours old or more.
 */
export async function requireAdmin(
  db: SqlClient,
  emails: Set<string>,
  userId: string,
  signedInAt: Date,
  now = Date.now(),
): Promise<void> {
  if (!(await isAdmin(db, emails, userId))) throw new IdentityError('FORBIDDEN');
  const banned = await db.query('SELECT 1 FROM identity.user_bans WHERE user_id = $1', [userId]);
  if (banned.rows.length) throw new IdentityError('FORBIDDEN');
  if (now - signedInAt.getTime() >= ADMIN_SIGN_IN_MAX_AGE_MS)
    throw new IdentityError('SIGN_IN_AGAIN');
}

/** Writes one audit row (inside the transaction of the change it records). */
export async function audit(
  db: SqlClient,
  adminId: string,
  action: string,
  target: string,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    'INSERT INTO identity.admin_audit_log (admin_id, action, target, detail) VALUES ($1, $2, $3, $4)',
    [adminId, action, target, JSON.stringify(detail)],
  );
}

export interface AuditEntry {
  id: number;
  at: number;
  adminName: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
}

/** The latest audit rows, newest first. */
export async function auditLog(db: SqlClient, limit = 100): Promise<AuditEntry[]> {
  const { rows } = await db.query<{
    id: string;
    created_at: Date;
    name: string | null;
    email: string | null;
    action: string;
    target: string;
    detail: Record<string, unknown>;
  }>(
    `SELECT l.id, l.created_at, p.display_name AS name, u.email, l.action, l.target, l.detail
       FROM identity.admin_audit_log l
       LEFT JOIN identity.users u ON u.id = l.admin_id
       LEFT JOIN identity.user_profiles p ON p.user_id = l.admin_id
      ORDER BY l.created_at DESC, l.id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    at: r.created_at.getTime(),
    adminName: r.name ?? r.email ?? 'Former admin',
    action: r.action,
    target: r.target,
    detail: r.detail,
  }));
}

export interface AdminUser {
  userId: string;
  email: string | null;
  name: string | null;
  isAdmin: boolean;
  banned: { reason: string; at: number } | null;
}

/** Finds accounts by email or display name (part of either), or by id. At most 20. */
export async function findUsers(
  db: SqlClient,
  emails: Set<string>,
  q: string,
): Promise<AdminUser[]> {
  const trimmed = q.trim();
  const like = `%${trimmed.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await db.query<{
    id: string;
    email: string | null;
    name: string | null;
    reason: string | null;
    banned_at: Date | null;
  }>(
    trimmed
      ? `SELECT u.id, u.email, p.display_name AS name, b.reason, b.banned_at
           FROM identity.users u
           LEFT JOIN identity.user_profiles p ON p.user_id = u.id
           LEFT JOIN identity.user_bans b ON b.user_id = u.id
          WHERE u.deleted_at IS NULL
            AND (lower(u.email) LIKE $1 OR lower(p.display_name) LIKE $1 OR u.id::text = $2)
          ORDER BY u.email LIMIT 50`
      : `SELECT u.id, u.email, p.display_name AS name, b.reason, b.banned_at
           FROM identity.users u
           LEFT JOIN identity.user_profiles p ON p.user_id = u.id
           LEFT JOIN identity.user_bans b ON b.user_id = u.id
          WHERE u.deleted_at IS NULL
          ORDER BY u.created_at DESC LIMIT 100`,
    trimmed ? [like, trimmed] : [],
  );
  return rows.map((r) => ({
    userId: r.id,
    email: r.email,
    name: r.name,
    isAdmin: Boolean(r.email && emails.has(r.email.toLowerCase())),
    banned: r.reason && r.banned_at ? { reason: r.reason, at: r.banned_at.getTime() } : null,
  }));
}

/**
 * Bans an account: records it and ends every session (it cannot sign in again until unbanned).
 * An admin cannot ban themselves or another admin. The league half (franchises to bots) is the
 * league module's; the server runs both in one transaction.
 */
export async function banUser(
  db: SqlClient,
  emails: Set<string>,
  adminId: string,
  userId: string,
  reason: string,
): Promise<void> {
  const { rows } = await db.query<{ email: string | null }>(
    'SELECT email FROM identity.users WHERE id = $1 AND deleted_at IS NULL',
    [userId],
  );
  if (!rows[0]) throw new IdentityError('NOT_FOUND');
  const email = rows[0].email?.toLowerCase();
  if (userId === adminId || (email && emails.has(email))) throw new IdentityError('FORBIDDEN');
  await db.query(
    `INSERT INTO identity.user_bans (user_id, reason, banned_by) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, banned_by = EXCLUDED.banned_by, banned_at = now()`,
    [userId, reason, adminId],
  );
  await db.query('DELETE FROM identity.sessions WHERE user_id = $1', [userId]);
}

/** Lifts a ban. False if there was none. */
export async function unbanUser(db: SqlClient, userId: string): Promise<boolean> {
  const { rows } = await db.query('DELETE FROM identity.user_bans WHERE user_id = $1 RETURNING 1', [
    userId,
  ]);
  return rows.length > 0;
}

/** For sign-in: true if this account is banned (no session is created). */
export async function isBanned(db: SqlClient, userId: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM identity.user_bans WHERE user_id = $1', [userId]);
  return rows.length > 0;
}
