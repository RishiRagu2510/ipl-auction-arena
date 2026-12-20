// Shared values (README sections 2 and 4). Money is whole lakh; ids are positive whole numbers.
import { z } from 'zod';

export const Lakh = z.int().nonnegative();
export const PlayerId = z.int().positive();
export const FranchiseId = z.int().min(1).max(10);
export const SeasonNo = z.int().positive();
export const Uuid = z.uuid();
/** Server time, epoch milliseconds. The server owns every deadline. */
export const EpochMs = z.int().nonnegative();
export const Role = z.enum(['BAT', 'WK', 'AR', 'PACE', 'SPIN']);
export const SeasonPhase = z.enum([
  'SETUP',
  'RETENTION',
  'AUCTION',
  // The trade window after the auction (owner decisions, 20 December 2026; docs/adr/0065).
  'TRADES',
  'LEAGUE_STAGE',
  'PLAYOFFS',
  'COMPLETE',
  // The database has had ARCHIVED since docs/adr/0015; the rollover makes it visible (P2-01).
  'ARCHIVED',
]);
export const ContractSource = z.enum([
  'AUCTION',
  'ACCELERATED',
  'RTM',
  'RETAINED',
  'FILL',
  'TRADE',
]);

/** 8 characters from an alphabet without look-alikes: no 0/O and no 1/I (docs/adr/0014). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RoomCode = z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/, 'a room code is 8 characters');

export const PlayerSummary = z.object({
  playerId: PlayerId,
  name: z.string().min(1).max(80),
  role: Role,
  country: z.string().min(1).max(40),
  isOverseas: z.boolean(),
  isCapped: z.boolean(),
  basePrice: Lakh.min(30),
  auctionSet: z.int().positive(),
  setCode: z.string().min(1).max(8),
});

/**
 * A player's Arena record (README "Player stats shown while bidding"; P5-01, P5-02): his figures in
 * this league's matches only, never real IPL statistics; Super Overs excluded; no fielding (the
 * simulator names no fielders). Whole numbers: averages, strike rates and economy are worked out
 * where they are shown, with a dash when the divisor is zero.
 */
const Count = z.int().min(0);
export const StatLine = z.strictObject({
  matches: Count,
  batInnings: Count,
  notOuts: Count,
  runs: Count,
  ballsFaced: Count,
  highestScore: Count,
  highestNotOut: z.boolean(),
  fours: Count,
  sixes: Count,
  fifties: Count,
  hundreds: Count,
  bowlInnings: Count,
  ballsBowled: Count,
  runsConceded: Count,
  wickets: Count,
  maidens: Count,
  bestWickets: Count,
  bestRuns: Count,
  fourWickets: Count,
  fiveWickets: Count,
  /** MVP points in tenths. */
  mvpTenths: Count,
});
export const ArenaRecord = z.strictObject({
  /** All finished seasons together. */
  career: StatLine,
  /** One row per finished season, oldest first, with the team he played for. */
  seasons: z.array(
    StatLine.extend({ seasonNo: z.int().positive(), franchiseId: z.int().min(1).max(10) }),
  ),
});
export type StatLine = z.infer<typeof StatLine>;
export type ArenaRecord = z.infer<typeof ArenaRecord>;

export type Lakh = z.infer<typeof Lakh>;
export type Role = z.infer<typeof Role>;
export type SeasonPhase = z.infer<typeof SeasonPhase>;
export type PlayerSummary = z.infer<typeof PlayerSummary>;

/** A chat message as members see it (P1-13). userId and franchiseId are null for a left or removed sender's franchise. */
export const ChatMessage = z.strictObject({
  messageId: z.int().positive(),
  userId: Uuid.nullable(),
  franchiseId: FranchiseId.nullable(),
  userName: z.string().min(1).max(60),
  body: z.string().min(1).max(300),
  sentAt: EpochMs,
});
export type ChatMessage = z.infer<typeof ChatMessage>;
/** Why a member reports a message (owner decision, 18 December 2026). */
export const REPORT_CATEGORIES = ['ABUSE', 'HATE', 'SEXUAL', 'SPAM', 'OTHER'] as const;
export const ReportCategory = z.enum(REPORT_CATEGORIES);
export type ReportCategory = z.infer<typeof ReportCategory>;
/** A creator's mute: 10 minutes, 1 hour, 24 hours, or null for "until unmuted". */
export const MUTE_MINUTES = [10, 60, 1440] as const;
export const MuteMinutes = z.union([z.literal(10), z.literal(60), z.literal(1440)]).nullable();
