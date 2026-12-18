// HTTP bodies for leagues (README "Planned API"; ROADMAP P1-04). All routes need sign-in.
import { z } from 'zod';
import {
  ChatMessage,
  ContractSource,
  EpochMs,
  FranchiseId,
  Lakh,
  MuteMinutes,
  PlayerId,
  ReportCategory,
  Role,
  RoomCode,
  SeasonNo,
  SeasonPhase,
  Uuid,
} from './common';
import { ApiError } from './errors';

/** At least 8 characters (docs/adr/0014). Stored hashed, never logged. */
export const RoomPassword = z.string().min(8).max(128);

/** The creator picks their franchise; the other nine start as bots (owner decision, ADR 0017). */
export const CreateLeagueRequest = z.strictObject({
  name: z.string().trim().min(1).max(60),
  password: RoomPassword,
  franchiseId: FranchiseId,
});
export const CreateLeagueResponse = z.strictObject({ leagueId: Uuid, roomCode: RoomCode });
export const JoinLeagueRequest = z.strictObject({
  roomCode: RoomCode,
  password: RoomPassword,
  franchiseId: FranchiseId.optional(),
});
export const JoinLeagueResponse = z.strictObject({ leagueId: Uuid, franchiseId: FranchiseId });
export const MyLeaguesResponse = z.strictObject({
  leagues: z
    .array(
      z.strictObject({
        leagueId: Uuid,
        name: z.string(),
        seasonNo: SeasonNo,
        phase: SeasonPhase,
        franchiseId: FranchiseId,
        isCreator: z.boolean(),
        /** A session is starting or a retention window is open. */
        needsYou: z.boolean(),
      }),
    )
    .max(10),
});
export const ChangePasswordRequest = z.strictObject({ password: RoomPassword });
export const RotateRoomCodeResponse = z.strictObject({ roomCode: RoomCode });
export const ErrorResponse = z.strictObject({ error: ApiError });
/** A seat token for one league's live room (P1-06): one per room per user, short-lived. */
export const SeatResponse = z.strictObject({
  seatToken: z.string().min(32).max(128),
  expiresAt: z.int().positive(),
});

/** Public settings the web app needs before sign-in (P1-11). */
export const PublicConfigResponse = z.strictObject({
  googleEnabled: z.boolean(),
  termsVersion: z.string(),
});
/** The ten franchises in their colours, from teams.csv (no official logos). */
export const FranchisesResponse = z.strictObject({
  franchises: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        name: z.string().min(1).max(60),
        shortCode: z.string().min(2).max(5),
        primaryColour: z
          .string()
          .regex(/^#[0-9A-F]{6}$/)
          .nullable(),
        secondaryColour: z
          .string()
          .regex(/^#[0-9A-F]{6}$/)
          .nullable(),
      }),
    )
    .length(10),
});
/** The terms of use or privacy policy, as plain-language text (drafts until legal review). */
export const LegalDocResponse = z.strictObject({
  doc: z.enum(['terms', 'privacy']),
  version: z.string(),
  draft: z.boolean(),
  text: z.string().min(1),
});
/** A league's lobby, for its members (P1-11). The password is never sent. */
export const LeagueDetailResponse = z.strictObject({
  leagueId: Uuid,
  name: z.string(),
  roomCode: RoomCode,
  seasonNo: SeasonNo,
  phase: SeasonPhase,
  seasonKind: z.enum(['MEGA', 'MINI']),
  /** The current season's id (for /api/seasons/:id/...). */
  seasonId: Uuid,
  isCreator: z.boolean(),
  bidTimerSeconds: z.int().min(5).max(60),
  lotGapSeconds: z.int().min(0).max(30),
  franchises: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        /** Null: a bot runs it. */
        owner: z.strictObject({ userId: Uuid, displayName: z.string() }).nullable(),
        isYou: z.boolean(),
      }),
    )
    .length(10),
});

/** Every franchise's squad this season (P1-12): players under contract, plus this auction's sales so far. */
export const SquadsResponse = z.strictObject({
  seasonNo: SeasonNo,
  franchises: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        players: z
          .array(
            z.strictObject({
              playerId: PlayerId,
              name: z.string().min(1).max(80),
              role: Role,
              isOverseas: z.boolean(),
              price: Lakh,
              source: ContractSource,
            }),
          )
          .max(25),
      }),
    )
    .length(10),
});

/** The signed-in person (P1-05): what the app needs to decide which screen to show. */
export const MeResponse = z.strictObject({
  userId: Uuid,
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  /** NEEDS_PROFILE: sign-up is not finished (name, 18+ box, terms). */
  state: z.enum(['NEEDS_PROFILE', 'READY']),
  /** The terms version the profile form must send. */
  termsVersion: z.string(),
  /** On the admin allow-list (ADMIN_EMAILS): the app shows the Admin link. */
  isAdmin: z.boolean(),
});

/** Completing sign-up (P1-03): the 18+ box and the terms version shown to the person. */
export const CompleteProfileRequest = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
  ageConfirmed: z.boolean(),
  termsVersion: z.string().min(1).max(20),
});

/** GET /api/leagues/:id/chat: the latest messages, oldest first (P1-13). */
export const ChatHistoryQuery = z.strictObject({
  before: z.coerce.number().int().positive().optional(),
});
export const ChatHistoryResponse = z.strictObject({
  messages: z.array(ChatMessage).max(50),
  /** Older messages exist: ask again with before = the first messageId. */
  more: z.boolean(),
  /** Set while the caller is muted in this league (until: null = until the creator unmutes). */
  myMute: z.strictObject({ until: EpochMs.nullable() }).nullable(),
});
export const ReportMessageRequest = z.strictObject({
  category: ReportCategory,
  note: z.string().trim().max(300).optional(),
});
export const MuteRequest = z.strictObject({ userId: Uuid, minutes: MuteMinutes });
export const MutesResponse = z.strictObject({
  mutes: z.array(
    z.strictObject({
      userId: Uuid,
      userName: z.string().min(1).max(60),
      until: EpochMs.nullable(),
    }),
  ),
});

// The admin page (P1-14; README "Admin page"; docs/adr/0027). Every route needs an admin whose
// sign-in is under 12 hours old, and every change writes an audit row.
const Name = z.string().min(1).max(60);
export const AdminReportsResponse = z.strictObject({
  reports: z.array(
    z.strictObject({
      messageId: z.int().positive(),
      leagueId: Uuid,
      leagueName: z.string(),
      body: z.string(),
      sentAt: EpochMs,
      senderId: Uuid.nullable(),
      senderName: Name,
      reports: z.array(
        z.strictObject({
          category: ReportCategory,
          note: z.string(),
          reporterName: Name,
          at: EpochMs,
        }),
      ),
    }),
  ),
});
export const AdminSearchQuery = z.strictObject({ q: z.string().trim().min(1).max(100) });
export const AdminUsersResponse = z.strictObject({
  users: z.array(
    z.strictObject({
      userId: Uuid,
      email: z.string().nullable(),
      name: z.string().nullable(),
      isAdmin: z.boolean(),
      banned: z.strictObject({ reason: z.string(), at: EpochMs }).nullable(),
    }),
  ),
});
export const BanRequest = z.strictObject({ reason: z.string().trim().min(3).max(300) });
export const AdminPlayersResponse = z.strictObject({
  players: z.array(
    z.strictObject({
      playerId: PlayerId,
      /** The real name from the data file. */
      name: z.string(),
      /** What members see (a placeholder or a corrected name, or the real name). */
      shownAs: z.string(),
      hidden: z.boolean(),
      listed: z.boolean(),
      role: Role,
      country: z.string(),
    }),
  ),
});
export const RenamePlayerRequest = z.strictObject({ name: z.string().trim().min(2).max(60) });
export const IMPORT_KINDS = ['players', 'teams'] as const;
export const ImportRequest = z.strictObject({
  kind: z.enum(IMPORT_KINDS),
  /** The file's text (CSV with the header row described in README section 10). */
  csv: z.string().min(1).max(2_000_000),
});
const Row = z.strictObject({ playerId: z.int(), name: z.string() });
export const ImportPreview = z.strictObject({
  importId: Uuid,
  kind: z.enum(IMPORT_KINDS),
  /** Data rows in the file. */
  rows: z.int().nonnegative(),
  added: z.array(Row),
  changed: z.array(
    Row.extend({
      fields: z.array(z.strictObject({ field: z.string(), from: z.string(), to: z.string() })),
    }),
  ),
  /** In the catalog but not in this file: they leave future pools when applied (players only). */
  notListed: z.array(Row),
  unchanged: z.int().nonnegative(),
  errors: z.array(z.strictObject({ line: z.int().positive(), message: z.string() })).max(200),
  canApply: z.boolean(),
});
export const AuditResponse = z.strictObject({
  entries: z.array(
    z.strictObject({
      id: z.int().positive(),
      at: EpochMs,
      adminName: z.string(),
      action: z.string(),
      target: z.string(),
      detail: z.record(z.string(), z.unknown()),
    }),
  ),
});

/** POST /api/leagues/:id/seasons (P2-01): the season just created. */
export const NextSeasonResponse = z.strictObject({
  seasonNo: SeasonNo,
  kind: z.enum(['MEGA', 'MINI']),
  /** The season purse in lakh, before retained prices come off. */
  purse: Lakh,
  phase: SeasonPhase,
});

/** GET /api/seasons/:id/retention (P2-02): the window, my squad and my picks; others' only once revealed. */
const RetainedPlayer = z.strictObject({ playerId: PlayerId, price: Lakh });
export const RetentionView = z.strictObject({
  seasonNo: SeasonNo,
  kind: z.enum(['MEGA', 'MINI']),
  status: z.enum(['OPEN', 'CLOSED']),
  deadline: EpochMs,
  maxRetentions: z.int().min(0).max(25),
  rtmInMini: z.boolean(),
  /** The season purse in lakh, before retained prices come off. */
  purse: Lakh,
  /** How many franchises' owners have submitted (count only while open). */
  submitted: z.int().min(0).max(10),
  /** My franchise's squad: who I can keep, at what last price. Empty for a member watching. */
  squad: z.array(
    z.strictObject({
      playerId: PlayerId,
      name: z.string(),
      role: Role,
      isOverseas: z.boolean(),
      isCapped: z.boolean(),
      lastPrice: Lakh,
    }),
  ),
  mine: z.strictObject({ playerIds: z.array(PlayerId), cost: Lakh }).nullable(),
  /** Everyone's picks, once the window has closed. */
  revealed: z
    .array(z.strictObject({ franchiseId: FranchiseId, players: z.array(RetainedPlayer) }))
    .nullable(),
});
export const RetentionSubmitRequest = z.strictObject({ playerIds: z.array(PlayerId).max(25) });
export const RetentionSubmitResponse = z.strictObject({ playerIds: z.array(PlayerId), cost: Lakh });

export type CreateLeagueRequest = z.infer<typeof CreateLeagueRequest>;
export type CreateLeagueResponse = z.infer<typeof CreateLeagueResponse>;
export type JoinLeagueRequest = z.infer<typeof JoinLeagueRequest>;
export type JoinLeagueResponse = z.infer<typeof JoinLeagueResponse>;
export type MyLeaguesResponse = z.infer<typeof MyLeaguesResponse>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;
export type RotateRoomCodeResponse = z.infer<typeof RotateRoomCodeResponse>;
export type MeResponse = z.infer<typeof MeResponse>;
export type SeatResponse = z.infer<typeof SeatResponse>;
export type PublicConfigResponse = z.infer<typeof PublicConfigResponse>;
export type FranchisesResponse = z.infer<typeof FranchisesResponse>;
export type LegalDocResponse = z.infer<typeof LegalDocResponse>;
export type LeagueDetailResponse = z.infer<typeof LeagueDetailResponse>;
export type SquadsResponse = z.infer<typeof SquadsResponse>;
export type CompleteProfileRequest = z.infer<typeof CompleteProfileRequest>;
export type ChatHistoryResponse = z.infer<typeof ChatHistoryResponse>;
export type ReportMessageRequest = z.infer<typeof ReportMessageRequest>;
export type MuteRequest = z.infer<typeof MuteRequest>;
export type MutesResponse = z.infer<typeof MutesResponse>;
export type AdminReportsResponse = z.infer<typeof AdminReportsResponse>;
export type AdminUsersResponse = z.infer<typeof AdminUsersResponse>;
export type AdminPlayersResponse = z.infer<typeof AdminPlayersResponse>;
export type ImportPreview = z.infer<typeof ImportPreview>;
export type AuditResponse = z.infer<typeof AuditResponse>;
export type NextSeasonResponse = z.infer<typeof NextSeasonResponse>;
export type RetentionView = z.infer<typeof RetentionView>;
export type RetentionSubmitRequest = z.infer<typeof RetentionSubmitRequest>;
