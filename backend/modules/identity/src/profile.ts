// Completing sign-up (P1-03; docs/adr/0016). Signing in creates an account; nothing in the game
// works until the person confirms they are 18 or older and accepts the current terms.
import type { CompleteProfileRequest, ErrorCode } from '@arena/contracts';
import type { SqlClient } from './sql';

/**
 * The versions people accept (P3-05; docs/adr/0040). They must equal the "Version:" lines of
 * TERMS_OF_USE_DRAFT.md and PRIVACY_POLICY_DRAFT.md (the server refuses to start otherwise), so a
 * new text from the lawyer goes in by replacing the file and changing its number here. A change
 * makes everyone accept again before they play.
 */
export const TERMS_VERSION = '0.1';
export const PRIVACY_VERSION = '0.1';
/** What other members see once an account is deleted (README "Account deletion"). */
export const FORMER_OWNER = 'Former owner';

/** NEEDS_TERMS: signed up, but the terms or privacy policy changed since they accepted (P3-05). */
export type AccountState =
  'NEEDS_PROFILE' | 'NEEDS_TERMS' | 'READY' | 'DELETED' | 'BANNED' | 'UNKNOWN';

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
  if (req.privacyVersion !== undefined && req.privacyVersion !== PRIVACY_VERSION)
    throw new IdentityError('TERMS_NOT_ACCEPTED');
  const state = await accountState(db, userId);
  if (state === 'DELETED' || state === 'UNKNOWN') throw new IdentityError('NOT_FOUND');
  if (state === 'BANNED') throw new IdentityError('BANNED');
  // The analytics box applies to a new profile only; later changes go through Settings (P2-07).
  const consent = req.analyticsConsent === true;
  const { rows } = await db.query<{ inserted: boolean }>(
    `INSERT INTO identity.user_profiles (user_id, display_name, age_confirmed_at, terms_version, terms_accepted_at,
                                        analytics_consent_at, analytics_id, privacy_version, privacy_seen_at)
     VALUES ($1, $2, now(), $3, now(), CASE WHEN $4 THEN now() END, CASE WHEN $4 THEN gen_random_uuid() END, $5, now())
     ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name, terms_version = EXCLUDED.terms_version,
       terms_accepted_at = EXCLUDED.terms_accepted_at, privacy_version = EXCLUDED.privacy_version,
       privacy_seen_at = EXCLUDED.privacy_seen_at
     RETURNING (xmax = 0) AS inserted`,
    [userId, req.displayName, req.termsVersion, consent, PRIVACY_VERSION],
  );
  return rows[0]?.inserted ?? false;
}

/**
 * A new display name for an account that has finished signing up (owner request, 20 December 2026).
 * Every league shows the new name at once, past seasons included: names are read by account.
 */
export async function renameUser(
  db: SqlClient,
  userId: string,
  displayName: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE identity.user_profiles p SET display_name = $2
       FROM identity.users u
      WHERE p.user_id = $1 AND u.id = p.user_id AND u.deleted_at IS NULL
      RETURNING p.user_id`,
    [userId, displayName],
  );
  return rows.length > 0;
}

export async function accountState(db: SqlClient, userId: string): Promise<AccountState> {
  const { rows } = await db.query<{
    deleted: boolean;
    banned: boolean;
    terms: string | null;
    privacy: string | null;
  }>(
    `SELECT u.deleted_at IS NOT NULL AS deleted,
            EXISTS (SELECT 1 FROM identity.user_bans b WHERE b.user_id = u.id) AS banned,
            p.terms_version AS terms, p.privacy_version AS privacy
       FROM identity.users u LEFT JOIN identity.user_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  const r = rows[0];
  if (!r) return 'UNKNOWN';
  if (r.deleted) return 'DELETED';
  if (r.banned) return 'BANNED';
  if (r.terms === null) return 'NEEDS_PROFILE';
  return r.terms === TERMS_VERSION && r.privacy === PRIVACY_VERSION ? 'READY' : 'NEEDS_TERMS';
}

/** Refuses anyone who may not play yet, with the code the client shows. */
export async function requirePlayer(db: SqlClient, userId: string): Promise<void> {
  const state = await accountState(db, userId);
  if (state === 'NEEDS_PROFILE') throw new IdentityError('AGE_NOT_CONFIRMED');
  if (state === 'NEEDS_TERMS') throw new IdentityError('TERMS_NOT_ACCEPTED');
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
    'problem_reports',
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

/** Accepts the current terms and privacy policy again after a change (P3-05). */
export async function acceptCurrentTerms(
  db: SqlClient,
  userId: string,
  v: { termsVersion: string; privacyVersion: string },
): Promise<void> {
  if (v.termsVersion !== TERMS_VERSION || v.privacyVersion !== PRIVACY_VERSION)
    throw new IdentityError('TERMS_NOT_ACCEPTED'); // they saw an older text: reload and read again
  const { rows } = await db.query(
    `UPDATE identity.user_profiles
        SET terms_version = $2, terms_accepted_at = now(), privacy_version = $3, privacy_seen_at = now()
      WHERE user_id = $1 RETURNING 1`,
    [userId, TERMS_VERSION, PRIVACY_VERSION],
  );
  if (!rows.length) throw new IdentityError('AGE_NOT_CONFIRMED');
}
