// Completing sign-up (P1-03; docs/adr/0016). Signing in creates an account; nothing in the game
// works until the person confirms they are 18 or older and accepts the current terms.
import type { CompleteProfileRequest, ErrorCode } from '@arena/contracts';
import type { SqlClient } from './sql';

/** The terms version people accept. TERMS_OF_USE_DRAFT.md is version 0.1 (a draft until legal review). */
export const TERMS_VERSION = '0.1';
/** What other members see once an account is deleted (README "Account deletion"). */
export const FORMER_OWNER = 'Former owner';

export type AccountState = 'NEEDS_PROFILE' | 'READY' | 'DELETED' | 'BANNED' | 'UNKNOWN';

export class IdentityError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code);
  }
}

/** Finishes sign-up (or renames). True when this created the profile: the account just signed up. */
export async function completeProfile(
  db: SqlClient,
  userId: string,
  req: CompleteProfileRequest,
): Promise<boolean> {
  if (req.ageConfirmed !== true) throw new IdentityError('AGE_NOT_CONFIRMED');
  if (req.termsVersion !== TERMS_VERSION) throw new IdentityError('TERMS_NOT_ACCEPTED');
  const state = await accountState(db, userId);
  if (state === 'DELETED' || state === 'UNKNOWN') throw new IdentityError('NOT_FOUND');
  if (state === 'BANNED') throw new IdentityError('BANNED');
  // The analytics box applies to a new profile only; later changes go through Settings (P2-07).
  const consent = req.analyticsConsent === true;
  const { rows } = await db.query<{ inserted: boolean }>(
    `INSERT INTO identity.user_profiles (user_id, display_name, age_confirmed_at, terms_version, terms_accepted_at,
                                        analytics_consent_at, analytics_id)
     VALUES ($1, $2, now(), $3, now(), CASE WHEN $4 THEN now() END, CASE WHEN $4 THEN gen_random_uuid() END)
     ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, terms_version = EXCLUDED.terms_version,
       terms_accepted_at = EXCLUDED.terms_accepted_at
     RETURNING (xmax = 0) AS inserted`,
    [userId, req.displayName, req.termsVersion, consent],
  );
  return rows[0]?.inserted ?? false;
}

export async function accountState(db: SqlClient, userId: string): Promise<AccountState> {
  const { rows } = await db.query<{ deleted: boolean; banned: boolean; profile: boolean }>(
    `SELECT u.deleted_at IS NOT NULL AS deleted,
            EXISTS (SELECT 1 FROM identity.user_bans b WHERE b.user_id = u.id) AS banned,
            EXISTS (SELECT 1 FROM identity.user_profiles p WHERE p.user_id = u.id) AS profile
       FROM identity.users u WHERE u.id = $1`,
    [userId],
  );
  const r = rows[0];
  if (!r) return 'UNKNOWN';
  if (r.deleted) return 'DELETED';
  if (r.banned) return 'BANNED';
  return r.profile ? 'READY' : 'NEEDS_PROFILE';
}

/** Refuses anyone who may not play yet, with the code the client shows. */
export async function requirePlayer(db: SqlClient, userId: string): Promise<void> {
  const state = await accountState(db, userId);
  if (state === 'NEEDS_PROFILE') throw new IdentityError('AGE_NOT_CONFIRMED');
  if (state === 'BANNED') throw new IdentityError('BANNED');
  if (state !== 'READY') throw new IdentityError('NOT_SIGNED_IN');
}

/** The name other members see: the display name, or "Former owner" once the account is deleted. */
export async function displayName(db: SqlClient, userId: string): Promise<string> {
  const { rows } = await db.query<{ name: string | null; deleted: boolean }>(
    `SELECT p.display_name AS name, u.deleted_at IS NOT NULL AS deleted
       FROM identity.users u LEFT JOIN identity.user_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  const r = rows[0];
  return !r || r.deleted || !r.name ? FORMER_OWNER : r.name;
}

/** Display names for many users at once (as displayName gives them). */
export async function displayNames(db: SqlClient, userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  const names = new Map<string, string>(ids.map((id) => [id, FORMER_OWNER]));
  if (!ids.length) return names;
  const { rows } = await db.query<{ id: string; name: string | null; deleted: boolean }>(
    `SELECT u.id, p.display_name AS name, u.deleted_at IS NOT NULL AS deleted
       FROM identity.users u LEFT JOIN identity.user_profiles p ON p.user_id = u.id WHERE u.id = ANY($1::uuid[])`,
    [ids],
  );
  for (const r of rows) if (!r.deleted && r.name) names.set(r.id, r.name);
  return names;
}

/**
 * The identity half of deleting an account (README "Account deletion"; privacy policy section 5):
 * removes the email, name, picture, sessions, sign-in methods, codes, push subscriptions, profile
 * and admin role, and marks the user deleted. The row itself stays so league history keeps its
 * links; the league module hands franchises to bots (league.onAccountDeleted). Run both in one
 * transaction (the server's deleteAccount).
 */
export async function deleteIdentity(db: SqlClient, userId: string): Promise<void> {
  const { rows } = await db.query<{ email: string | null }>(
    'SELECT email FROM identity.users WHERE id = $1 AND deleted_at IS NULL',
    [userId],
  );
  const user = rows[0];
  if (!user) throw new IdentityError('NOT_FOUND');
  if (user.email)
    await db.query('DELETE FROM identity.verifications WHERE identifier LIKE $1', [
      `%${user.email}%`,
    ]);
  // Usage events go with the account (they are under its pseudonym).
  await db.query(
    `DELETE FROM identity.analytics_events
      WHERE pseudo_user = (SELECT analytics_id::text FROM identity.user_profiles WHERE user_id = $1)`,
    [userId],
  );
  for (const table of [
    'sessions',
    'accounts',
    'push_subscriptions',
    'user_profiles',
    'admin_users',
  ]) {
    await db.query(`DELETE FROM identity.${table} WHERE user_id = $1`, [userId]);
  }
  await db.query(
    `UPDATE identity.users SET email = NULL, name = '', image = NULL, email_verified = false, deleted_at = now(), updated_at = now()
      WHERE id = $1`,
    [userId],
  );
}
