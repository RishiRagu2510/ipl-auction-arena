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
  PlayerSummary,
  ReportCategory,
  Role,
  RoomCode,
  SeasonNo,
  SeasonPhase,
  StatLine,
  Uuid,
} from './common';
import { ApiError, ErrorCode } from './errors';

/** At least 8 characters (docs/adr/0014). Stored hashed, never logged. */
export const RoomPassword = z.string().min(8).max(128);

/** The creator picks their franchise; the other nine start as bots (owner decision, ADR 0017). */
/**
 * League settings (README "League settings"; P3-01; docs/adr/0037). The creator may change any of
 * them; a change applies from the next season (the current one keeps its frozen rules). Money in lakh.
 */
export const LeagueSettings = z.strictObject({
  /** A mega auction every N seasons: season 1, 1 + N, 1 + 2N, ... */
  megaEvery: z.int().min(2).max(10),
  bidTimerSeconds: z.int().min(5).max(60),
  lotGapSeconds: z.int().min(0).max(30),
  acceleratedRound: z.boolean(),
  /** Players a franchise may keep in a mini season; RTM cards are this less those kept. */
  miniMaxRetentions: z.int().min(0).max(10),
  rtmInMini: z.boolean(),
  /** The retention window: 1 minute to 7 days. */
  retentionMinutes: z.int().min(1).max(10080),
  /** For an owner who does not submit: keep the best (AUTO_TOP) or nobody. */
  retentionDefault: z.enum(['AUTO_TOP', 'NONE']),
  /** Season 1 purse (₹10 Cr to ₹500 Cr) and the rise each season (up to ₹50 Cr). */
  purseBase: z.int().min(1000).max(50000),
  purseGrowth: z.int().min(0).max(5000),
  /** League stage: each team meets the others in its table once (4 matches) or twice (8). */
  groupMeetings: z.union([z.literal(1), z.literal(2)]),
});
export const LeagueSettingsPatch = LeagueSettings.partial().refine(
  (p) => Object.keys(p).length > 0,
  'change at least one setting',
);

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
  /** The web-push key browsers subscribe with (P3-03); null when push is not set up. */
  pushPublicKey: z.string().nullable(),
});

/**
 * Scheduled sessions (README "Scheduled sessions and reminders"; P3-03; docs/adr/0039). Times are
 * epoch milliseconds; each person sees them in their own time zone.
 */
export const ScheduleSessionRequest = z.strictObject({
  startsAt: EpochMs,
  note: z.string().trim().max(200).optional(),
});
export const SessionView = z.strictObject({
  sessionId: Uuid,
  startsAt: EpochMs,
  note: z.string().nullable(),
});
export const SessionsResponse = z.strictObject({ sessions: z.array(SessionView).max(20) });

/** Reminder switches (P3-03): email 24 hours and 15 minutes before; push 15 minutes before. */
export const NotificationPrefs = z.strictObject({
  emailReminders: z.boolean(),
  pushReminders: z.boolean(),
});
export const NotificationPrefsPatch = NotificationPrefs.partial().refine(
  (p) => Object.keys(p).length > 0,
  'change at least one switch',
);
/** A browser's push subscription as PushSubscription.toJSON() gives it. */
export const PushSubscriptionRequest = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  expirationTime: z.number().nullable().optional(),
  keys: z.strictObject({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export const PushUnsubscribeRequest = z.strictObject({ endpoint: z.string().max(1000) });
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
  /** The document's "What changed" section, if it has one (shown when people accept again). */
  changes: z.string().nullable(),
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
  /** Everyone sees the settings; only the creator may change them. */
  settings: LeagueSettings,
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

/**
 * A league's history (P3-02; docs/adr/0038), members only. Only the league's own records: prices
 * paid in its auctions and retentions, never real IPL statistics.
 */
export const HistorySeasonsResponse = z.strictObject({
  seasons: z.array(
    z.strictObject({
      seasonNo: SeasonNo,
      kind: z.enum(['MEGA', 'MINI']),
      phase: SeasonPhase,
      purse: Lakh,
    }),
  ),
});
const HistoryPlayer = z.strictObject({
  playerId: PlayerId,
  name: z.string().min(1).max(80),
  role: Role,
  isOverseas: z.boolean(),
});
export const SeasonHistoryResponse = z.strictObject({
  seasonNo: SeasonNo,
  /** For the season's table, playoffs and caps (GET /api/seasons/:id/table, P4-04). */
  seasonId: Uuid,
  kind: z.enum(['MEGA', 'MINI']),
  phase: SeasonPhase,
  purse: Lakh,
  franchises: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        /** The squad that season, with what each player cost and how he came. */
        players: z.array(HistoryPlayer.extend({ price: Lakh, source: ContractSource })).max(25),
        /** Paid this season: retentions, auction, RTM and fill. */
        spent: Lakh,
        /** Null in season 1 and while the retention window is still open (picks are hidden). */
        retention: z
          .strictObject({
            kept: z.array(HistoryPlayer.extend({ price: Lakh })).max(10),
            /** How the picks were made: by the owner, the default for a missed window, or a bot. */
            by: z.enum(['OWNER', 'DEFAULT', 'BOT']),
            rtmCards: z.int().min(0).max(25),
          })
          .nullable(),
        rtmUsed: z.int().min(0).max(25),
      }),
    )
    .length(10),
  /** Table A and Table B, drawn when the season was created (P4-01); null for an older season. */
  tables: z
    .strictObject({ A: z.array(FranchiseId).length(5), B: z.array(FranchiseId).length(5) })
    .nullable(),
  /** The league stage's fixtures, in order. */
  fixtures: z.array(
    z.strictObject({
      matchNo: z.int().min(1).max(40),
      matchday: z.int().min(1).max(10),
      table: z.enum(['A', 'B']),
      home: FranchiseId,
      away: FranchiseId,
      status: z.enum(['SCHEDULED', 'PLAYED', 'NO_RESULT']),
    }),
  ),
  /** Who bought whom: every lot of the season's auction in order (empty before it starts). */
  lots: z.array(
    HistoryPlayer.extend({
      lotNo: z.int().positive(),
      round: z.union([z.literal(1), z.literal(2)]),
      status: z.enum(['PENDING', 'SOLD', 'UNSOLD']),
      franchiseId: FranchiseId.nullable(),
      price: Lakh.nullable(),
      rtm: z.boolean(),
    }),
  ),
});

/**
 * The auction's players for the room's list (owner request, 20 December 2026): every player once,
 * in lot order, set by set; his latest lot decides where he shows (an unsold player who comes back
 * in the accelerated round is upcoming again).
 */
export const AuctionPlayersResponse = z.strictObject({
  seasonNo: SeasonNo,
  /** 1 for the main sets, 2 for the accelerated round. */
  round: z.union([z.literal(1), z.literal(2)]),
  /** Unsold players of the main sets come up once more (the league's accelerated round, still to come). */
  unsoldReturn: z.boolean(),
  players: z.array(
    z.strictObject({
      lotNo: z.int().positive(),
      round: z.union([z.literal(1), z.literal(2)]),
      status: z.enum(['UPCOMING', 'ON_BLOCK', 'SOLD', 'UNSOLD']),
      player: PlayerSummary,
      franchiseId: FranchiseId.nullable(),
      price: Lakh.nullable(),
      rtm: z.boolean(),
    }),
  ),
});

/** The AI squad coach (docs/adr/0078): GET /api/leagues/:id/auction/advice, for my team only. */
export const AuctionAdvice = z.strictObject({
  /** The lot it is about; null between lots, while paused and during a right to match. */
  lotId: z.string().nullable(),
  advice: z
    .strictObject({
      call: z.enum(['BUY', 'MAYBE', 'SKIP']),
      /** The highest price worth paying; null for SKIP. */
      stopAt: Lakh.nullable(),
      reason: z.string().max(200).nullable(),
    })
    .nullable(),
  /** Why there is none: the AI is off, at its limit for now, or did not answer. */
  why: z.enum(['OFF', 'LIMIT', 'FAILED']).nullable(),
});
export type AuctionAdvice = z.infer<typeof AuctionAdvice>;

/** Every franchise's squad this season (P1-12): players under contract, plus this auction's sales so far. */
/** Continue after the auction: true once the season has left its auction. */
export const AuctionFinishResponse = z.strictObject({ ready: z.boolean() });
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
  /** NEEDS_PROFILE: sign-up is not finished (name, 18+ box, terms). NEEDS_TERMS: the terms or
   *  privacy policy changed since they accepted; they accept again before playing (P3-05). */
  state: z.enum(['NEEDS_PROFILE', 'NEEDS_TERMS', 'READY']),
  /** The terms and privacy versions the forms must send. */
  termsVersion: z.string(),
  privacyVersion: z.string(),
  /** On the admin allow-list (ADMIN_EMAILS): the app shows the Admin link. */
  isAdmin: z.boolean(),
  /** Usage analytics: opt-in, off by default (P2-07). */
  analyticsConsent: z.boolean(),
  /** Reminder switches (P3-03); on by default. */
  notifications: NotificationPrefs,
});

/**
 * Usage analytics (README "Usage analytics"; P2-07; docs/adr/0035): the fixed event list. Events
 * are stored only for accounts that opted in, under a random pseudonym, with these props only.
 */
export const AnalyticsEvent = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('SIGNED_UP'), props: z.strictObject({}) }),
  z.strictObject({ event: z.literal('LEAGUE_CREATED'), props: z.strictObject({}) }),
  z.strictObject({ event: z.literal('LEAGUE_JOINED'), props: z.strictObject({}) }),
  z.strictObject({ event: z.literal('SESSION_SCHEDULED'), props: z.strictObject({}) }),
  z.strictObject({ event: z.literal('SESSION_STARTED'), props: z.strictObject({}) }),
  z.strictObject({
    event: z.literal('AUCTION_STARTED'),
    props: z.strictObject({ seasonNo: SeasonNo, kind: z.enum(['MEGA', 'MINI']) }),
  }),
  z.strictObject({
    event: z.literal('AUCTION_FINISHED'),
    props: z.strictObject({ seasonNo: SeasonNo }),
  }),
  z.strictObject({
    event: z.literal('RETENTION_SUBMITTED'),
    props: z.strictObject({ seasonNo: SeasonNo, kept: z.int().min(0).max(6) }),
  }),
  z.strictObject({
    event: z.literal('MATCH_PLAYED'),
    props: z.strictObject({ mode: z.enum(['SIMULATED', '3D']) }),
  }),
  z.strictObject({ event: z.literal('MATCH_PAUSED'), props: z.strictObject({}) }),
  // A request that failed on our side: the error code and the route pattern, never its values.
  z.strictObject({
    event: z.literal('ERROR'),
    props: z.strictObject({ code: ErrorCode, route: z.string().max(100) }),
  }),
]);
export const ANALYTICS_EVENTS = AnalyticsEvent.options.map((o) => o.shape.event.value);

/** PUT /api/me/analytics-consent: give (true) or withdraw (false; deletes past events). */
export const AnalyticsConsentRequest = z.strictObject({ consent: z.boolean() });
export const AnalyticsConsentResponse = z.strictObject({ analyticsConsent: z.boolean() });

/** GET /api/admin/analytics: counts only, never a person (owner decision, 19 Dec 2026). */
export const AdminAnalyticsResponse = z.strictObject({
  consented: z.int().nonnegative(),
  accounts: z.int().nonnegative(),
  /** The last 12 weeks, oldest first; weeks start on Monday (UTC). */
  weeks: z.array(
    z.strictObject({
      weekStart: z.iso.date(),
      counts: z.record(z.string(), z.int().nonnegative()),
    }),
  ),
});

/** PUT /api/me/terms (P3-05): accepting the current terms and privacy policy after a change. */
export const AcceptTermsRequest = z.strictObject({
  termsVersion: z.string().min(1).max(20),
  privacyVersion: z.string().min(1).max(20),
});

/** Completing sign-up (P1-03): the 18+ box and the terms version shown to the person. */
/** A new display name after signing up (Settings; owner request, 20 December 2026). */
export const RenameRequest = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
});

export const CompleteProfileRequest = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
  ageConfirmed: z.boolean(),
  termsVersion: z.string().min(1).max(20),
  /** The privacy policy version shown (P3-05); absent = the current one. */
  privacyVersion: z.string().min(1).max(20).optional(),
  /** The unticked analytics box at sign-up (P2-07); absent = no. */
  analyticsConsent: z.boolean().optional(),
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
/** "Something went wrong": what a person sends the owner from inside the app (docs/adr/0073). */
export const ProblemRequest = z.strictObject({
  message: z.string().trim().min(5).max(1000),
  /** The page's path, without its query. */
  page: z.string().min(1).max(200).startsWith('/'),
  /** The browser, the size of its window, and the last error it saw, if any. */
  browser: z.string().max(300),
  screen: z.string().max(20),
  lastError: z.string().max(500).optional(),
});
export type ProblemRequest = z.infer<typeof ProblemRequest>;
export const AdminProblemsResponse = z.strictObject({
  problems: z.array(
    z.strictObject({
      problemId: z.int().positive(),
      userName: z.string(),
      /** The league whose page it was, if it was one. */
      leagueName: z.string().nullable(),
      message: z.string(),
      page: z.string(),
      browser: z.string(),
      screen: z.string(),
      lastError: z.string().nullable(),
      sentAt: EpochMs,
    }),
  ),
});
export type AdminProblemsResponse = z.infer<typeof AdminProblemsResponse>;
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
      auctionSet: z.int(),
      setCode: z.string(),
      basePriceLakh: z.int(),
      isOverseas: z.boolean(),
      isCapped: z.boolean(),
      battingHand: z.enum(['L', 'R']),
      bowlingStyle: z.enum(['PACE', 'SPIN']).nullable(),
      currentIplTeam: z.string().nullable(),
    }),
  ),
});
export const RenamePlayerRequest = z.strictObject({ name: z.string().trim().min(2).max(60) });
export const EditPlayerRequest = z.strictObject({
  name: z.string().trim().min(2).max(60),
  role: Role,
  auctionSet: z.int().min(1),
  basePriceLakh: z.int().min(30),
});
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
/** A player in a trade: who he is and the contract price he carries (lakh). */
const TradePlayerView = z.strictObject({
  playerId: PlayerId,
  name: z.string(),
  role: Role,
  isOverseas: z.boolean(),
  price: Lakh,
});
/** One offer: `from` gives `give` and receives `take` from `to`. */
export const TradeOffer = z.strictObject({
  tradeId: Uuid,
  from: FranchiseId,
  to: FranchiseId,
  give: z.array(TradePlayerView).min(1).max(25),
  take: z.array(TradePlayerView).min(1).max(25),
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'VOID']),
  createdAt: EpochMs,
  decidedAt: EpochMs.nullable(),
});
/**
 * GET /api/seasons/:id/trades (owner decisions, 20 December 2026; docs/adr/0065): the trade window
 * after the auction. Squads of the franchises with a human owner (only they trade); my offers in
 * and out; every completed trade.
 */
export const TradesView = z.strictObject({
  seasonNo: SeasonNo,
  status: z.enum(['OPEN', 'CLOSED']),
  /** When the window closes by itself (48 hours after it opens). */
  deadline: EpochMs.nullable(),
  /** The season purse; a franchise's purse is this less its players' prices. */
  seasonPurse: Lakh,
  myFranchise: FranchiseId.nullable(),
  squads: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        purse: z.int(),
        players: z.array(TradePlayerView).max(25),
      }),
    )
    .max(10),
  trades: z.array(TradeOffer).max(500),
});
export const TradeOfferRequest = z.strictObject({
  toFranchiseId: FranchiseId,
  give: z.array(PlayerId).min(1).max(25),
  take: z.array(PlayerId).min(1).max(25),
});
export const TradeAnswerRequest = z.strictObject({
  answer: z.enum(['ACCEPT', 'DECLINE', 'WITHDRAW']),
});
export const TradeAnswerResponse = z.strictObject({
  status: z.enum(['ACCEPTED', 'DECLINED', 'WITHDRAWN']),
});
export const RetentionSubmitRequest = z.strictObject({ playerIds: z.array(PlayerId).max(25) });
export const RetentionSubmitResponse = z.strictObject({ playerIds: z.array(PlayerId), cost: Lakh });

// Matchdays (P4-03; docs/adr/0043): lineups, the ready check and results of the league stage.
export const Lineup = z.strictObject({
  /** The XI in batting order. */
  battingOrder: z.array(PlayerId).length(11),
  substitutes: z.array(PlayerId).max(5),
  captainId: PlayerId,
  keeperId: PlayerId,
});
export const LineupSource = z.enum(['OWNER', 'LAST', 'AI']);
const Score = z.strictObject({
  runs: z.int().min(0),
  wickets: z.int().min(0).max(10),
  /** Fair balls faced. */
  balls: z.int().min(0).max(120),
});
export const MatchSummary = z.strictObject({
  matchNo: z.int().min(1).max(44),
  matchday: z.int().min(1).max(13),
  /** LEAGUE, or the playoff (P4-04). */
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  /** The league stage's table; null for a playoff. */
  table: z.enum(['A', 'B']).nullable(),
  home: FranchiseId,
  away: FranchiseId,
  /** Who batted first. */
  battedFirst: FranchiseId,
  homeScore: Score,
  awayScore: Score,
  /** null: no result (an abandoned match). */
  winner: FranchiseId.nullable(),
  byRuns: z.int().min(0).nullable(),
  byWickets: z.int().min(0).max(10).nullable(),
  /** Tied, then won in the Super Over. */
  superOver: z.boolean(),
  /** Hand cricket: still tied after 3 Super Overs, won on a coin toss. */
  coinToss: z.boolean().optional(),
  /** Overs a side, if not 20: a match in 3D (docs/adr/0110). */
  overs: z.int().min(1).max(20).optional(),
  homeLineup: LineupSource,
  awayLineup: LineupSource,
  /** The owner was not ready, so the AI covered the side. */
  homeCovered: z.boolean(),
  awayCovered: z.boolean(),
});
export const MatchesView = z.strictObject({
  seasonNo: SeasonNo,
  status: z.enum(['NOT_STARTED', 'RUNNING', 'PAUSED', 'DONE']),
  matchday: z.int().min(0).max(13),
  /** League matchdays plus the 3 playoff matchdays (P4-04). */
  matchdays: z.int().min(0).max(13),
  /** The league stage's matchdays; later ones are the playoffs. */
  leagueMatchdays: z.int().min(0).max(10),
  /** PLAYING (P4-05): tactical matches are under way; the matchday waits for them. */
  step: z.enum(['LINEUPS', 'READY', 'PLAYING']).nullable(),
  /** When the step ends; null while paused or not running. */
  deadline: EpochMs.nullable(),
  /** Human owners with a match on this matchday, and how many have submitted or are ready. */
  playing: z.int().min(0).max(10),
  submitted: z.int().min(0).max(10),
  ready: z.int().min(0).max(10),
  /** My franchise's part; null for a league with no franchise of mine. */
  me: z
    .strictObject({
      franchiseId: FranchiseId,
      /** Today's fixture, if I play on this matchday. */
      fixture: z
        .strictObject({
          matchNo: z.int().min(1).max(44),
          opponent: FranchiseId,
          home: z.boolean(),
          stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
        })
        .nullable(),
      squad: z.array(
        z.strictObject({
          playerId: PlayerId,
          name: z.string(),
          role: Role,
          isOverseas: z.boolean(),
        }),
      ),
      /** The lineup I submitted for this matchday, or the one that will be used if I do not. */
      lineup: Lineup.nullable(),
      lineupSource: LineupSource.nullable(),
      isReady: z.boolean(),
      /** How I chose to play at the ready check (P4-05). */
      mode: z.enum(['TACTICAL', 'QUICK', 'THREED']).nullable(),
    })
    .nullable(),
  results: z.array(MatchSummary),
  /** Matches being played over by over now (P4-05). */
  live: z.array(
    z.strictObject({
      matchNo: z.int().min(1).max(44),
      home: FranchiseId,
      away: FranchiseId,
      /** Played in 3D; left out for hand cricket. */
      game: z.literal('THREED').optional(),
    }),
  ),
});
export const LineupResponse = z.strictObject({ lineup: Lineup });

// The tactical match center (P4-05; docs/adr/0045).
export const ReadyRequest = z.strictObject({ mode: z.enum(['TACTICAL', 'QUICK', 'THREED']) });
export const BattingIntent = z.enum(['DEFEND', 'NORMAL', 'ATTACK']);
export const CallRequest = z.strictObject({
  /** The window being answered, so a late click is refused rather than applied to the next over. */
  innings: z.int().min(1).max(2),
  over: z.int().min(0).max(19),
  intent: BattingIntent.optional(),
  bowler: PlayerId.optional(),
  /** A swap, HOLD (keep the AI from making one at the innings break), or nothing. */
  impact: z.union([z.strictObject({ in: PlayerId, out: PlayerId }), z.literal('HOLD')]).optional(),
});
const LivePlayer = z.strictObject({ playerId: PlayerId, name: z.string() });
export const HandTossRequest = z.strictObject({
  call: z.enum(['HEADS', 'TAILS']).optional(),
  choseTo: z.enum(['BAT', 'BOWL']).optional(),
});
export type HandTossRequest = z.infer<typeof HandTossRequest>;

export const HandPickRequest = z.strictObject({
  ball: z.int().min(0),
  pick: z.int().min(1).max(6),
  /** With my star bowling: his one danger ball (docs/adr/0085). */
  danger: z.boolean().optional(),
});
export type HandPickRequest = z.infer<typeof HandPickRequest>;

export const HandBowlerRequest = z.strictObject({
  bowler: PlayerId,
});
export type HandBowlerRequest = z.infer<typeof HandBowlerRequest>;

/** During the match (docs/adr/0081): the batters still to come in their new order, or the Impact Player. */
export const HandTeamRequest = z
  .strictObject({
    order: z.array(PlayerId).min(1).max(12).optional(),
    impact: z.strictObject({ in: PlayerId, out: PlayerId }).optional(),
  })
  .refine((b) => (b.order === undefined) !== (b.impact === undefined), {
    message: 'Send an order or an Impact swap.',
  });
export type HandTeamRequest = z.infer<typeof HandTeamRequest>;
const HandPlayer = z.strictObject({ playerId: PlayerId, name: z.string(), bowls: z.boolean() });

/** The best player of one match, with his figures in it (docs/adr/0070). */
export const PlayerOfMatch = z.strictObject({
  playerId: PlayerId,
  name: z.string(),
  franchiseId: FranchiseId,
  batted: z.boolean(),
  runs: z.int().min(0),
  balls: z.int().min(0),
  out: z.boolean(),
  ballsBowled: z.int().min(0),
  runsConceded: z.int().min(0),
  wickets: z.int().min(0),
});
export type PlayerOfMatch = z.infer<typeof PlayerOfMatch>;

/** One bonus a match: BAT, his first out does not count; BOWL, a danger ball; BOTH, whichever is first. */
const Star = z.strictObject({
  playerId: PlayerId,
  kind: z.enum(['PRICE', 'FORM']),
  bonus: z.enum(['BAT', 'BOWL', 'BOTH']),
});
export type Star = z.infer<typeof Star>;

export const HandView = z.strictObject({
  matchNo: z.int().min(1).max(100),
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  home: FranchiseId,
  away: FranchiseId,
  status: z.enum(['TOSS_CALL', 'TOSS_CHOICE', 'PLAYING', 'DONE']),
  paused: z.boolean(),
  deadline: EpochMs.nullable(),
  myFranchise: FranchiseId.nullable(),
  myTurn: z.enum(['CALL', 'CHOOSE', 'BAT', 'BOWL']).nullable(),
  myPick: z.int().min(1).max(6).nullable(),
  ball: z.int().min(0),
  toss: z.strictObject({
    caller: FranchiseId,
    call: z.enum(['HEADS', 'TAILS']).nullable(),
    coin: z.enum(['HEADS', 'TAILS']).nullable(),
    winner: FranchiseId.nullable(),
    choseTo: z.enum(['BAT', 'BOWL']).nullable(),
  }),
  innings: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      runs: z.int().min(0),
      wickets: z.int().min(0).max(10),
      legalBalls: z.int().min(0),
      batting: z
        .array(
          z.strictObject({
            playerId: PlayerId,
            name: z.string(),
            runs: z.int().min(0),
            balls: z.int().min(0),
            out: z.boolean(),
          }),
        )
        .optional(),
      bowling: z
        .array(
          z.strictObject({
            playerId: PlayerId,
            name: z.string(),
            legalBalls: z.int().min(0),
            runs: z.int().min(0),
            wickets: z.int().min(0),
          }),
        )
        .optional(),
    }),
  ),
  next: z
    .strictObject({
      innings: z.union([z.literal(1), z.literal(2)]),
      over: z.int().min(0).max(19),
      legalInOver: z.int().min(0).max(5),
      batting: FranchiseId,
      fielding: FranchiseId,
      striker: z.strictObject({
        playerId: PlayerId,
        name: z.string(),
        runs: z.int().min(0),
        balls: z.int().min(0),
      }),
      nonStriker: z.strictObject({
        playerId: PlayerId,
        name: z.string(),
        runs: z.int().min(0),
        balls: z.int().min(0),
      }),
      bowler: z.strictObject({
        playerId: PlayerId,
        name: z.string(),
        legalBalls: z.int().min(0),
        runs: z.int().min(0),
        wickets: z.int().min(0),
      }),
      bowlerCalled: z.boolean(),
      bowlerOptions: z.array(z.strictObject({ playerId: PlayerId, name: z.string() })),
      freeHit: z.boolean(),
      allowed: z.array(z.int().min(1).max(6)),
      /** My bowler may bowl his danger ball now; left out otherwise. */
      danger: z.boolean().optional(),
    })
    .nullable(),
  lastBall: z
    .strictObject({
      bat: z.int().min(1).max(6).nullable(),
      bowl: z.int().min(1).max(6).nullable(),
      text: z.string(),
      /** A star batter's first "out", which did not count. */
      dropped: z.strictObject({ playerId: PlayerId, name: z.string() }).optional(),
      /** It was a star bowler's danger ball. */
      danger: z.boolean().optional(),
    })
    .nullable(),
  /** Both sides' stars (docs/adr/0085): PRICE, among the 3 dearest; FORM, in form. */
  stars: z.array(Star.extend({ used: z.boolean() })),
  /** Franchises the computer plays for now, as their owners stopped answering; left out if none. */
  computerFor: z.array(FranchiseId).optional(),
  /** Once the match is over. */
  playerOfMatch: PlayerOfMatch.optional(),
  /** What I may change in my side now, while I play the match (docs/adr/0081). */
  team: z
    .strictObject({
      /** My batters still to come, in order; a new batter too until his first ball. */
      waiting: z.array(HandPlayer),
      impact: z.strictObject({
        used: z.strictObject({ in: HandPlayer, out: HandPlayer }).nullable(),
        /** Whom each substitute may replace; empty in mid-over, once used, or with no substitute. */
        options: z.array(z.strictObject({ in: HandPlayer, outs: z.array(HandPlayer) })),
      }),
    })
    .optional(),
  /** Overs a side in a quick match; left out for 20. */
  overs: z.int().min(1).max(20).optional(),
});
export type HandView = z.infer<typeof HandView>;

// A tournament match in 3D (docs/adr/0110). The words are those of @arena/cricket-physics.
const Cm = z.int().min(-2000).max(2000);
export const TimedBowl = z.strictObject({
  kind: z.enum([
    'FAST',
    'MEDIUM',
    'SLOWER',
    'YORKER',
    'INSWING',
    'OUTSWING',
    'SPIN',
    'FLIGHTED',
    'QUICKER',
    'OFF_BREAK',
    'CARROM',
    'ARM_BALL',
    'LEG_BREAK',
    'GOOGLY',
    'FLIPPER',
    'LEFT_SPIN',
    'WRIST_SPIN',
    'WRIST_GOOGLY',
  ]),
  length: z.enum(['SHORT', 'GOOD', 'FULL']),
  at: z.strictObject({ x: Cm, len: Cm }),
  kph: z.int().min(0).max(300),
  much: z.int().min(0).max(1000),
  /** Over the line with his front foot: a no-ball. */
  overstep: z.literal(true).optional(),
  round: z.literal(true).optional(),
  bowler: PlayerId.optional(),
  field: z
    .array(z.strictObject({ aim: z.int().min(-180).max(180), far: z.int().min(0).max(1000) }))
    .max(9)
    .optional(),
});
export const TimedBat = z.strictObject({
  shot: z.enum(['BIG', 'GROUND', 'BLOCK', 'SWEEP', 'BEHIND', 'ACROSS']),
  way: z.enum(['LEFT', 'RIGHT']),
  /** How late the swing was, ms; negative: early. */
  deltaMs: z.int().min(-20_000).max(20_000),
  aim: z.int().min(-180).max(180).optional(),
});
const Computer = z.literal('COMPUTER');
const Impact = z.strictObject({ in: PlayerId, out: PlayerId });
/** One ball as it was played: what the bowler sent, what the batter did, and whether somebody asked for a review. */
export const TimedPlayed = z.strictObject({
  bowl: z.union([TimedBowl, Computer]).optional(),
  bat: z.union([TimedBat, Computer]).nullable().optional(),
  review: z.literal(true).optional(),
  /** The two who open the innings, and who comes in if this ball is a wicket (docs/adr/0111). */
  openers: z.array(PlayerId).length(2).optional(),
  next: PlayerId.optional(),
  /** Who came in after the wicket before it (0: the next in the order), and Impact Players (docs/adr/0112). */
  comes: z.int().min(0).optional(),
  impact: z.array(Impact).max(2).optional(),
});
/** My part of ball number `ball`. bat null: no shot. review: my answer to an LBW decision, asked for or not. */
export const TimedMoveRequest = z.strictObject({
  ball: z.int().min(0).max(1000),
  bowl: TimedBowl.optional(),
  bat: TimedBat.nullable().optional(),
  review: z.boolean().optional(),
  /** With my bat: my openers (against the computer, on the first ball), and who comes in after a wicket. */
  openers: z.array(PlayerId).length(2).optional(),
  next: PlayerId.optional(),
  /** After a wicket: who comes in. Against the computer with my bat, between two owners by itself. */
  comes: PlayerId.optional(),
  /** My Impact Player. Against the computer with my ball, between two owners by itself. */
  impact: Impact.optional(),
});
export type TimedMoveRequest = z.infer<typeof TimedMoveRequest>;
/** My call, or, once I have won it, what we do first. */
export const TimedTossRequest = z.union([
  z.strictObject({ call: z.enum(['HEADS', 'TAILS']) }),
  z.strictObject({ choseTo: z.enum(['BAT', 'BOWL']) }),
]);
export type TimedTossRequest = z.infer<typeof TimedTossRequest>;
export const TimedPauseRequest = z.strictObject({ paused: z.boolean() });
const TimedMan = z.strictObject({
  id: PlayerId,
  name: z.string(),
  role: Role,
  star: z.boolean(),
  style: z
    .enum(['PACE', 'LEFT_PACE', 'OFF', 'LEG', 'LEFT_ORTHODOX', 'LEFT_WRIST', 'SPIN'])
    .optional(),
  lefty: z.boolean().optional(),
  overseas: z.boolean().optional(),
});
export const TimedView = z.strictObject({
  matchNo: z.int().min(1).max(44),
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  home: FranchiseId,
  away: FranchiseId,
  status: z.enum(['TOSS', 'PLAYING', 'DONE']),
  paused: z.boolean(),
  /** Only between two owners: when the one we wait for is late. */
  deadline: EpochMs.nullable(),
  myFranchise: FranchiseId,
  /** The owners who play it: one (against the computer) or two. */
  humans: z.array(FranchiseId).min(1).max(2),
  /** CALL: heads or tails. TOSS: I won it. NEXT: who comes in after a wicket. */
  myTurn: z.enum(['CALL', 'TOSS', 'NEXT', 'BAT', 'BOWL', 'REVIEW']).nullable(),
  toss: z.strictObject({
    /** Null in a match begun before there was a call. */
    caller: FranchiseId.nullable(),
    call: z.enum(['HEADS', 'TAILS']).nullable(),
    coin: z.enum(['HEADS', 'TAILS']).nullable(),
    winner: FranchiseId.nullable(),
    choseTo: z.enum(['BAT', 'BOWL']).nullable(),
  }),
  /** An owner paused the match: who, and when it goes on by itself. */
  pause: z.strictObject({ by: FranchiseId, until: EpochMs }).nullable(),
  /** The computer's bowlers overstep now and then. */
  noBalls: z.boolean(),
  surface: z.enum(['NORMAL', 'FLAT', 'GREEN', 'DRY']),
  seed: z.int().min(0),
  overs: z.int().min(1).max(20),
  sides: z
    .array(
      z.strictObject({
        franchiseId: FranchiseId,
        bat: z.array(TimedMan).length(11),
        bowl: z.array(TimedMan).min(2).max(11),
        subs: z.array(TimedMan).max(5).optional(),
        captain: PlayerId.optional(),
      }),
    )
    .length(2),
  /** Every ball so far. */
  played: z.array(TimedPlayed),
  /** Between two owners: what has been sent for the ball being played. */
  pending: TimedPlayed.nullable(),
  /** Owners the computer plays for now, as they stopped answering. */
  computerFor: z.array(FranchiseId),
  innings: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      runs: z.int().min(0),
      wickets: z.int().min(0).max(10),
      balls: z.int().min(0),
    }),
  ),
  /** 0: the match itself; 1 to 3: that Super Over. */
  superOver: z.int().min(0).max(3),
  winner: FranchiseId.nullable(),
});
export type TimedView = z.infer<typeof TimedView>;

/**
 * Quick matches (docs/adr/0072): 5 overs a side with the squads as they are, outside the season:
 * nothing about them is stored in the database. host: who started it.
 */
export const QuickMatch = z.strictObject({
  host: FranchiseId,
  guest: FranchiseId,
  status: z.enum(['INVITED', 'PLAYING', 'DONE']),
  createdAt: EpochMs,
});
export type QuickMatch = z.infer<typeof QuickMatch>;
export const QuickMatches = z.strictObject({ matches: z.array(QuickMatch) });
export type QuickMatches = z.infer<typeof QuickMatches>;
export const QuickStartRequest = z.strictObject({ opponent: FranchiseId });

/** My record against each friend in this league (docs/adr/0072), most matches first. */
export const Rivals = z.strictObject({
  rivals: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      ownerName: z.string(),
      played: z.int().min(0),
      won: z.int().min(0),
      lost: z.int().min(0),
      /** The latest matches first, at most 5: true for a win. */
      form: z.array(z.boolean()),
    }),
  ),
});
export type Rivals = z.infer<typeof Rivals>;

/** Match predictions (docs/adr/0074): points only. */
const PredictedMatch = {
  matchNo: z.int().min(1).max(44),
  matchday: z.int().min(1).max(13),
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  home: FranchiseId,
  away: FranchiseId,
  /** My pick, if I made one. */
  mine: FranchiseId.nullable(),
};
export const Predictions = z.strictObject({
  seasonNo: SeasonNo,
  /** Not started: I may pick or change my pick. Others' picks are not told. */
  open: z.array(
    z.strictObject({
      ...PredictedMatch,
      /** My team plays, and is the only one I can back. */
      onlyTeam: FranchiseId.nullable(),
    }),
  ),
  /** Started or over, and somebody picked: everyone's picks. */
  closed: z.array(
    z.strictObject({
      ...PredictedMatch,
      winner: FranchiseId.nullable(),
      picks: z.array(
        z.strictObject({ ownerName: z.string(), pick: FranchiseId, isMe: z.boolean() }),
      ),
    }),
  ),
  /** The season's leaderboard, best first; equal points share a rank. */
  table: z.array(
    z.strictObject({
      ownerName: z.string(),
      isMe: z.boolean(),
      points: z.int().min(0),
      right: z.int().min(0),
      picked: z.int().min(0),
      rank: z.int().min(1),
    }),
  ),
});
export type Predictions = z.infer<typeof Predictions>;
export const PredictionRequest = z.strictObject({ pick: FranchiseId });

export const LiveView = z.strictObject({
  matchNo: z.int().min(1).max(44),
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  home: FranchiseId,
  away: FranchiseId,
  /** Franchises whose owners play this match over by over. */
  tactical: z.array(FranchiseId),
  status: z.enum(['LIVE', 'DONE']),
  /** The innings so far: first, then second. */
  innings: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      runs: z.int().min(0),
      wickets: z.int().min(0).max(10),
      balls: z.int().min(0).max(120),
    }),
  ),
  target: z.int().min(1).nullable(),
  /** The call window now; null once the match is over. */
  window: z
    .strictObject({
      innings: z.int().min(1).max(2),
      over: z.int().min(0).max(19),
      deadline: EpochMs,
      batting: FranchiseId,
      fielding: FranchiseId,
    })
    .nullable(),
  atCrease: z.array(
    z.strictObject({
      playerId: PlayerId,
      name: z.string(),
      runs: z.int().min(0),
      balls: z.int().min(0),
    }),
  ),
  /** The last two overs, ball by ball, newest last ("4", "W", "1wd", ...). */
  recent: z.array(z.strictObject({ innings: z.int(), over: z.int(), balls: z.array(z.string()) })),
  /** My part, if I play this match over by over. */
  me: z
    .strictObject({
      franchiseId: FranchiseId,
      role: z.enum(['BAT', 'BOWL']).nullable(),
      confirmed: z.boolean(),
      bowlers: z.array(
        z.strictObject({
          playerId: PlayerId,
          name: z.string(),
          overs: z.int().min(0).max(4),
          allowed: z.boolean(),
        }),
      ),
      aiBowler: PlayerId.nullable(),
      impact: z.strictObject({
        used: z.boolean(),
        substitutes: z.array(LivePlayer),
        replaceable: z.array(LivePlayer),
      }),
    })
    .nullable(),
  result: MatchSummary.nullable(),
});

// The table, playoffs and caps (P4-04; docs/adr/0044): GET /api/seasons/:id/table.
export const TableRow = z.strictObject({
  position: z.int().min(1).max(5),
  franchiseId: FranchiseId,
  played: z.int().min(0),
  won: z.int().min(0),
  lost: z.int().min(0),
  noResult: z.int().min(0),
  points: z.int().min(0),
  /** Net run rate in runs per over, 3 decimals, as published (0.512, -0.300). */
  nrr: z.string(),
  /** In the top 2 once the league stage is over. */
  qualified: z.boolean(),
});
const PlayoffMatch = z.strictObject({
  stage: z.enum(['Q1', 'ELIM', 'Q2', 'FINAL']),
  matchNo: z.int().min(1).max(44),
  home: FranchiseId,
  away: FranchiseId,
  winner: FranchiseId.nullable(),
});
const CapEntry = z.strictObject({
  playerId: PlayerId,
  name: z.string(),
  franchiseId: FranchiseId,
  innings: z.int().min(0),
  runs: z.int().min(0),
  balls: z.int().min(0),
  fours: z.int().min(0),
  sixes: z.int().min(0),
  ballsBowled: z.int().min(0),
  runsConceded: z.int().min(0),
  wickets: z.int().min(0),
  /** Dot balls bowled (P4-06). */
  dots: z.int().min(0),
  /** MVP points in tenths: 35 a wicket, 35 a six, 25 a four, 10 a dot ball (P4-06). */
  mvpTenths: z.int().min(0),
  /** Holds the cap now (more than one when shared). */
  holder: z.boolean(),
});
export const SeasonTable = z.strictObject({
  seasonNo: SeasonNo,
  /** Table A and Table B; null before the season has fixtures. */
  tables: z.strictObject({ A: z.array(TableRow), B: z.array(TableRow) }).nullable(),
  leagueDone: z.boolean(),
  /** #1 to #4 once the league stage is over. */
  seeds: z.array(FranchiseId).length(4).nullable(),
  playoffs: z.array(PlayoffMatch),
  champion: FranchiseId.nullable(),
  runnerUp: FranchiseId.nullable(),
  orangeCap: z.array(CapEntry),
  purpleCap: z.array(CapEntry),
  /** P4-06: the Most Sixes and MVP races (top 5). */
  mostSixes: z.array(CapEntry),
  mvp: z.array(CapEntry),
  /** The awards, once the season is archived (shared awards have a row per player). */
  awards: z.array(
    z.strictObject({
      award: z.enum(['CHAMPION', 'RUNNER_UP', 'ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']),
      franchiseId: FranchiseId,
      playerId: PlayerId.nullable(),
      name: z.string().nullable(),
      /** Runs, wickets, sixes or MVP points. */
      value: z.number().nullable(),
    }),
  ),
});

// The season's story (docs/adr/0075): GET /api/seasons/:id/highlights.
const Milestone = z.strictObject({
  kind: z.enum(['FIFTY', 'HUNDRED', 'FIVE_WICKETS', 'HAT_TRICK']),
  playerId: PlayerId,
  name: z.string(),
  franchiseId: FranchiseId,
  opponent: FranchiseId,
  matchNo: z.int().min(1).max(44),
  stage: z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']),
  /** "73* (41)" or "5/22"; a hat-trick has none. */
  figures: z.string().nullable(),
});
export const Highlights = z.strictObject({
  seasonNo: SeasonNo,
  myFranchise: FranchiseId,
  /** What each team still needs for the playoffs; empty before the first result. */
  race: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      table: z.enum(['A', 'B']),
      status: z.enum(['THROUGH', 'OUT', 'RACE']),
      left: z.int().min(0).max(8),
      /** Wins that make sure of a place; null: they depend on others. */
      winsNeeded: z.int().min(0).max(8).nullable(),
      canLose: z.int().min(0).max(8),
    }),
  ),
  /** The latest match first. */
  milestones: z.array(Milestone),
  /** The best XI, once the season is over. */
  team: z.array(
    z.strictObject({
      playerId: PlayerId,
      name: z.string(),
      franchiseId: FranchiseId,
      role: Role,
      isOverseas: z.boolean(),
      runs: z.int().min(0),
      wickets: z.int().min(0),
      mvpTenths: z.int().min(0),
    }),
  ),
});
export type Highlights = z.infer<typeof Highlights>;

// Before a match (docs/adr/0077): GET /api/seasons/:id/scouting. Only this league's own matches.
const FormMatch = z.strictObject({
  batted: z.boolean(),
  runs: z.int().min(0),
  balls: z.int().min(0),
  out: z.boolean(),
  ballsBowled: z.int().min(0),
  runsConceded: z.int().min(0),
  wickets: z.int().min(0),
});
const TopPlayer = z.strictObject({
  playerId: PlayerId,
  name: z.string(),
  /** Runs, or wickets. */
  value: z.int().min(0),
  innings: z.int().min(0),
});
export const Scouting = z.strictObject({
  seasonNo: SeasonNo,
  /** My players' latest matches in this league, the newest first, at most 3; none yet: left out. */
  form: z.array(
    z.strictObject({
      playerId: PlayerId,
      matches: z.array(FormMatch).min(1).max(3),
      inForm: z.boolean(),
    }),
  ),
  /** My stars, if I play the next match ball by ball. */
  stars: z.array(Star),
  /** The lineup the AI would pick from my squad; null if it cannot field one. */
  suggested: Lineup.nullable(),
  /** Whom I meet on this matchday. */
  opponent: z
    .strictObject({
      franchiseId: FranchiseId,
      /** This season; null before a run or a wicket. */
      batter: TopPlayer.nullable(),
      bowler: TopPlayer.nullable(),
      /** Their results this season, the newest first, at most 3. */
      results: z
        .array(z.strictObject({ opponent: FranchiseId, won: z.boolean().nullable() }))
        .max(3),
      /** Every match between our two teams in this league's seasons. */
      record: z.strictObject({
        played: z.int().min(0),
        won: z.int().min(0),
        lost: z.int().min(0),
      }),
    })
    .nullable(),
});
export type Scouting = z.infer<typeof Scouting>;

// History screens for matches (P4-08; docs/adr/0048): a match's scorecard and ball-by-ball, from
// the database or the season's archive file, and the league's trophy cabinet. Members only.
const CardPlayer = z.strictObject({ playerId: PlayerId, name: z.string() });
const MatchStage = z.enum(['LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL']);
export const Scorecard = z.strictObject({
  seasonNo: SeasonNo,
  matchNo: z.int().min(1).max(44),
  matchday: z.int().min(1).max(13),
  stage: MatchStage,
  table: z.enum(['A', 'B']).nullable(),
  home: FranchiseId,
  away: FranchiseId,
  toss: z.strictObject({ winner: FranchiseId, choseTo: z.enum(['BAT', 'BOWL']) }),
  summary: MatchSummary,
  playerOfMatch: PlayerOfMatch.optional(),
  /** Each side's captain and wicketkeeper (labels; owner decision, P4-03). */
  captains: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      captain: CardPlayer.nullable(),
      keeper: CardPlayer.nullable(),
    }),
  ),
  innings: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      runs: z.int().min(0),
      wickets: z.int().min(0).max(10),
      balls: z.int().min(0).max(120),
      extras: z.strictObject({
        wides: z.int().min(0),
        noballs: z.int().min(0),
        byes: z.int().min(0),
        legbyes: z.int().min(0),
      }),
      batting: z.array(
        z.strictObject({
          playerId: PlayerId,
          name: z.string(),
          runs: z.int().min(0),
          balls: z.int().min(0),
          fours: z.int().min(0),
          sixes: z.int().min(0),
          /** How out ("lbw b Bowler", "run out"); null: not out. */
          out: z.string().nullable(),
        }),
      ),
      didNotBat: z.array(CardPlayer),
      bowling: z.array(
        z.strictObject({
          playerId: PlayerId,
          name: z.string(),
          balls: z.int().min(0),
          runs: z.int().min(0),
          wickets: z.int().min(0),
          wides: z.int().min(0),
          noballs: z.int().min(0),
        }),
      ),
      fallOfWickets: z.array(
        z.strictObject({
          wicket: z.int().min(1).max(10),
          runs: z.int().min(0),
          balls: z.int().min(0),
          player: CardPlayer,
        }),
      ),
      /** Ball by ball, over by over ("4", "W", "1wd", ...). */
      overs: z.array(
        z.strictObject({
          over: z.int().min(0).max(19),
          bowler: CardPlayer,
          balls: z.array(z.string()),
          runs: z.int().min(0),
        }),
      ),
    }),
  ),
  impact: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      in: CardPlayer,
      out: CardPlayer,
      innings: z.int().min(1).max(2),
      over: z.int().min(0).max(19),
      /** During that over, after a wicket; otherwise before it. */
      afterWicket: z.boolean().optional(),
    }),
  ),
  /** Stars' bonuses used in a match played ball by ball; left out if none. */
  bonuses: z
    .array(
      z.strictObject({
        player: CardPlayer,
        kind: z.enum(['DROPPED', 'DANGER']),
        innings: z.int().min(1).max(2),
        over: z.int().min(0).max(19),
      }),
    )
    .optional(),
  superOvers: z.array(
    z.strictObject({
      innings: z.array(
        z.strictObject({
          franchiseId: FranchiseId,
          runs: z.int().min(0),
          wickets: z.int().min(0),
          balls: z.array(z.string()),
        }),
      ),
    }),
  ),
});
const AwardEntry = z.strictObject({
  award: z.enum(['CHAMPION', 'RUNNER_UP', 'ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']),
  franchiseId: FranchiseId,
  playerId: PlayerId.nullable(),
  name: z.string().nullable(),
  value: z.number().nullable(),
});
export const TrophyCabinet = z.strictObject({
  /** Every archived season with its awards, newest first. */
  seasons: z.array(z.strictObject({ seasonNo: SeasonNo, awards: z.array(AwardEntry) })),
  /** Titles and runner-up places by franchise, most titles first. */
  titles: z.array(
    z.strictObject({
      franchiseId: FranchiseId,
      champion: z.int().min(0),
      runnerUp: z.int().min(0),
    }),
  ),
});

/**
 * A player's career inside the league (README "History"; P5-03; docs/adr/0051): his Arena record
 * season by season, the season being played included and marked; the team, price and way he came
 * each season; the awards he won. Only this league's own records, never real IPL statistics.
 */
export const PlayerCareer = z.strictObject({
  player: PlayerSummary,
  /** All his seasons together; null before his first Arena match. */
  career: StatLine.nullable(),
  /** One row per season he played, oldest first; finished is false for the season being played. */
  seasons: z.array(
    StatLine.extend({ seasonNo: SeasonNo, franchiseId: FranchiseId, finished: z.boolean() }),
  ),
  /** The team that held him each season, with the price and how he came, oldest first. */
  squads: z.array(
    z.strictObject({
      seasonNo: SeasonNo,
      franchiseId: FranchiseId,
      price: Lakh,
      source: ContractSource,
    }),
  ),
  /** His awards (Orange Cap, Purple Cap, Most Sixes, MVP), oldest first. */
  awards: z.array(
    z.strictObject({
      seasonNo: SeasonNo,
      award: z.enum(['ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']),
      franchiseId: FranchiseId,
      value: z.number().nullable(),
    }),
  ),
});
/** Every player who has played in the league, with the totals the list sorts by (P5-03). */
export const LeaguePlayers = z.strictObject({
  players: z.array(
    z.strictObject({
      playerId: PlayerId,
      name: z.string().min(1).max(80),
      role: Role,
      isOverseas: z.boolean(),
      /** His latest team. */
      franchiseId: FranchiseId,
      seasons: z.int().positive(),
      matches: z.int().min(0),
      runs: z.int().min(0),
      wickets: z.int().min(0),
      sixes: z.int().min(0),
      mvpTenths: z.int().min(0),
    }),
  ),
});

export type LeagueSettings = z.infer<typeof LeagueSettings>;
export type LeagueSettingsPatch = z.infer<typeof LeagueSettingsPatch>;
export type CreateLeagueRequest = z.infer<typeof CreateLeagueRequest>;
export type CreateLeagueResponse = z.infer<typeof CreateLeagueResponse>;
export type JoinLeagueRequest = z.infer<typeof JoinLeagueRequest>;
export type JoinLeagueResponse = z.infer<typeof JoinLeagueResponse>;
export type MyLeaguesResponse = z.infer<typeof MyLeaguesResponse>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;
export type RotateRoomCodeResponse = z.infer<typeof RotateRoomCodeResponse>;
export type MeResponse = z.infer<typeof MeResponse>;
export type AnalyticsEvent = z.infer<typeof AnalyticsEvent>;
export type AnalyticsConsentRequest = z.infer<typeof AnalyticsConsentRequest>;
export type AdminAnalyticsResponse = z.infer<typeof AdminAnalyticsResponse>;
export type SeatResponse = z.infer<typeof SeatResponse>;
export type PublicConfigResponse = z.infer<typeof PublicConfigResponse>;
export type ScheduleSessionRequest = z.infer<typeof ScheduleSessionRequest>;
export type SessionsResponse = z.infer<typeof SessionsResponse>;
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;
export type PushSubscriptionRequest = z.infer<typeof PushSubscriptionRequest>;
export type FranchisesResponse = z.infer<typeof FranchisesResponse>;
export type LegalDocResponse = z.infer<typeof LegalDocResponse>;
export type LeagueDetailResponse = z.infer<typeof LeagueDetailResponse>;
export type SquadsResponse = z.infer<typeof SquadsResponse>;
export type AuctionPlayersResponse = z.infer<typeof AuctionPlayersResponse>;
export type HistorySeasonsResponse = z.infer<typeof HistorySeasonsResponse>;
export type SeasonHistoryResponse = z.infer<typeof SeasonHistoryResponse>;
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
export type TradeOffer = z.infer<typeof TradeOffer>;
export type TradesView = z.infer<typeof TradesView>;
export type TradeOfferRequest = z.infer<typeof TradeOfferRequest>;
export type TradeAnswerRequest = z.infer<typeof TradeAnswerRequest>;
export type Lineup = z.infer<typeof Lineup>;
export type LineupSource = z.infer<typeof LineupSource>;
export type MatchSummary = z.infer<typeof MatchSummary>;
export type MatchesView = z.infer<typeof MatchesView>;
export type SeasonTable = z.infer<typeof SeasonTable>;
export type LiveView = z.infer<typeof LiveView>;
export type Scorecard = z.infer<typeof Scorecard>;
export type TrophyCabinet = z.infer<typeof TrophyCabinet>;
export type PlayerCareer = z.infer<typeof PlayerCareer>;
export type LeaguePlayers = z.infer<typeof LeaguePlayers>;
export type CallRequest = z.infer<typeof CallRequest>;
export type TableRow = z.infer<typeof TableRow>;
export type RetentionSubmitRequest = z.infer<typeof RetentionSubmitRequest>;
