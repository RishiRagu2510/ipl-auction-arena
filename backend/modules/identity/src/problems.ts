// Problem reports: what people send the owner from inside the app (docs/adr/0073).
import type { SqlClient } from './sql';

export interface Problem {
  id: number;
  userId: string;
  message: string;
  page: string;
  browser: string;
  screen: string;
  lastError: string | null;
  at: number;
}

export async function saveProblem(
  db: SqlClient,
  userId: string,
  p: {
    message: string;
    page: string;
    browser: string;
    screen: string;
    lastError?: string | undefined;
  },
): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO identity.problem_reports (user_id, message, page, browser, screen, last_error)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, p.message, p.page, p.browser, p.screen, p.lastError ?? null],
  );
  return Number(rows[0]?.id);
}

/** Problems nobody has closed yet, newest first. */
export async function openProblems(db: SqlClient, limit = 100): Promise<Problem[]> {
  const { rows } = await db.query<{
    id: string;
    user_id: string;
    message: string;
    page: string;
    browser: string;
    screen: string;
    last_error: string | null;
    created_at: Date;
  }>(
    `SELECT id, user_id, message, page, browser, screen, last_error, created_at
       FROM identity.problem_reports WHERE closed_at IS NULL ORDER BY created_at DESC, id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    userId: r.user_id,
    message: r.message,
    page: r.page,
    browser: r.browser,
    screen: r.screen,
    lastError: r.last_error,
    at: r.created_at.getTime(),
  }));
}

/** False if there is no such open problem. */
export async function closeProblem(db: SqlClient, id: number, adminId: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE identity.problem_reports SET closed_at = now(), closed_by = $2
      WHERE id = $1 AND closed_at IS NULL RETURNING id`,
    [id, adminId],
  );
  return rows.length > 0;
}

/** Everything older than 90 days, open or closed. */
export async function purgeOldProblems(db: SqlClient): Promise<void> {
  await db.query(
    `DELETE FROM identity.problem_reports WHERE created_at < now() - interval '90 days'`,
  );
}

/** The accounts on the admin list now. */
export async function adminIds(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ user_id: string }>('SELECT user_id FROM identity.admin_users');
  return rows.map((r) => r.user_id);
}
