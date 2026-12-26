// @arena/identity: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'identity',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { AdminUser, AuditEntry } from './admin';
export {
  ADMIN_SIGN_IN_MAX_AGE_MS,
  adminEmails,
  audit,
  auditLog,
  banUser,
  findUsers,
  isAdmin,
  isBanned,
  requireAdmin,
  syncAdmins,
  unbanUser,
} from './admin';
export type { AnalyticsSummary } from './analytics';
export {
  analyticsConsent,
  analyticsSummary,
  purgeOldAnalytics,
  recordEvent,
  setAnalyticsConsent,
} from './analytics';
export type { Auth, AuthConfig } from './auth';
export { createAuth, missingSignInSchema } from './auth';
export type { EmailMessage, EmailSender } from './email';
export { consoleEmailSender } from './email';
export type { NotificationPrefs, PushSubscription } from './notifications';
export {
  deletePushSubscription,
  emailRecipients,
  notificationPrefs,
  pushRecipients,
  savePushSubscription,
  setNotificationPrefs,
} from './notifications';
export type { Problem } from './problems';
export {
  adminIds,
  closeProblem,
  openProblems,
  purgeOldProblems,
  saveProblem,
} from './problems';
export type { AccountState } from './profile';
export {
  acceptCurrentTerms,
  accountState,
  completeProfile,
  deleteIdentity,
  displayName,
  displayNames,
  FORMER_OWNER,
  IdentityError,
  PRIVACY_VERSION,
  renameUser,
  requirePlayer,
  TERMS_VERSION,
} from './profile';
export { hashSecret, verifySecret } from './secrets';
export type { SqlClient } from './sql';
