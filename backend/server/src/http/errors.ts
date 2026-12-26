// Turns module errors into HTTP replies with a stable code and plain words (docs/adr/0018).
// Replies never carry secrets, SQL or other people's data.

import { CatalogError } from '@arena/catalog';
import type { ApiError, ErrorCode } from '@arena/contracts';
import { IdentityError } from '@arena/identity';
import { LeagueError } from '@arena/league';

const STATUS: Partial<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  NOT_SIGNED_IN: 401,
  AGE_NOT_CONFIRMED: 403,
  TERMS_NOT_ACCEPTED: 403,
  BANNED: 403,
  FORBIDDEN: 403,
  NOT_CREATOR: 403,
  INVALID_ROOM_CODE_OR_PASSWORD: 403,
  NOT_FOUND: 404,
  NOT_A_MEMBER: 404,
  ALREADY_IN_LEAGUE: 409,
  LEAGUE_FULL: 409,
  LEAGUE_LIMIT_REACHED: 409,
  FRANCHISE_TAKEN: 409,
  FRANCHISE_CHOICE_NEEDED: 409,
  TOO_MANY_ATTEMPTS: 429,
  RATE_LIMITED: 429,
  MUTED: 403,
  SEASON_NOT_OVER: 409,
  TOO_MANY_SESSIONS: 409,
  RETENTION_CLOSED: 409,
  TRADES_CLOSED: 409,
  TRADE_EMPTY: 400,
  QUICK_BUSY: 409,
  QUICK_NO_SQUAD: 409,
  PREDICTIONS_CLOSED: 409,
  PREDICT_OWN_TEAM: 409,
  TRADE_SAME_TEAM: 400,
  TRADE_PARTNER_NOT_HUMAN: 409,
  TRADE_PLAYER_GONE: 409,
  TRADE_SQUAD_SIZE: 409,
  TRADE_OVERSEAS: 409,
  TRADE_PURSE: 409,
  TRADE_CANNOT_FIELD_XI: 409,
  TRADE_NOT_OPEN: 409,
  LINEUPS_CLOSED: 409,
  READY_CLOSED: 409,
  NOT_PLAYING: 409,
  MATCHES_ALREADY_STARTED: 409,
  MATCHES_NOT_RUNNING: 409,
  MATCHES_NOT_PAUSED: 409,
  CALL_CLOSED: 409,
  CALL_REFUSED: 409,
  SIGN_IN_AGAIN: 403,
  IMPORT_CHANGED: 409,
  MESSAGE_TOO_LONG: 400,
  NAME_NOT_ALLOWED: 400,
  INTERNAL_ERROR: 500,
};

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Some of the details are missing or not in the right form.',
  NOT_SIGNED_IN: 'Please sign in.',
  AGE_NOT_CONFIRMED: 'Please finish signing up: confirm you are 18 or older.',
  TERMS_NOT_ACCEPTED: 'Please accept the current terms of use.',
  BANNED: 'This account has been banned.',
  FORBIDDEN: 'You cannot do that.',
  NOT_CREATOR: 'Only the league creator can do that.',
  INVALID_ROOM_CODE_OR_PASSWORD: 'Invalid room code or password.',
  NOT_FOUND: 'Not found.',
  NOT_A_MEMBER: 'That person is not a member of this league.',
  ALREADY_IN_LEAGUE: 'You already have a franchise in this league.',
  LEAGUE_FULL: 'This league is full: every franchise has an owner.',
  LEAGUE_LIMIT_REACHED: 'You are already in the most leagues one account can join.',
  FRANCHISE_TAKEN: 'That franchise already has an owner. Pick a free one.',
  FRANCHISE_CHOICE_NEEDED: 'Several franchises are free. Pick one.',
  TOO_MANY_ATTEMPTS: 'Too many tries. Please wait 15 minutes and try again.',
  SIGN_IN_AGAIN: 'For the admin pages, please sign out and sign in again.',
  IMPORT_CHANGED: 'The catalog changed after this preview. Upload the file again.',
  SEASON_NOT_OVER: 'This season is not over yet.',
  SESSION_TIME_INVALID: 'Pick a time at least a minute from now and within a year.',
  TOO_MANY_SESSIONS: 'This league already has 20 upcoming sessions.',
  RETENTION_CLOSED: 'The retention window has closed.',
  NOT_IN_SQUAD: 'That player is not in your squad.',
  TOO_MANY_RETENTIONS: 'That is more players than you may keep.',
  LINEUP_SIZE: 'Pick exactly 11 players.',
  TOO_MANY_SUBSTITUTES: 'Name at most 5 Impact substitutes.',
  TOO_MANY_OVERSEAS: 'At most 4 overseas players can be in the XI.',
  CAPTAIN_NOT_IN_XI: 'The captain must be in the XI.',
  KEEPER_NOT_IN_XI: 'The wicketkeeper must be in the XI.',
  LINEUPS_CLOSED: 'Lineups for this matchday are closed.',
  READY_CLOSED: 'The ready check is not open.',
  NOT_PLAYING: 'Your team has no match on this matchday.',
  MATCHES_ALREADY_STARTED: 'The matches have already started.',
  MATCHES_NOT_RUNNING: 'The matches are not running.',
  MATCHES_NOT_PAUSED: 'The matches are not paused.',
  CALL_CLOSED: 'Too late: that over has started.',
  CALL_REFUSED: 'That call is not allowed now.',
  DUPLICATE_PLAYER: 'A player can be picked once.',
  PURSE_EXCEEDED: 'Those players cost more than your purse.',
  RATE_LIMITED: 'Too many requests. Please slow down.',
  // Auction steps sent over the room socket (bids answer with bid.rejected instead).
  RTM_NOT_ALLOWED: 'There is no right-to-match step for you to take now.',
  NO_RTM_CARDS: 'You have no right-to-match cards left.',
  LOT_CLOSED: 'Too late: this player is closed.',
  AUCTION_PAUSED: 'The auction is paused.',
  SKIP_NOT_ALLOWED: 'There is nothing to skip now.',
  TRADES_CLOSED: 'The trade window is closed.',
  QUICK_BUSY: 'One of you is already in a quick match.',
  QUICK_NO_SQUAD: 'Both teams need a full squad first: finish the auction, then play.',
  PREDICTIONS_CLOSED: 'This match has started, so predictions for it are closed.',
  PREDICT_OWN_TEAM: 'In your own match you can only back your own team.',
  TRADE_EMPTY: 'Each side of a trade needs at least one player.',
  TRADE_SAME_TEAM: 'Pick another team to trade with.',
  TRADE_PARTNER_NOT_HUMAN: 'You can trade only with teams that have an owner, not with bots.',
  TRADE_PLAYER_GONE: 'A player in this trade is no longer with that team.',
  TRADE_SQUAD_SIZE: 'After this trade a squad would have fewer than 18 or more than 25 players.',
  TRADE_OVERSEAS: 'After this trade a squad would have more than 8 overseas players.',
  TRADE_PURSE: 'After this trade a purse would go below zero.',
  TRADE_CANNOT_FIELD_XI: 'After this trade a squad could not field 11 with at most 4 overseas.',
  TRADE_NOT_OPEN: 'This offer has already been answered.',
  NOT_NEXT_INCREMENT: 'A raise must be at least the next bid step.',
  ABOVE_MAX_BID: 'That is above your maximum bid.',
  SQUAD_FULL: 'Your squad is full.',
  OVERSEAS_LIMIT: 'You already have 8 overseas players.',
  MUTED: "You are muted in this league's chat.",
  MESSAGE_TOO_LONG: 'Messages can be up to 300 characters.',
  NAME_NOT_ALLOWED: 'That name has a word we do not allow. Please choose another name.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
};

export class HttpError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code);
  }
}

/** The reply for a known error, or undefined for anything else (a 500). */
export function toReply(e: unknown): { status: number; body: { error: ApiError } } | undefined {
  if (
    !(
      e instanceof LeagueError ||
      e instanceof IdentityError ||
      e instanceof CatalogError ||
      e instanceof HttpError
    )
  )
    return undefined;
  const error: ApiError = { code: e.code, message: MESSAGES[e.code] ?? 'Something went wrong.' };
  if (e instanceof LeagueError && e.freeFranchises) error.freeFranchises = e.freeFranchises;
  return { status: STATUS[e.code] ?? 400, body: { error } };
}

export const replyFor = (code: ErrorCode) =>
  toReply(new HttpError(code)) as NonNullable<ReturnType<typeof toReply>>;
