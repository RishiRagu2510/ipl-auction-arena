// Typed calls to the server's API (/api). Every reply is checked against the shared contract, so a
// server that sends something unexpected fails loudly here rather than deep in a screen.
import {
  AcceptTermsRequest,
  AdminAnalyticsResponse,
  AdminPlayersResponse,
  AdminProblemsResponse,
  AdminReportsResponse,
  AdminUsersResponse,
  AnalyticsConsentResponse,
  ApiError,
  AuctionAdvice,
  AuctionFinishResponse,
  AuctionPlayersResponse,
  AuditResponse,
  BanRequest,
  CallRequest,
  ChangePasswordRequest,
  ChatHistoryResponse,
  CompleteProfileRequest,
  CreateLeagueRequest,
  CreateLeagueResponse,
  EditPlayerRequest,
  type ErrorCode,
  FranchisesResponse,
  HandBowlerRequest,
  HandPickRequest,
  HandTeamRequest,
  HandTossRequest,
  HandView,
  Highlights,
  HistorySeasonsResponse,
  ImportPreview,
  ImportRequest,
  JoinLeagueRequest,
  JoinLeagueResponse,
  LeagueDetailResponse,
  LeaguePlayers,
  LeagueSettings,
  LeagueSettingsPatch,
  LegalDocResponse,
  Lineup,
  LineupResponse,
  LiveView,
  MatchesView,
  MeResponse,
  MuteRequest,
  MutesResponse,
  MyLeaguesResponse,
  NextSeasonResponse,
  NotificationPrefs,
  NotificationPrefsPatch,
  PlayerCareer,
  PredictionRequest,
  Predictions,
  ProblemRequest,
  PublicConfigResponse,
  PushSubscriptionRequest,
  QuickMatch,
  QuickMatches,
  QuickStartRequest,
  ReadyRequest,
  RenamePlayerRequest,
  RenameRequest,
  ReportMessageRequest,
  RetentionSubmitRequest,
  RetentionSubmitResponse,
  RetentionView,
  Rivals,
  RotateRoomCodeResponse,
  ScheduleSessionRequest,
  Scorecard,
  Scouting,
  SeasonHistoryResponse,
  SeasonTable,
  SeatResponse,
  SessionsResponse,
  SessionView,
  SquadsResponse,
  TimedMoveRequest,
  TimedPauseRequest,
  TimedTossRequest,
  TimedView,
  TradeAnswerRequest,
  TradeAnswerResponse,
  TradeOffer,
  TradeOfferRequest,
  TradesView,
  TrophyCabinet,
} from '@arena/contracts';
import type { z } from 'zod';

/** A refused request: the contract's error code and plain words for the person. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly freeFranchises?: number[],
  ) {
    super(message);
  }
}

export interface ApiOptions {
  /** Where the API is; '' for the same origin as the page. */
  base?: string;
  fetch?: typeof fetch;
}

export function createApi(o: ApiOptions = {}) {
  const base = o.base ?? '';
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function call<S extends z.ZodType>(
    method: string,
    path: string,
    schema: S | null,
    body?: unknown,
  ): Promise<z.infer<S>> {
    const res = await doFetch(`${base}/api${path}`, {
      method,
      credentials: base ? 'include' : 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    const json: unknown = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const e = ApiError.safeParse((json as { error?: unknown } | null)?.error);
      if (e.success)
        throw new ApiFailure(res.status, e.data.code, e.data.message, e.data.freeFranchises);
      throw new ApiFailure(res.status, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
    }
    return (schema ? schema.parse(json) : null) as z.infer<S>;
  }

  return {
    config: () => call('GET', '/config', PublicConfigResponse),
    franchises: () => call('GET', '/franchises', FranchisesResponse),
    legal: (doc: 'terms' | 'privacy') => call('GET', `/legal/${doc}`, LegalDocResponse),
    me: () => call('GET', '/me', MeResponse),
    acceptTerms: (b: z.infer<typeof AcceptTermsRequest>) =>
      call('PUT', '/me/terms', null, AcceptTermsRequest.parse(b)),
    completeProfile: (b: z.infer<typeof CompleteProfileRequest>) =>
      call('PUT', '/me/profile', null, CompleteProfileRequest.parse(b)),
    deleteAccount: () => call('DELETE', '/me', null),
    rename: (b: z.infer<typeof RenameRequest>) =>
      call('PUT', '/me/display-name', null, RenameRequest.parse(b)),
    setNotifications: (b: z.infer<typeof NotificationPrefsPatch>) =>
      call(
        'PUT',
        '/me/notification-preferences',
        NotificationPrefs,
        NotificationPrefsPatch.parse(b),
      ),
    subscribePush: (b: z.infer<typeof PushSubscriptionRequest>) =>
      call('POST', '/me/push-subscriptions', null, PushSubscriptionRequest.parse(b)),
    unsubscribePush: (endpoint: string) =>
      call('DELETE', '/me/push-subscriptions', null, { endpoint }),
    sessions: (id: string) => call('GET', `/leagues/${id}/sessions`, SessionsResponse),
    scheduleSession: (id: string, b: z.infer<typeof ScheduleSessionRequest>) =>
      call('POST', `/leagues/${id}/sessions`, SessionView, ScheduleSessionRequest.parse(b)),
    cancelSession: (id: string, sessionId: string) =>
      call('DELETE', `/leagues/${id}/sessions/${sessionId}`, null),
    setAnalyticsConsent: (consent: boolean) =>
      call('PUT', '/me/analytics-consent', AnalyticsConsentResponse, { consent }),
    myLeagues: () => call('GET', '/me/leagues', MyLeaguesResponse),
    createLeague: (b: z.infer<typeof CreateLeagueRequest>) =>
      call('POST', '/leagues', CreateLeagueResponse, CreateLeagueRequest.parse(b)),
    joinLeague: (b: z.infer<typeof JoinLeagueRequest>) =>
      call('POST', '/leagues/join', JoinLeagueResponse, JoinLeagueRequest.parse(b)),
    league: (id: string) => call('GET', `/leagues/${id}`, LeagueDetailResponse),
    history: (id: string) => call('GET', `/leagues/${id}/history`, HistorySeasonsResponse),
    seasonHistory: (id: string, seasonNo: number) =>
      call('GET', `/leagues/${id}/history/${seasonNo}`, SeasonHistoryResponse),
    updateSettings: (id: string, b: z.infer<typeof LeagueSettingsPatch>) =>
      call('PATCH', `/leagues/${id}/settings`, LeagueSettings, LeagueSettingsPatch.parse(b)),
    switchFranchise: (id: string, franchiseId: number) =>
      call('POST', `/leagues/${id}/franchise`, null, { franchiseId }),
    leave: (id: string) => call('POST', `/leagues/${id}/leave`, null),
    changePassword: (id: string, password: string) =>
      call('PUT', `/leagues/${id}/password`, null, ChangePasswordRequest.parse({ password })),
    rotateRoomCode: (id: string) =>
      call('POST', `/leagues/${id}/room-code/rotate`, RotateRoomCodeResponse),
    removeMember: (id: string, userId: string) =>
      call('DELETE', `/leagues/${id}/members/${userId}`, null),
    seat: (id: string) => call('POST', `/leagues/${id}/seat`, SeatResponse),
    squads: (id: string) => call('GET', `/leagues/${id}/squads`, SquadsResponse),
    auctionAdvice: (id: string) => call('GET', `/leagues/${id}/auction/advice`, AuctionAdvice),
    auctionPlayers: (id: string) =>
      call('GET', `/leagues/${id}/auction/players`, AuctionPlayersResponse),
    finishAuction: (id: string) =>
      call('POST', `/leagues/${id}/auction/finish`, AuctionFinishResponse),
    finishSeason: (id: string) => call('POST', `/leagues/${id}/seasons/finish`, null),
    nextSeason: (id: string) => call('POST', `/leagues/${id}/seasons`, NextSeasonResponse),
    retention: (seasonId: string) => call('GET', `/seasons/${seasonId}/retention`, RetentionView),
    submitRetention: (seasonId: string, playerIds: number[]) =>
      call(
        'PUT',
        `/seasons/${seasonId}/retention`,
        RetentionSubmitResponse,
        RetentionSubmitRequest.parse({ playerIds }),
      ),
    // Hand cricket and the toss
    hand: (seasonId: string, matchNo: number) =>
      call('GET', `/seasons/${seasonId}/hand/${matchNo}`, HandView),
    handToss: (seasonId: string, matchNo: number, b: z.infer<typeof HandTossRequest>) =>
      call('POST', `/seasons/${seasonId}/hand/${matchNo}/toss`, null, HandTossRequest.parse(b)),
    handPick: (seasonId: string, matchNo: number, ball: number, pick: number, danger?: boolean) =>
      call(
        'POST',
        `/seasons/${seasonId}/hand/${matchNo}/pick`,
        null,
        HandPickRequest.parse({ ball, pick, ...(danger ? { danger } : {}) }),
      ),
    handBowler: (seasonId: string, matchNo: number, bowler: number) =>
      call(
        'POST',
        `/seasons/${seasonId}/hand/${matchNo}/bowler`,
        null,
        HandBowlerRequest.parse({ bowler }),
      ),
    handTeam: (seasonId: string, matchNo: number, b: z.infer<typeof HandTeamRequest>) =>
      call('POST', `/seasons/${seasonId}/hand/${matchNo}/team`, null, HandTeamRequest.parse(b)),
    // A tournament match in 3D (docs/adr/0110)
    timed: (seasonId: string, matchNo: number) =>
      call('GET', `/seasons/${seasonId}/timed/${matchNo}`, TimedView),
    timedToss: (seasonId: string, matchNo: number, b: z.infer<typeof TimedTossRequest>) =>
      call('POST', `/seasons/${seasonId}/timed/${matchNo}/toss`, null, TimedTossRequest.parse(b)),
    timedPause: (seasonId: string, matchNo: number, paused: boolean) =>
      call(
        'POST',
        `/seasons/${seasonId}/timed/${matchNo}/pause`,
        null,
        TimedPauseRequest.parse({ paused }),
      ),
    timedMove: (seasonId: string, matchNo: number, b: z.infer<typeof TimedMoveRequest>) =>
      call('POST', `/seasons/${seasonId}/timed/${matchNo}/move`, null, TimedMoveRequest.parse(b)),
    timedBack: (seasonId: string, matchNo: number) =>
      call('POST', `/seasons/${seasonId}/timed/${matchNo}/back`, null),
    /** "Something went wrong" (docs/adr/0073). */
    reportProblem: (b: z.infer<typeof ProblemRequest>) =>
      call('POST', '/me/problems', null, ProblemRequest.parse(b)),
    // Quick matches (docs/adr/0072).
    quickMatches: (id: string) => call('GET', `/leagues/${id}/quick`, QuickMatches),
    startQuick: (id: string, opponent: number) =>
      call('POST', `/leagues/${id}/quick`, QuickMatch, QuickStartRequest.parse({ opponent })),
    acceptQuick: (id: string, host: number) =>
      call('POST', `/leagues/${id}/quick/${host}/accept`, null),
    endQuick: (id: string, host: number) => call('DELETE', `/leagues/${id}/quick/${host}`, null),
    quick: (id: string, host: number) => call('GET', `/leagues/${id}/quick/${host}`, HandView),
    quickToss: (id: string, host: number, b: z.infer<typeof HandTossRequest>) =>
      call('POST', `/leagues/${id}/quick/${host}/toss`, null, HandTossRequest.parse(b)),
    quickPick: (id: string, host: number, ball: number, pick: number, danger?: boolean) =>
      call(
        'POST',
        `/leagues/${id}/quick/${host}/pick`,
        null,
        HandPickRequest.parse({ ball, pick, ...(danger ? { danger } : {}) }),
      ),
    quickBowler: (id: string, host: number, bowler: number) =>
      call(
        'POST',
        `/leagues/${id}/quick/${host}/bowler`,
        null,
        HandBowlerRequest.parse({ bowler }),
      ),
    quickTeam: (id: string, host: number, b: z.infer<typeof HandTeamRequest>) =>
      call('POST', `/leagues/${id}/quick/${host}/team`, null, HandTeamRequest.parse(b)),
    rivals: (id: string) => call('GET', `/leagues/${id}/rivals`, Rivals),
    // The trade window after the auction (docs/adr/0065).
    trades: (seasonId: string) => call('GET', `/seasons/${seasonId}/trades`, TradesView),
    offerTrade: (seasonId: string, b: z.infer<typeof TradeOfferRequest>) =>
      call('POST', `/seasons/${seasonId}/trades`, TradeOffer, TradeOfferRequest.parse(b)),
    answerTrade: (tradeId: string, answer: z.infer<typeof TradeAnswerRequest>['answer']) =>
      call(
        'POST',
        `/trades/${tradeId}/answer`,
        TradeAnswerResponse,
        TradeAnswerRequest.parse({ answer }),
      ),
    closeTrades: (seasonId: string) => call('POST', `/seasons/${seasonId}/trades/close`, null),
    matches: (seasonId: string) => call('GET', `/seasons/${seasonId}/matches`, MatchesView),
    scorecard: (seasonId: string, matchNo: number) =>
      call('GET', `/seasons/${seasonId}/scorecard/${matchNo}`, Scorecard),
    trophies: (leagueId: string) => call('GET', `/leagues/${leagueId}/trophies`, TrophyCabinet),
    leaguePlayers: (leagueId: string) => call('GET', `/leagues/${leagueId}/players`, LeaguePlayers),
    career: (leagueId: string, playerId: number) =>
      call('GET', `/leagues/${leagueId}/players/${playerId}/career`, PlayerCareer),
    highlights: (seasonId: string) => call('GET', `/seasons/${seasonId}/highlights`, Highlights),
    scouting: (seasonId: string) => call('GET', `/seasons/${seasonId}/scouting`, Scouting),
    seasonTable: (seasonId: string) => call('GET', `/seasons/${seasonId}/table`, SeasonTable),
    // Match predictions (docs/adr/0074).
    predictions: (seasonId: string) => call('GET', `/seasons/${seasonId}/predictions`, Predictions),
    predict: (seasonId: string, matchNo: number, pick: number) =>
      call(
        'PUT',
        `/seasons/${seasonId}/predictions/${matchNo}`,
        null,
        PredictionRequest.parse({ pick }),
      ),
    startMatches: (seasonId: string) => call('POST', `/seasons/${seasonId}/matches/start`, null),
    pauseMatches: (seasonId: string, pause: boolean) =>
      call('POST', `/seasons/${seasonId}/matches/${pause ? 'pause' : 'resume'}`, null),
    submitLineup: (seasonId: string, lineup: z.infer<typeof Lineup>) =>
      call('PUT', `/seasons/${seasonId}/lineup`, LineupResponse, Lineup.parse(lineup)),
    ready: (seasonId: string, mode: 'TACTICAL' | 'QUICK' | 'THREED') =>
      call('POST', `/seasons/${seasonId}/ready`, null, ReadyRequest.parse({ mode })),
    live: (seasonId: string, matchNo: number) =>
      call('GET', `/seasons/${seasonId}/live/${matchNo}`, LiveView),
    call: (seasonId: string, matchNo: number, c: z.infer<typeof CallRequest>) =>
      call('PUT', `/seasons/${seasonId}/live/${matchNo}/call`, null, CallRequest.parse(c)),
    chat: (id: string, before?: number) =>
      call('GET', `/leagues/${id}/chat${before ? `?before=${before}` : ''}`, ChatHistoryResponse),
    report: (messageId: number, b: z.infer<typeof ReportMessageRequest>) =>
      call('POST', `/chat/${messageId}/report`, null, ReportMessageRequest.parse(b)),
    mutes: (id: string) => call('GET', `/leagues/${id}/mutes`, MutesResponse),
    mute: (id: string, b: z.infer<typeof MuteRequest>) =>
      call('POST', `/leagues/${id}/mutes`, null, MuteRequest.parse(b)),
    unmute: (id: string, userId: string) => call('DELETE', `/leagues/${id}/mutes/${userId}`, null),
    admin: {
      reports: () => call('GET', '/admin/reports', AdminReportsResponse),
      problems: () => call('GET', '/admin/problems', AdminProblemsResponse),
      closeProblem: (id: number) => call('POST', `/admin/problems/${id}/close`, null),
      analytics: () => call('GET', '/admin/analytics', AdminAnalyticsResponse),
      hideMessage: (messageId: number) => call('POST', `/admin/reports/${messageId}/hide`, null),
      dismissReports: (messageId: number) =>
        call('POST', `/admin/reports/${messageId}/dismiss`, null),
      users: (q: string) =>
        call('GET', `/admin/users?q=${encodeURIComponent(q)}`, AdminUsersResponse),
      ban: (userId: string, reason: string) =>
        call('POST', `/admin/users/${userId}/ban`, null, BanRequest.parse({ reason })),
      unban: (userId: string) => call('DELETE', `/admin/users/${userId}/ban`, null),
      players: (q: string) =>
        call('GET', `/admin/players?q=${encodeURIComponent(q)}`, AdminPlayersResponse),
      hidePlayer: (playerId: number) => call('POST', `/admin/players/${playerId}/hide`, null),
      restorePlayer: (playerId: number) => call('POST', `/admin/players/${playerId}/restore`, null),
      renamePlayer: (playerId: number, name: string) =>
        call(
          'POST',
          `/admin/players/${playerId}/rename`,
          null,
          RenamePlayerRequest.parse({ name }),
        ),
      editPlayer: (
        playerId: number,
        body: {
          name: string;
          role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
          auctionSet: number;
          basePriceLakh: number;
        },
      ) => call('POST', `/admin/players/${playerId}/edit`, null, EditPlayerRequest.parse(body)),
      previewImport: (b: z.infer<typeof ImportRequest>) =>
        call('POST', '/admin/imports', ImportPreview, ImportRequest.parse(b)),
      applyImport: (importId: string) => call('POST', `/admin/imports/${importId}/apply`, null),
      audit: () => call('GET', '/admin/audit', AuditResponse),
    },
  };
}
export type Api = ReturnType<typeof createApi>;
