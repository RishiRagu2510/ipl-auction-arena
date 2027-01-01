// The HTTP API (README "Planned API"; ROADMAP P1-05). Bodies are checked with the Zod contracts,
// which also produce the OpenAPI document.

import { readFileSync } from 'node:fs';
import { type AuctionEngine, roomRecord, soldLots } from '@arena/auction';
import { franchises, playerSummaries, playersById } from '@arena/catalog';
import {
  AcceptTermsRequest,
  AnalyticsConsentRequest,
  AnalyticsConsentResponse,
  AuctionAdvice,
  AuctionFinishResponse,
  AuctionPlayersResponse,
  CallRequest,
  ChangePasswordRequest,
  ChatHistoryQuery,
  ChatHistoryResponse,
  CompleteProfileRequest,
  CreateLeagueRequest,
  CreateLeagueResponse,
  ErrorResponse,
  FranchisesResponse,
  HandBowlerRequest,
  HandPickRequest,
  HandTeamRequest,
  HandTossRequest,
  HandView,
  Highlights,
  HistorySeasonsResponse,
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
  PushUnsubscribeRequest,
  QuickMatch,
  QuickMatches,
  QuickStartRequest,
  ReadyRequest,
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
  Uuid,
} from '@arena/contracts';
import {
  type Auth,
  acceptCurrentTerms,
  accountState,
  analyticsConsent,
  completeProfile,
  deletePushSubscription,
  displayName,
  displayNames,
  isAdmin,
  notificationPrefs,
  PRIVACY_VERSION,
  renameUser,
  savePushSubscription,
  setAnalyticsConsent,
  setNotificationPrefs,
  TERMS_VERSION,
} from '@arena/identity';
import {
  activeMute,
  activeMutes,
  auctionSettings,
  cancelSession,
  changePassword,
  chatHistory,
  createLeague,
  joinLeague,
  type LeagueDeps,
  leagueDetail,
  leagueSettings,
  leaveLeague,
  listSessions,
  memberFranchise,
  muteMember,
  myLeagues,
  removeMember,
  reportMessage,
  roomRoster,
  rotateRoomCode,
  scheduleSession,
  unmuteMember,
  updateLeagueSettings,
} from '@arena/league';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import type { Db } from '../db/client';
import { deleteAccount } from '../services/accounts';
import { auctionAdvice } from '../services/advice';
import { track } from '../services/analytics';
import { auctionPlayers } from '../services/auction-players';
import { careerOf, leaguePlayers } from '../services/careers';
import { assertNameAllowed, withNames } from '../services/chat';
import { requestFinish } from '../services/finish';
import { highlights } from '../services/highlights';
import { historySeasons, seasonHistory } from '../services/history';
import {
  finishSeason,
  handView,
  liveView,
  matchesView,
  pauseMatches,
  pressReady,
  startMatches,
  submitCall,
  submitHandBowler,
  submitHandTeam,
  submitLineup,
  submitPick,
  submitToss,
  timedBack,
  timedMove,
  timedPause,
  timedToss,
  timedView,
} from '../services/matches';
import { predictionsView, submitPrediction } from '../services/predictions';
import { reportProblem } from '../services/problems';
import {
  acceptQuick,
  endQuick,
  type QuickDeps,
  quickBowler,
  quickMatches,
  quickPick,
  quickTeam,
  quickToss,
  quickView,
  startQuick,
} from '../services/quick';
import { retentionView, submitPicks } from '../services/retention';
import { rivals } from '../services/rivals';
import { scorecard, trophyCabinet } from '../services/scorecard';
import { scouting } from '../services/scouting';
import { nextSeason } from '../services/seasons';
import { seasonTable } from '../services/table';
import { ensureSeasonFixtures } from '../services/tournament';
import { answerTrade, closeTrades, offerTrade, tradesView } from '../services/trades';
import type { ObjectStore } from '../storage/object-store';
import type { ValkeyClient } from '../valkey/client';
import type { RoomEvents } from '../ws/room-events';
import { issueSeatToken } from '../ws/seats';
import { player, signedIn } from './auth';
import { HttpError } from './errors';

export interface ApiDeps {
  db: Db;
  auth: Auth;
  league: LeagueDeps;
  seats: { valkey: ValkeyClient; prefix: string };
  /** Told when a franchise changes hands, so a running auction hands it over at the next lot. */
  engine: AuctionEngine;
  /** The room streams: mutes are announced in the league's room. */
  roomEvents: RoomEvents;
  /** ADMIN_EMAILS, for /me's isAdmin. */
  admins: Set<string>;
  /** Jobs (the retention window's close, P2-02). */
  boss: PgBoss;
  /** Finished seasons' archive files (P4-06). */
  archiveStore?: ObjectStore | undefined;
  /** Where files archived earlier are read from. */
  archiveReads?: ObjectStore | undefined;
  /** Development and browser tests only: shorter matchday steps (P4-03, P4-05). */
  matchTiming?: { lineupMs?: number; readyMs?: number; callMs?: number } | undefined;
  googleEnabled: boolean;
  /** The web-push public key (P3-03), or null when push is off. */
  pushPublicKey: string | null;
}

const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  429: ErrorResponse,
};
const LeagueParams = z.strictObject({ id: Uuid });

/** The plain-language drafts at the top of the project (lawyer review pending, README section 10). */
/**
 * A legal document as served (P1-11, P3-05; docs/adr/0040): its text, the number on its
 * "Version:" line, whether it is still a draft, and its "What changed" section if it has one.
 */
export function legalDoc(text: string) {
  const version = /Version: \[?(\d+(?:\.\d+)*)\]?/.exec(text)?.[1] ?? '0';
  const changes = /^## What changed[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1]?.trim();
  return { version, draft: /draft/i.test(text.slice(0, 400)), text, changes: changes || null };
}
const readDoc = (file: string) =>
  legalDoc(readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8'));
const LEGAL = {
  terms: readDoc('TERMS_OF_USE_DRAFT.md'),
  privacy: readDoc('PRIVACY_POLICY_DRAFT.md'),
};
// The versions people accept must be the documents' own (a new text needs its number changed in
// @arena/identity too); a mismatch stops the server from starting.
if (LEGAL.terms.version !== TERMS_VERSION || LEGAL.privacy.version !== PRIVACY_VERSION)
  throw new Error(
    `legal versions differ: terms file ${LEGAL.terms.version} vs ${TERMS_VERSION}, privacy file ${LEGAL.privacy.version} vs ${PRIVACY_VERSION}`,
  );
const Empty = z.null();

export function apiRoutes(
  api: FastifyInstance,
  {
    db,
    auth,
    league,
    seats,
    engine,
    roomEvents,
    admins,
    boss,
    matchTiming,
    archiveStore,
    archiveReads,
    googleEnabled,
    pushPublicKey,
  }: ApiDeps,
): void {
  const app = api.withTypeProvider<ZodTypeProvider>();

  // Public: what the web app needs before anyone signs in.
  app.get(
    '/config',
    {
      schema: {
        tags: ['public'],
        summary: 'Sign-in options and the current terms version',
        response: { 200: PublicConfigResponse },
      },
    },
    async () => ({ googleEnabled, termsVersion: TERMS_VERSION, pushPublicKey }),
  );

  app.get(
    '/franchises',
    {
      schema: {
        tags: ['public'],
        summary: 'The ten franchises and their colours',
        response: { 200: FranchisesResponse },
      },
    },
    async () => ({ franchises: await franchises(db) }),
  );

  app.get(
    '/legal/:doc',
    {
      schema: {
        tags: ['public'],
        summary: 'Terms of use or privacy policy',
        params: z.strictObject({ doc: z.enum(['terms', 'privacy']) }),
        response: { 200: LegalDocResponse, ...errors },
      },
    },
    async (req) => ({ doc: req.params.doc, ...LEGAL[req.params.doc] }),
  );

  app.get(
    '/me',
    {
      schema: {
        tags: ['me'],
        summary: 'The signed-in person',
        response: { 200: MeResponse, ...errors },
      },
    },
    async (req) => {
      const { userId, email } = await signedIn(auth, req);
      const state = await accountState(db, userId);
      if (state === 'BANNED') throw new HttpError('BANNED');
      if (state !== 'READY' && state !== 'NEEDS_PROFILE' && state !== 'NEEDS_TERMS')
        throw new HttpError('NOT_SIGNED_IN');
      const name = state === 'READY' ? await displayName(db, userId) : null;
      return {
        userId,
        email,
        displayName: name,
        state,
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
        isAdmin: await isAdmin(db, admins, userId),
        analyticsConsent: await analyticsConsent(db, userId),
        notifications: await notificationPrefs(db, userId),
      };
    },
  );

  app.put(
    '/me/profile',
    {
      schema: {
        tags: ['me'],
        summary: 'Finish signing up: name, 18+ box, terms',
        body: CompleteProfileRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { userId } = await signedIn(auth, req);
      await assertNameAllowed(db, req.body.displayName);
      if (await completeProfile(db, userId, req.body))
        await track(db, userId, { event: 'SIGNED_UP', props: {} }, req.log);
      return reply.status(204).send(null);
    },
  );

  // A new display name after signing up (owner request, 20 December 2026), with the same word
  // check as sign-up (P7-06).
  app.put(
    '/me/display-name',
    {
      schema: {
        tags: ['me'],
        summary: 'Change your name in leagues',
        body: RenameRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await assertNameAllowed(db, req.body.displayName);
      if (!(await renameUser(db, userId, req.body.displayName))) throw new HttpError('NOT_FOUND');
      return reply.status(204).send(null);
    },
  );

  // Reminder switches and this browser's push subscription (P3-03; docs/adr/0039).
  app.put(
    '/me/notification-preferences',
    {
      schema: {
        tags: ['me'],
        summary: 'Switch email or push reminders on or off',
        body: NotificationPrefsPatch,
        response: { 200: NotificationPrefs, ...errors },
      },
    },
    async (req) => setNotificationPrefs(db, await player(auth, db, req), req.body),
  );
  app.post(
    '/me/push-subscriptions',
    {
      schema: {
        tags: ['me'],
        summary: 'Register this browser for push reminders',
        body: PushSubscriptionRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      if (!pushPublicKey) throw new HttpError('FORBIDDEN'); // push is not set up
      const userId = await player(auth, db, req);
      await savePushSubscription(db, userId, { endpoint: req.body.endpoint, keys: req.body.keys });
      return reply.status(204).send(null);
    },
  );
  app.delete(
    '/me/push-subscriptions',
    {
      schema: {
        tags: ['me'],
        summary: 'Stop push reminders to this browser',
        body: PushUnsubscribeRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await deletePushSubscription(db, req.body.endpoint, await player(auth, db, req));
      return reply.status(204).send(null);
    },
  );

  app.put(
    '/me/terms',
    {
      schema: {
        tags: ['me'],
        summary: 'Accept the current terms and privacy policy again after a change',
        body: AcceptTermsRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { userId } = await signedIn(auth, req);
      const state = await accountState(db, userId);
      if (state === 'BANNED') throw new HttpError('BANNED');
      await acceptCurrentTerms(db, userId, req.body);
      return reply.status(204).send(null);
    },
  );

  app.put(
    '/me/analytics-consent',
    {
      schema: {
        tags: ['me'],
        summary: 'Give or withdraw consent for usage analytics (withdrawing deletes past events)',
        body: AnalyticsConsentRequest,
        response: { 200: AnalyticsConsentResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      return { analyticsConsent: await setAnalyticsConsent(db, userId, req.body.consent) };
    },
  );

  app.delete(
    '/me',
    {
      schema: {
        tags: ['me'],
        summary: 'Delete my account (league history stays, as "Former owner")',
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { userId } = await signedIn(auth, req);
      for (const v of await deleteAccount(db, userId))
        await engine.handover(v.leagueId, v.franchiseId, 'bot');
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/me/leagues',
    {
      schema: {
        tags: ['leagues'],
        summary: 'My leagues',
        response: { 200: MyLeaguesResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      return { leagues: (await myLeagues(league, userId)) as MyLeaguesResponse['leagues'] };
    },
  );

  app.post(
    '/leagues',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Create a league; returns the room code',
        body: CreateLeagueRequest,
        response: { 201: CreateLeagueResponse, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await assertNameAllowed(db, req.body.name);
      const made = await createLeague(league, userId, req.body);
      const first = await leagueDetail(db, made.leagueId);
      if (first) await ensureSeasonFixtures(db, first.seasonId); // season 1's tables and fixtures (P4-01)
      await track(db, userId, { event: 'LEAGUE_CREATED', props: {} }, req.log);
      return reply.status(201).send(made);
    },
  );

  app.post(
    '/leagues/join',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Join with room code and password',
        body: JoinLeagueRequest,
        response: { 200: JoinLeagueResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      const joined = await joinLeague(league, userId, req.ip, req.body);
      await engine.handover(joined.leagueId, joined.franchiseId, 'human');
      await track(db, userId, { event: 'LEAGUE_JOINED', props: {} }, req.log);
      return joined;
    },
  );

  // Scheduled sessions (P3-03; docs/adr/0039): the creator schedules and cancels; members see them.
  const SessionParams = z.strictObject({ id: Uuid, sessionId: Uuid });
  const asView = (x: { sessionId: string; startsAt: number; note: string | null }) => ({
    sessionId: x.sessionId,
    startsAt: x.startsAt,
    note: x.note,
  });
  app.get(
    '/leagues/:id/sessions',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Upcoming sessions (members only)',
        params: LeagueParams,
        response: { 200: SessionsResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      return { sessions: (await listSessions(db, req.params.id)).map(asView) };
    },
  );
  app.post(
    '/leagues/:id/sessions',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: schedule a session; members get reminders',
        params: LeagueParams,
        body: ScheduleSessionRequest,
        response: { 201: SessionView, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      const s = await scheduleSession(db, userId, req.params.id, req.body);
      await track(db, userId, { event: 'SESSION_SCHEDULED', props: {} }, req.log);
      return reply.status(201).send(asView(s));
    },
  );
  app.delete(
    '/leagues/:id/sessions/:sessionId',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: cancel a session (no reminders are sent for it)',
        params: SessionParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await cancelSession(db, await player(auth, db, req), req.params.id, req.params.sessionId);
      return reply.status(204).send(null);
    },
  );

  // League history (P3-02; docs/adr/0038): members only.
  const HistoryParams = z.strictObject({
    id: Uuid,
    seasonNo: z.coerce.number().int().min(1).max(999),
  });
  app.get(
    '/leagues/:id/history',
    {
      schema: {
        tags: ['leagues'],
        summary: "The league's seasons (members only)",
        params: LeagueParams,
        response: { 200: HistorySeasonsResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      return historySeasons(db, req.params.id);
    },
  );
  app.get(
    '/leagues/:id/history/:seasonNo',
    {
      schema: {
        tags: ['leagues'],
        summary: 'One season: squads, who bought whom, retention and RTM prices (members only)',
        params: HistoryParams,
        response: { 200: SeasonHistoryResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      return seasonHistory(db, req.params.id, req.params.seasonNo);
    },
  );

  app.patch(
    '/leagues/:id/settings',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: change league settings (they apply from the next season)',
        params: LeagueParams,
        body: LeagueSettingsPatch,
        response: { 200: LeagueSettings, ...errors },
      },
    },
    async (req) => updateLeagueSettings(db, await player(auth, db, req), req.params.id, req.body),
  );

  app.get(
    '/leagues/:id',
    {
      schema: {
        tags: ['leagues'],
        summary: "A league's lobby (members only)",
        params: LeagueParams,
        response: { 200: LeagueDetailResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      const d = await leagueDetail(db, req.params.id);
      if (!d) throw new HttpError('NOT_FOUND');
      if (!d.seats.some((s) => s.ownerUserId === userId)) throw new HttpError('NOT_A_MEMBER');
      return {
        leagueId: d.leagueId,
        name: d.name,
        roomCode: d.roomCode,
        seasonNo: d.seasonNo,
        phase: d.phase as LeagueDetailResponse['phase'],
        seasonKind: d.seasonKind,
        seasonId: d.seasonId,
        isCreator: d.ownerId === userId,
        bidTimerSeconds: d.bidTimerSeconds,
        lotGapSeconds: d.lotGapSeconds,
        settings: (await leagueSettings(db, d.leagueId)) as LeagueSettings,
        franchises: await Promise.all(
          d.seats.map(async (s) => ({
            franchiseId: s.franchiseId,
            owner: s.ownerUserId
              ? { userId: s.ownerUserId, displayName: await displayName(db, s.ownerUserId) }
              : null,
            isYou: s.ownerUserId === userId,
          })),
        ),
      };
    },
  );

  // The room's players list (owner request, 20 December 2026): upcoming, sold and unsold.
  app.get(
    '/leagues/:id/auction/players',
    {
      schema: {
        tags: ['leagues'],
        summary:
          "This season's auction players in lot order: upcoming, on the block, sold, unsold (members only)",
        params: LeagueParams,
        response: { 200: AuctionPlayersResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      const settings = await auctionSettings(db, req.params.id);
      if (!settings) throw new HttpError('NOT_FOUND');
      const record = await roomRecord(db, settings.seasonId);
      const lots = record?.lots ?? [];
      const [summaries, live] = await Promise.all([
        playerSummaries(db, [...new Set(lots.map((l) => l.playerId))]),
        settings.status === 'AUCTION' ? engine.snapshot(req.params.id) : Promise.resolve(null),
      ]);
      const round: 1 | 2 = lots.some((l) => l.round === 2) ? 2 : 1;
      return {
        seasonNo: settings.seasonNo,
        round,
        unsoldReturn: settings.acceleratedRound && round === 1 && settings.status !== 'LEAGUE',
        players: auctionPlayers(lots, summaries, live?.lot?.lotId ?? null),
      };
    },
  );

  app.get(
    '/leagues/:id/auction/advice',
    {
      schema: {
        tags: ['leagues'],
        summary: "The AI squad coach's view of the player on the block, for my team (members only)",
        params: LeagueParams,
        response: { 200: AuctionAdvice, ...errors },
      },
    },
    async (req) => auctionAdvice(db, engine, req.params.id, await player(auth, db, req)),
  );

  app.get(
    '/leagues/:id/squads',
    {
      schema: {
        tags: ['leagues'],
        summary: "Every franchise's squad this season (members only)",
        params: LeagueParams,
        response: { 200: SquadsResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      const settings = await auctionSettings(db, req.params.id);
      const roster = await roomRoster(db, req.params.id);
      if (!settings || !roster) throw new HttpError('NOT_FOUND');
      // During the auction: players under contract plus this auction's sales (written by the ledger).
      const contracted = new Set(
        roster.franchises.flatMap((f) => f.players.map((p) => p.playerId)),
      );
      const sales =
        settings.status === 'AUCTION'
          ? (await soldLots(db, settings.seasonId)).filter((s) => !contracted.has(s.playerId))
          : [];
      const info = await playersById(db, [...contracted, ...sales.map((s) => s.playerId)]);
      const describe = (playerId: number, price: number, source: string) => {
        const p = info.get(playerId);
        return {
          playerId,
          name: p?.name ?? 'Unknown player',
          role: p?.role ?? 'BAT',
          isOverseas: p?.isOverseas ?? false,
          price,
          source: source as 'AUCTION',
        };
      };
      return {
        seasonNo: settings.seasonNo,
        franchises: roster.franchises.map((f) => ({
          franchiseId: f.franchiseId,
          players: [
            ...f.players.map((p) => describe(p.playerId, p.price, p.source)),
            ...sales
              .filter((s) => s.franchiseId === f.franchiseId)
              .map((s) =>
                describe(
                  s.playerId,
                  s.price,
                  s.rtm ? 'RTM' : s.round === 2 ? 'ACCELERATED' : 'AUCTION',
                ),
              ),
          ],
        })),
      };
    },
  );

  app.post(
    '/leagues/:id/seat',
    {
      schema: {
        tags: ['leagues'],
        summary: "A seat token to enter this league's live room (members only)",
        params: LeagueParams,
        response: { 200: SeatResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      if ((await memberFranchise(db, req.params.id, userId)) === null)
        throw new HttpError('NOT_A_MEMBER');
      return issueSeatToken(seats.valkey, seats.prefix, { userId, leagueId: req.params.id });
    },
  );

  app.post(
    '/leagues/:id/franchise',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Members: switch to an unclaimed (bot) franchise',
        params: LeagueParams,
        body: z.strictObject({ franchiseId: z.int().min(1).max(10) }),
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      const { franchiseId } = req.body;
      const cur = await memberFranchise(db, req.params.id, userId);
      if (cur === null) throw new HttpError('NOT_A_MEMBER');
      if (cur === franchiseId) return reply.status(204).send(null);
      await db.transaction(async (tx) => {
        await tx.query(
          `UPDATE league.league_franchises
              SET owner_user_id = NULL, last_active_at = NULL
            WHERE league_id = $1 AND owner_user_id = $2`,
          [req.params.id, userId],
        );
        const { rows } = await tx.query(
          `UPDATE league.league_franchises
              SET owner_user_id = $2, last_active_at = now()
            WHERE league_id = $1 AND franchise_id = $3 AND owner_user_id IS NULL
            RETURNING franchise_id`,
          [req.params.id, userId, franchiseId],
        );
        if (!rows.length) throw new HttpError('FORBIDDEN');
      });
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/leagues/:id/leave',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Leave; a bot takes the franchise',
        params: LeagueParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { franchiseId } = await leaveLeague(league, await player(auth, db, req), req.params.id);
      await engine.handover(req.params.id, franchiseId, 'bot');
      return reply.status(204).send(null);
    },
  );

  app.put(
    '/leagues/:id/password',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: set a new password',
        params: LeagueParams,
        body: ChangePasswordRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await changePassword(league, await player(auth, db, req), req.params.id, req.body.password);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/leagues/:id/room-code/rotate',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: replace the room code',
        params: LeagueParams,
        response: { 200: RotateRoomCodeResponse, ...errors },
      },
    },
    async (req) => rotateRoomCode(league, await player(auth, db, req), req.params.id),
  );

  app.delete(
    '/leagues/:id/members/:userId',
    {
      schema: {
        tags: ['leagues'],
        summary: 'Creator: remove a member; a bot takes the franchise',
        params: z.strictObject({ id: Uuid, userId: Uuid }),
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { franchiseId } = await removeMember(
        league,
        await player(auth, db, req),
        req.params.id,
        req.params.userId,
      );
      await engine.handover(req.params.id, franchiseId, 'bot');
      return reply.status(204).send(null);
    },
  );
  // The season rollover (P2-01; docs/adr/0029). A season ends after its Final (P4-04, P4-07).
  app.post(
    '/leagues/:id/seasons',
    {
      schema: {
        tags: ['seasons'],
        summary: 'Creator: start the next season (squads carry over; retention opens)',
        params: LeagueParams,
        response: { 201: NextSeasonResponse, ...errors },
      },
    },
    async (req, reply) => {
      const s = await nextSeason(
        { db, events: roomEvents, boss },
        await player(auth, db, req),
        req.params.id,
      );
      return reply
        .status(201)
        .send({ seasonNo: s.seasonNo, kind: s.kind, purse: s.purse, phase: s.phase });
    },
  );

  // The retention window (P2-02; docs/adr/0031).
  const SeasonParams = z.strictObject({ id: Uuid });
  app.get(
    '/seasons/:id/retention',
    {
      schema: {
        tags: ['seasons'],
        summary: "Members: the retention window, my squad and my picks (others' once revealed)",
        params: SeasonParams,
        response: { 200: RetentionView, ...errors },
      },
    },
    async (req) => retentionView(db, req.params.id, await player(auth, db, req)),
  );
  app.put(
    '/seasons/:id/retention',
    {
      schema: {
        tags: ['seasons'],
        summary: 'Owners: submit or change retention picks until the window closes',
        params: SeasonParams,
        body: RetentionSubmitRequest,
        response: { 200: RetentionSubmitResponse, ...errors },
      },
    },
    async (req) =>
      submitPicks(
        { db, events: roomEvents },
        req.params.id,
        await player(auth, db, req),
        req.body.playerIds,
      ),
  );

  // The trade window after the auction (owner decisions, 20 December 2026; docs/adr/0065).
  const trades = { db, events: roomEvents };
  app.get(
    '/seasons/:id/trades',
    {
      schema: {
        tags: ['seasons'],
        summary:
          "Members: the trade window, the human owners' squads, my offers and every completed trade",
        params: SeasonParams,
        response: { 200: TradesView, ...errors },
      },
    },
    async (req) => tradesView(db, req.params.id, await player(auth, db, req)),
  );
  app.post(
    '/seasons/:id/trades',
    {
      schema: {
        tags: ['seasons'],
        summary: "Owners: offer some of my players for some of another human owner's players",
        params: SeasonParams,
        body: TradeOfferRequest,
        response: { 200: TradeOffer, ...errors },
      },
    },
    async (req) => offerTrade(trades, req.params.id, await player(auth, db, req), req.body),
  );
  app.post(
    '/trades/:id/answer',
    {
      schema: {
        tags: ['seasons'],
        summary: 'Accept or decline an offer made to me, or withdraw my own',
        params: SeasonParams,
        body: TradeAnswerRequest,
        response: { 200: TradeAnswerResponse, ...errors },
      },
    },
    async (req) => answerTrade(trades, req.params.id, await player(auth, db, req), req.body.answer),
  );
  app.post(
    '/seasons/:id/trades/close',
    {
      schema: {
        tags: ['seasons'],
        summary: 'Creator: end the trade window and start the season (league stage)',
        params: SeasonParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await closeTrades(trades, req.params.id, await player(auth, db, req));
      return reply.code(204).send(null);
    },
  );

  // Matchdays of the league stage (P4-03; docs/adr/0043).
  const matches = { db, events: roomEvents, boss, timing: matchTiming, store: archiveStore };
  app.post(
    '/leagues/:id/auction/finish',
    {
      schema: {
        tags: ['leagues'],
        summary:
          'Members: the auction is over; finish the squads now and say whether the season has moved on',
        params: LeagueParams,
        response: { 200: AuctionFinishResponse, ...errors },
      },
    },
    async (req) => {
      if ((await memberFranchise(db, req.params.id, await player(auth, db, req))) === null)
        throw new HttpError('NOT_A_MEMBER');
      return { ready: await requestFinish(db, boss, req.params.id) };
    },
  );
  app.post(
    '/leagues/:id/seasons/finish',
    {
      schema: {
        tags: ['matches'],
        summary:
          'Creator: simulate every match still to play now; the champion and awards are written and the season archived (P4-07)',
        params: LeagueParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await finishSeason(matches, await player(auth, db, req), req.params.id);
      return reply.status(204).send(null);
    },
  );
  app.get(
    '/seasons/:id/matches',
    {
      schema: {
        tags: ['matches'],
        summary:
          'Members: the league stage now (matchday, step, deadline), my lineup and the results',
        params: SeasonParams,
        response: { 200: MatchesView, ...errors },
      },
    },
    async (req) => matchesView(db, req.params.id, await player(auth, db, req)),
  );
  app.get(
    '/seasons/:id/table',
    {
      schema: {
        tags: ['matches'],
        summary:
          'Members: Table A and B, the playoff bracket, champion, Orange and Purple Caps (P4-04)',
        params: SeasonParams,
        response: { 200: SeasonTable, ...errors },
      },
    },
    async (req) => seasonTable(db, req.params.id, await player(auth, db, req)),
  );
  app.get(
    '/seasons/:id/highlights',
    {
      schema: {
        tags: ['matches'],
        summary: 'Members: the playoff race, milestones and the team of the season',
        params: SeasonParams,
        response: { 200: Highlights, ...errors },
      },
    },
    async (req) => highlights(db, archiveReads, req.params.id, await player(auth, db, req)),
  );
  app.get(
    '/seasons/:id/scouting',
    {
      schema: {
        tags: ['matches'],
        summary: 'Members: my players’ form, a lineup to start from, and whom I meet',
        params: SeasonParams,
        response: { 200: Scouting, ...errors },
      },
    },
    async (req) => scouting(db, req.params.id, await player(auth, db, req)),
  );
  app.post(
    '/seasons/:id/matches/start',
    {
      schema: {
        tags: ['matches'],
        summary: 'Creator: start the matches; matchdays then run on their own',
        params: SeasonParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await startMatches(matches, await player(auth, db, req), req.params.id);
      return reply.status(204).send(null);
    },
  );
  for (const [path, pause] of [
    ['pause', true],
    ['resume', false],
  ] as const)
    app.post(
      `/seasons/:id/matches/${path}`,
      {
        schema: {
          tags: ['matches'],
          summary: pause
            ? 'Creator: pause the matchdays (the step keeps its time left)'
            : 'Creator: continue the paused matchdays',
          params: SeasonParams,
          response: { 204: Empty, ...errors },
        },
      },
      async (req, reply) => {
        await pauseMatches(matches, await player(auth, db, req), req.params.id, pause);
        return reply.status(204).send(null);
      },
    );
  app.put(
    '/seasons/:id/lineup',
    {
      schema: {
        tags: ['matches'],
        summary:
          "Owners playing today: submit or change this matchday's lineup while lineups are open",
        params: SeasonParams,
        body: Lineup,
        response: { 200: LineupResponse, ...errors },
      },
    },
    async (req) => ({
      lineup: await submitLineup(matches, req.params.id, await player(auth, db, req), req.body),
    }),
  );
  app.post(
    '/seasons/:id/ready',
    {
      schema: {
        tags: ['matches'],
        summary:
          'Owners playing today: ready in the ready check, to play over by over or simulate quickly (otherwise the AI covers the side)',
        params: SeasonParams,
        body: ReadyRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await pressReady(matches, req.params.id, await player(auth, db, req), req.body.mode);
      return reply.status(204).send(null);
    },
  );
  // Match predictions (docs/adr/0074)
  app.get(
    '/seasons/:id/predictions',
    {
      schema: {
        tags: ['predictions'],
        summary: 'Members: matches I may predict, the picks of those that started, the leaderboard',
        params: SeasonParams,
        response: { 200: Predictions, ...errors },
      },
    },
    async (req) => predictionsView(db, req.params.id, await player(auth, db, req)),
  );
  app.put(
    '/seasons/:id/predictions/:matchNo',
    {
      schema: {
        tags: ['predictions'],
        summary: 'Members: pick the winner of a match that has not started, or change the pick',
        params: SeasonParams.extend({ matchNo: z.coerce.number().int().min(1).max(44) }),
        body: PredictionRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const me = await player(auth, db, req);
      await submitPrediction(db, req.params.id, me, req.params.matchNo, req.body.pick);
      return reply.status(204).send(null);
    },
  );
  // History screens for matches (P4-08; docs/adr/0048): members only.
  const CardParams = z.strictObject({ id: Uuid, matchNo: z.coerce.number().int().min(1).max(44) });
  app.get(
    '/seasons/:id/scorecard/:matchNo',
    {
      schema: {
        tags: ['history'],
        summary:
          "Members: a played match's scorecard and ball-by-ball (from the archive once archived)",
        params: CardParams,
        response: { 200: Scorecard, ...errors },
      },
    },
    async (req) =>
      scorecard(db, archiveReads, req.params.id, req.params.matchNo, await player(auth, db, req)),
  );
  app.get(
    '/leagues/:id/trophies',
    {
      schema: {
        tags: ['history'],
        summary: "Members: the trophy cabinet: every archived season's awards, titles by franchise",
        params: LeagueParams,
        response: { 200: TrophyCabinet, ...errors },
      },
    },
    async (req) => trophyCabinet(db, req.params.id, await player(auth, db, req)),
  );
  // Career pages (P5-03; docs/adr/0051): members only.
  app.get(
    '/leagues/:id/players',
    {
      schema: {
        tags: ['history'],
        summary: 'Members: every player who has played in the league, with his Arena totals',
        params: LeagueParams,
        response: { 200: LeaguePlayers, ...errors },
      },
    },
    async (req) => leaguePlayers(db, req.params.id, await player(auth, db, req)),
  );
  app.get(
    '/leagues/:id/players/:playerId/career',
    {
      schema: {
        tags: ['history'],
        summary:
          "Members: a player's career in the league: Arena record by season, teams, prices, awards",
        params: z.strictObject({ id: Uuid, playerId: z.coerce.number().int().positive() }),
        response: { 200: PlayerCareer, ...errors },
      },
    },
    async (req) => careerOf(db, req.params.id, req.params.playerId, await player(auth, db, req)),
  );
  // The tactical match center (P4-05; docs/adr/0045).
  const LiveParams = z.strictObject({ id: Uuid, matchNo: z.coerce.number().int().min(1).max(44) });
  app.get(
    '/seasons/:id/live/:matchNo',
    {
      schema: {
        tags: ['matches'],
        summary: 'Members: a match played over by over, as it stands; my call options if I play it',
        params: LiveParams,
        response: { 200: LiveView, ...errors },
      },
    },
    async (req) => liveView(db, req.params.id, req.params.matchNo, await player(auth, db, req)),
  );
  app.put(
    '/seasons/:id/live/:matchNo/call',
    {
      schema: {
        tags: ['matches'],
        summary:
          "Tactical owners: this window's calls (batting intent, the bowler, the Impact swap); confirms the window",
        params: LiveParams,
        body: CallRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await submitCall(
        matches,
        req.params.id,
        req.params.matchNo,
        await player(auth, db, req),
        req.body,
      );
      return reply.status(204).send(null);
    },
  );

  // Hand cricket and the toss
  app.get(
    '/seasons/:id/hand/:matchNo',
    {
      schema: {
        tags: ['matches'],
        summary: 'Members: a hand cricket match as it stands, and what I may do now if I play it',
        params: LiveParams,
        response: { 200: HandView, ...errors },
      },
    },
    async (req) =>
      handView(matches, req.params.id, req.params.matchNo, await player(auth, db, req)),
  );
  app.post(
    '/seasons/:id/hand/:matchNo/toss',
    {
      schema: {
        tags: ['matches'],
        summary: 'Hand cricket: call heads/tails or choose bat/bowl',
        params: LiveParams,
        body: HandTossRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await submitToss(
        matches,
        req.params.id,
        req.params.matchNo,
        await player(auth, db, req),
        req.body,
      );
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/hand/:matchNo/pick',
    {
      schema: {
        tags: ['matches'],
        summary: 'Hand cricket: pick 1, 2, 3, 4 or 6 for this ball',
        params: LiveParams,
        body: HandPickRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await submitPick(
        matches,
        req.params.id,
        req.params.matchNo,
        await player(auth, db, req),
        req.body,
      );
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/hand/:matchNo/bowler',
    {
      schema: {
        tags: ['matches'],
        summary: 'Hand cricket: choose the bowler for this over',
        params: LiveParams,
        body: HandBowlerRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await submitHandBowler(
        matches,
        req.params.id,
        req.params.matchNo,
        await player(auth, db, req),
        req.body,
      );
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/hand/:matchNo/team',
    {
      schema: {
        tags: ['matches'],
        summary: 'Hand cricket: change my batting order, or bring on the Impact Player',
        params: LiveParams,
        body: HandTeamRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await submitHandTeam(
        matches,
        req.params.id,
        req.params.matchNo,
        await player(auth, db, req),
        req.body,
      );
      return reply.status(204).send(null);
    },
  );

  // A tournament match in 3D (docs/adr/0110)
  app.get(
    '/seasons/:id/timed/:matchNo',
    {
      schema: {
        tags: ['matches'],
        summary: 'Members: a match in 3D as it stands, and what I may do now if I play it',
        params: LiveParams,
        response: { 200: TimedView, ...errors },
      },
    },
    async (req) =>
      timedView(matches, req.params.id, req.params.matchNo, await player(auth, db, req)),
  );
  app.post(
    '/seasons/:id/timed/:matchNo/toss',
    {
      schema: {
        tags: ['matches'],
        summary: '3D match: I call heads or tails; I won the toss, bat or bowl',
        params: LiveParams,
        body: TimedTossRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { id, matchNo } = req.params;
      await timedToss(matches, id, matchNo, await player(auth, db, req), req.body);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/timed/:matchNo/move',
    {
      schema: {
        tags: ['matches'],
        summary:
          '3D match: my part of a ball (what I bowl, how I swing, whether I ask for a review)',
        params: LiveParams,
        body: TimedMoveRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { id, matchNo } = req.params;
      await timedMove(matches, id, matchNo, await player(auth, db, req), req.body);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/timed/:matchNo/pause',
    {
      schema: {
        tags: ['matches'],
        summary: '3D match: I pause it, or let it go on',
        params: LiveParams,
        body: TimedPauseRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { id, matchNo } = req.params;
      await timedPause(matches, id, matchNo, await player(auth, db, req), req.body.paused);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/seasons/:id/timed/:matchNo/back',
    {
      schema: {
        tags: ['matches'],
        summary: '3D match: I am back, the computer need not play for me',
        params: LiveParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { id, matchNo } = req.params;
      await timedBack(matches, id, matchNo, await player(auth, db, req));
      return reply.status(204).send(null);
    },
  );

  // League chat (P1-13; docs/adr/0026). Sending is over the room WebSocket (chat.send).
  const member = async (leagueId: string, userId: string) => {
    if ((await memberFranchise(db, leagueId, userId)) === null) throw new HttpError('NOT_A_MEMBER');
  };
  app.get(
    '/leagues/:id/chat',
    {
      schema: {
        tags: ['chat'],
        summary: 'Members: the latest chat messages (50, oldest first), and whether I am muted',
        params: LeagueParams,
        querystring: ChatHistoryQuery,
        response: { 200: ChatHistoryResponse, ...errors },
      },
    },
    async (req) => {
      const userId = await player(auth, db, req);
      await member(req.params.id, userId);
      const page = await chatHistory(db, req.params.id, userId, req.query.before);
      return {
        messages: await withNames(db, page.messages),
        more: page.more,
        myMute: await activeMute(db, req.params.id, userId),
      };
    },
  );

  app.post(
    '/chat/:id/report',
    {
      schema: {
        tags: ['chat'],
        summary:
          'Members: report a message with a reason; it is hidden for you until an admin decides',
        params: z.strictObject({ id: z.coerce.number().int().positive() }),
        body: ReportMessageRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await reportMessage(db, userId, req.params.id, req.body.category, req.body.note ?? '');
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/leagues/:id/mutes',
    {
      schema: {
        tags: ['chat'],
        summary: 'Creator: the mutes in force',
        params: LeagueParams,
        response: { 200: MutesResponse, ...errors },
      },
    },
    async (req) => {
      const mutes = await activeMutes(db, await player(auth, db, req), req.params.id);
      const names = await displayNames(
        db,
        mutes.map((m) => m.userId),
      );
      return {
        mutes: mutes.map((m) => ({ ...m, userName: names.get(m.userId) as string })),
      };
    },
  );

  app.post(
    '/leagues/:id/mutes',
    {
      schema: {
        tags: ['chat'],
        summary: 'Creator: mute a member for 10, 60 or 1440 minutes, or until unmuted (null)',
        params: LeagueParams,
        body: MuteRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const { until } = await muteMember(
        db,
        await player(auth, db, req),
        req.params.id,
        req.body.userId,
        req.body.minutes,
      );
      await roomEvents.publish(req.params.id, 'chat.muted', { userId: req.body.userId, until });
      return reply.status(204).send(null);
    },
  );

  app.delete(
    '/leagues/:id/mutes/:userId',
    {
      schema: {
        tags: ['chat'],
        summary: 'Creator: unmute a member',
        params: z.strictObject({ id: Uuid, userId: Uuid }),
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const ended = await unmuteMember(
        db,
        await player(auth, db, req),
        req.params.id,
        req.params.userId,
      );
      if (ended)
        await roomEvents.publish(req.params.id, 'chat.unmuted', { userId: req.params.userId });
      return reply.status(204).send(null);
    },
  );

  // "Something went wrong" (docs/adr/0073).
  app.post(
    '/me/problems',
    {
      schema: {
        tags: ['me'],
        summary: 'Report a problem to the people who run the game',
        body: ProblemRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await reportProblem(
        {
          db,
          valkey: seats.valkey,
          prefix: seats.prefix,
          alert: async (a) => void (await boss.send('alerts.send', a)),
        },
        userId,
        req.body,
      );
      return reply.status(204).send(null);
    },
  );

  // Quick matches (docs/adr/0072)
  const quick: QuickDeps = {
    db,
    valkey: seats.valkey,
    prefix: seats.prefix,
    events: roomEvents,
    alert: async (a) => void (await boss.send('alerts.send', a)),
  };
  const QuickParams = z.strictObject({ id: Uuid, host: z.coerce.number().int().min(1).max(10) });
  app.get(
    '/leagues/:id/quick',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Members: the quick matches offered, being played or just over',
        params: LeagueParams,
        response: { 200: QuickMatches, ...errors },
      },
    },
    async (req) => quickMatches(quick, req.params.id, await player(auth, db, req)),
  );
  app.post(
    '/leagues/:id/quick',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Start a 5-over match against the computer, or ask a friend for one',
        params: LeagueParams,
        body: QuickStartRequest,
        response: { 200: QuickMatch, ...errors },
      },
    },
    async (req) => startQuick(quick, req.params.id, await player(auth, db, req), req.body.opponent),
  );
  app.post(
    '/leagues/:id/quick/:host/accept',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'The friend who was asked: play it',
        params: QuickParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await acceptQuick(quick, req.params.id, await player(auth, db, req), req.params.host);
      return reply.status(204).send(null);
    },
  );
  app.delete(
    '/leagues/:id/quick/:host',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Decline, take back, leave or close a quick match (for both)',
        params: QuickParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await endQuick(quick, req.params.id, await player(auth, db, req), req.params.host);
      return reply.status(204).send(null);
    },
  );
  app.get(
    '/leagues/:id/quick/:host',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Members: a quick match as it stands, and what I may do now if I play it',
        params: QuickParams,
        response: { 200: HandView, ...errors },
      },
    },
    async (req) => quickView(quick, req.params.id, await player(auth, db, req), req.params.host),
  );
  app.post(
    '/leagues/:id/quick/:host/toss',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Call heads or tails, or choose to bat or bowl',
        params: QuickParams,
        body: HandTossRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await quickToss(quick, req.params.id, userId, req.params.host, req.body);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/leagues/:id/quick/:host/pick',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Pick 1, 2, 3, 4 or 6 for this ball',
        params: QuickParams,
        body: HandPickRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await quickPick(quick, req.params.id, userId, req.params.host, req.body);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/leagues/:id/quick/:host/bowler',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Choose the bowler for this over',
        params: QuickParams,
        body: HandBowlerRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await quickBowler(quick, req.params.id, userId, req.params.host, req.body.bowler);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/leagues/:id/quick/:host/team',
    {
      schema: {
        tags: ['quick matches'],
        summary: 'Change my batting order, or bring on the Impact Player',
        params: QuickParams,
        body: HandTeamRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      const userId = await player(auth, db, req);
      await quickTeam(quick, req.params.id, userId, req.params.host, req.body);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/leagues/:id/rivals',
    {
      schema: {
        tags: ['history'],
        summary: 'Members: my wins and losses against each friend, over all seasons',
        params: LeagueParams,
        response: { 200: Rivals, ...errors },
      },
    },
    async (req) => rivals(db, req.params.id, await player(auth, db, req)),
  );
}
