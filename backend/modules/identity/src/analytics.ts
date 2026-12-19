// Opt-in usage analytics (README "Usage analytics"; ROADMAP P2-07; docs/adr/0035). Owner decisions,
// 19 Dec 2026: asked with an unticked box at sign-up and switchable in Settings; withdrawing
// deletes the account's past events; admins see counts only.
//   - Nothing is stored for an account without consent: the consent check is part of the insert.
//   - An event carries a random pseudonym (user_profiles.analytics_id), never the user id, and only
//     the props its contract allows (no IP address, chat text, password or free text).
//   - Events older than 12 months are deleted (purgeOldAnalytics, a daily job).
import { AnalyticsEvent } from '@arena/contracts';
import { IdentityError } from './profile';
import type { SqlClient } from './sql';

/** Records one event for each of these accounts that has consented (others are skipped). */
export async function recordEvent(
  db: SqlClient,
  userIds: string | readonly string[],
  e: AnalyticsEvent,
): Promise<number> {
  const ids = typeof userIds === 'string' ? [userIds] : [...userIds];
  if (ids.length === 0) return 0;
  const event = AnalyticsEvent.parse(e); // only the fixed list, with its own props
  const { rows } = await db.query(
    `INSERT INTO identity.analytics_events (pseudo_user, event, props)
     SELECT p.analytics_id::text, $2, $3::jsonb
       FROM identity.user_profiles p JOIN identity.users u ON u.id = p.user_id
      WHERE p.user_id = ANY($1::uuid[]) AND p.analytics_id IS NOT NULL AND u.deleted_at IS NULL
        FOR SHARE OF p
     RETURNING 1`,
    [ids, event.event, JSON.stringify(event.props)],
  );
  return rows.length;
}

export async function analyticsConsent(db: SqlClient, userId: string): Promise<boolean> {
  const { rows } = await db.query<{ on: boolean }>(
    'SELECT analytics_id IS NOT NULL AS on FROM identity.user_profiles WHERE user_id = $1',
    [userId],
  );
  return rows[0]?.on ?? false;
}

/**
 * Gives or withdraws consent. Giving it draws a new pseudonym. Withdrawing forgets the pseudonym,
 * then deletes every event under it. recordEvent holds a share lock on the profile row while it
 * inserts, so an event is either in before the pseudonym is dropped (and deleted here) or not
 * stored at all.
 */
export async function setAnalyticsConsent(
  db: SqlClient,
  userId: string,
  consent: boolean,
): Promise<boolean> {
  if (consent) {
    const { rows } = await db.query(
      `UPDATE identity.user_profiles
          SET analytics_consent_at = coalesce(analytics_consent_at, now()),
              analytics_id = coalesce(analytics_id, gen_random_uuid())
        WHERE user_id = $1 RETURNING 1`,
      [userId],
    );
    if (rows.length === 0) throw new IdentityError('AGE_NOT_CONFIRMED'); // sign-up not finished
    return true;
  }
  const { rows } = await db.query<{ old: string | null }>(
    `UPDATE identity.user_profiles p SET analytics_consent_at = NULL, analytics_id = NULL
       FROM (SELECT analytics_id FROM identity.user_profiles WHERE user_id = $1 FOR UPDATE) prev
      WHERE p.user_id = $1
     RETURNING prev.analytics_id::text AS old`,
    [userId],
  );
  if (rows.length === 0) throw new IdentityError('AGE_NOT_CONFIRMED');
  const old = rows[0]?.old;
  if (old) await db.query('DELETE FROM identity.analytics_events WHERE pseudo_user = $1', [old]);
  return false;
}

/** Deletes events older than 12 months (README; privacy policy "How long we keep it"). */
export async function purgeOldAnalytics(db: SqlClient): Promise<number> {
  const { rows } = await db.query(
    "DELETE FROM identity.analytics_events WHERE created_at < now() - interval '12 months' RETURNING 1",
  );
  return rows.length;
}

export interface AnalyticsSummary {
  consented: number;
  accounts: number;
  weeks: { weekStart: string; counts: Record<string, number> }[];
}

/** Counts per event per week for the last `weeks` weeks (Monday starts, UTC), oldest first. */
export async function analyticsSummary(db: SqlClient, weeks = 12): Promise<AnalyticsSummary> {
  const people = (
    await db.query<{ consented: number; accounts: number }>(
      `SELECT count(*) FILTER (WHERE p.analytics_id IS NOT NULL)::int AS consented, count(*)::int AS accounts
         FROM identity.user_profiles p JOIN identity.users u ON u.id = p.user_id WHERE u.deleted_at IS NULL`,
    )
  ).rows[0] ?? { consented: 0, accounts: 0 };
  const { rows } = await db.query<{ week: string; event: string; n: number }>(
    `WITH w AS (SELECT (date_trunc('week', now() AT TIME ZONE 'UTC') - make_interval(weeks => $1 - 1))::date AS first)
     SELECT to_char(date_trunc('week', e.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS week, e.event, count(*)::int AS n
       FROM identity.analytics_events e, w
      WHERE (e.created_at AT TIME ZONE 'UTC')::date >= w.first
      GROUP BY 1, 2`,
    [weeks],
  );
  const first = (
    await db.query<{ d: string }>(
      `SELECT to_char(date_trunc('week', now() AT TIME ZONE 'UTC') - make_interval(weeks => $1 - 1), 'YYYY-MM-DD') AS d`,
      [weeks],
    )
  ).rows[0]?.d as string;
  const out: AnalyticsSummary['weeks'] = [];
  for (let i = 0; i < weeks; i++) {
    const d = new Date(`${first}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7 * i);
    const weekStart = d.toISOString().slice(0, 10);
    const counts: Record<string, number> = {};
    for (const r of rows) if (r.week === weekStart) counts[r.event] = r.n;
    out.push({ weekStart, counts });
  }
  return { consented: people.consented, accounts: people.accounts, weeks: out };
}
