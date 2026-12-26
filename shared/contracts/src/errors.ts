// Stable machine codes for every refused action (ROADMAP section 3). The rules codes must stay a
// subset of this list; tools/rules-lab checks that at compile time.
import { z } from 'zod';

export const ERROR_CODES = [
  // Money, squads and bids (@arena/rules)
  'PURSE_EXCEEDED',
  'ABOVE_MAX_BID',
  'BELOW_BASE_PRICE',
  'BASE_PRICE_TOO_LOW',
  'SQUAD_FULL',
  'SQUAD_TOO_SMALL',
  'SQUAD_TOO_LARGE',
  'OVERSEAS_LIMIT',
  'TOO_MANY_OVERSEAS',
  'DUPLICATE_PLAYER',
  // Retention and RTM (@arena/rules)
  'NOTHING_TO_RETAIN',
  'TOO_MANY_RETENTIONS',
  'TOO_MANY_CAPPED',
  'TOO_MANY_UNCAPPED',
  'RTM_NOT_ALLOWED',
  'NO_RTM_CARDS',
  'RETENTION_CLOSED',
  /** A retention pick that is not in the franchise's own squad (P2-02). */
  'NOT_IN_SQUAD',
  // Lineups and matchdays (P4-03).
  'LINEUP_SIZE',
  'TOO_MANY_SUBSTITUTES',
  'CAPTAIN_NOT_IN_XI',
  'KEEPER_NOT_IN_XI',
  /** The matchday's lineup step is over (or not open). */
  'LINEUPS_CLOSED',
  /** My franchise has no match on this matchday. */
  'NOT_PLAYING',
  /** The ready check is not open. */
  'READY_CLOSED',
  'MATCHES_ALREADY_STARTED',
  'MATCHES_NOT_RUNNING',
  'MATCHES_NOT_PAUSED',
  // The tactical match center (P4-05).
  /** The call window being answered has closed. */
  'CALL_CLOSED',
  /** The call is not allowed (not your side's call, or the laws refuse it). */
  'CALL_REFUSED',
  // Live auction
  'STALE_BID',
  'NOT_NEXT_INCREMENT',
  'LOT_CLOSED',
  'AUCTION_PAUSED',
  /** Skip set in the unsold-players round, or a skip after the auction ended (docs/adr/0064). */
  'SKIP_NOT_ALLOWED',
  // The trade window (owner decisions, 20 December 2026; docs/adr/0065).
  'TRADES_CLOSED',
  'TRADE_EMPTY',
  'TRADE_SAME_TEAM',
  'TRADE_PARTNER_NOT_HUMAN',
  'TRADE_PLAYER_GONE',
  'TRADE_SQUAD_SIZE',
  'TRADE_OVERSEAS',
  'TRADE_PURSE',
  'TRADE_CANNOT_FIELD_XI',
  'TRADE_NOT_OPEN',
  // Hand cricket and the toss
  'HAND_CLOSED',
  'HAND_REFUSED',
  // Quick matches
  'QUICK_BUSY',
  'QUICK_NO_SQUAD',
  // Match predictions
  'PREDICTIONS_CLOSED',
  'PREDICT_OWN_TEAM',
  'ALREADY_HIGHEST_BIDDER',
  // Leagues and rooms
  'INVALID_ROOM_CODE_OR_PASSWORD',
  'TOO_MANY_ATTEMPTS',
  'LEAGUE_FULL',
  'LEAGUE_LIMIT_REACHED',
  'ALREADY_IN_LEAGUE',
  'FRANCHISE_TAKEN',
  /** Several franchises are free: the reply lists them and the person joins again with one. */
  'FRANCHISE_CHOICE_NEEDED',
  'NOT_A_MEMBER',
  'NOT_CREATOR',
  'NOT_IN_ROOM',
  'ALREADY_LIVE_ELSEWHERE',
  /** The next season can start only after this one is over (P2-01). */
  'SEASON_NOT_OVER',
  // Scheduled sessions (P3-03): more than a minute ahead and within a year; at most 20 upcoming.
  'SESSION_TIME_INVALID',
  'TOO_MANY_SESSIONS',
  // Accounts
  'NOT_SIGNED_IN',
  'AGE_NOT_CONFIRMED',
  'TERMS_NOT_ACCEPTED',
  /** A display or league name with a word the chat filter masks (owner decision, P7-06). */
  'NAME_NOT_ALLOWED',
  'BANNED',
  'FORBIDDEN',
  /** Admin pages need a sign-in under 12 hours old (owner decision, P1-14). */
  'SIGN_IN_AGAIN',
  // Chat
  'MUTED',
  'MESSAGE_TOO_LONG',
  'RATE_LIMITED',
  // Protocol and requests
  'UNSUPPORTED_PROTOCOL_VERSION',
  'VALIDATION_FAILED',
  'NOT_FOUND',
  /** The catalog changed after an import's preview: preview again (P1-14). */
  'IMPORT_CHANGED',
  /** A fault on the server's side; the reply says nothing more. */
  'INTERNAL_ERROR',
] as const;

export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiError = z.object({
  code: ErrorCode,
  /** Plain words for the person; never secrets or other users' data. */
  message: z.string().min(1).max(300),
  /** With FRANCHISE_CHOICE_NEEDED: the free franchises (sent only after the password was right). */
  freeFranchises: z.array(z.number().int().min(1).max(10)).max(10).optional(),
});
export type ApiError = z.infer<typeof ApiError>;
