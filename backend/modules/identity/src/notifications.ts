// Reminder preferences and web-push subscriptions (README "Scheduled sessions and reminders";
// ROADMAP P3-03; docs/adr/0039). Each person can switch email or push reminders off; push goes only
// to browsers that registered (the person allowed notifications there).
import { IdentityError } from './profile';
import type { SqlClient } from './sql';

export interface NotificationPrefs {
  emailReminders: boolean;
  pushReminders: boolean;
}

export async function notificationPrefs(db: SqlClient, userId: string): Promise<NotificationPrefs> {
  const { rows } = await db.query<{ email_reminders: boolean; push_reminders: boolean }>(
    'SELECT email_reminders, push_reminders FROM identity.user_profiles WHERE user_id = $1',
    [userId],
  );
  const r = rows[0];
  return { emailReminders: r?.email_reminders ?? true, pushReminders: r?.push_reminders ?? true };
}

export async function setNotificationPrefs(
  db: SqlClient,
  userId: string,
  p: { emailReminders?: boolean | undefined; pushReminders?: boolean | undefined },
): Promise<NotificationPrefs> {
  const { rows } = await db.query<{ email_reminders: boolean; push_reminders: boolean }>(
    `UPDATE identity.user_profiles
        SET email_reminders = coalesce($2, email_reminders), push_reminders = coalesce($3, push_reminders)
      WHERE user_id = $1 RETURNING email_reminders, push_reminders`,
    [userId, p.emailReminders ?? null, p.pushReminders ?? null],
  );
  const r = rows[0];
  if (!r) throw new IdentityError('AGE_NOT_CONFIRMED');
  return { emailReminders: r.email_reminders, pushReminders: r.push_reminders };
}

export interface PushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Registers (or moves to this account) a browser's push subscription. */
export async function savePushSubscription(
  db: SqlClient,
  userId: string,
  s: PushSubscription,
): Promise<void> {
  await db.query(
    `INSERT INTO identity.push_subscriptions (user_id, endpoint, keys) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
    [userId, s.endpoint, JSON.stringify(s.keys)],
  );
}

/** Forgets a browser: the person turned it off there, or the push service says it is gone. */
export async function deletePushSubscription(
  db: SqlClient,
  endpoint: string,
  userId?: string,
): Promise<void> {
  await db.query(
    `DELETE FROM identity.push_subscriptions WHERE endpoint = $1${userId ? ' AND user_id = $2' : ''}`,
    userId ? [endpoint, userId] : [endpoint],
  );
}

/** Of these accounts, those who get reminder emails: switched on, with an email, not deleted or banned. */
export async function emailRecipients(
  db: SqlClient,
  userIds: readonly string[],
): Promise<{ userId: string; email: string }[]> {
  if (userIds.length === 0) return [];
  const { rows } = await db.query<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM identity.users u JOIN identity.user_profiles p ON p.user_id = u.id
      WHERE u.id = ANY($1::uuid[]) AND p.email_reminders AND u.email IS NOT NULL AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM identity.user_bans b WHERE b.user_id = u.id)
      ORDER BY u.id`,
    [[...userIds]],
  );
  return rows.map((r) => ({ userId: r.id, email: r.email }));
}

/** Of these accounts, those who get push reminders, with each registered browser. */
export async function pushRecipients(
  db: SqlClient,
  userIds: readonly string[],
): Promise<{ userId: string; subscriptions: PushSubscription[] }[]> {
  if (userIds.length === 0) return [];
  const { rows } = await db.query<{ id: string; endpoint: string; keys: PushSubscription['keys'] }>(
    `SELECT u.id, s.endpoint, s.keys FROM identity.users u
       JOIN identity.user_profiles p ON p.user_id = u.id
       JOIN identity.push_subscriptions s ON s.user_id = u.id
      WHERE u.id = ANY($1::uuid[]) AND p.push_reminders AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM identity.user_bans b WHERE b.user_id = u.id)
      ORDER BY u.id, s.created_at`,
    [[...userIds]],
  );
  const by = new Map<string, PushSubscription[]>();
  for (const r of rows)
    by.set(r.id, [...(by.get(r.id) ?? []), { endpoint: r.endpoint, keys: r.keys }]);
  return [...by].map(([userId, subscriptions]) => ({ userId, subscriptions }));
}
