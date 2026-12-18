// The HTTP API (README "Planned API"; ROADMAP P1-05). Bodies are checked with the Zod contracts,
// which also produce the OpenAPI document.

import { readFileSync } from 'node:fs';
import { type AuctionEngine, soldLots } from '@arena/auction';
import { franchises, playersById } from '@arena/catalog';
import {
  ChangePasswordRequest,
  CompleteProfileRequest,
  CreateLeagueRequest,
  CreateLeagueResponse,
  ErrorResponse,
  FranchisesResponse,
  JoinLeagueRequest,
  JoinLeagueResponse,
  LeagueDetailResponse,
  LegalDocResponse,
  MeResponse,
  MyLeaguesResponse,
  PublicConfigResponse,
  RotateRoomCodeResponse,
  SeatResponse,
  SquadsResponse,
  Uuid,
} from '@arena/contracts';
import {
  type Auth,
  accountState,
  completeProfile,
  displayName,
  TERMS_VERSION,
} from '@arena/identity';
import {
  auctionSettings,
  changePassword,
  createLeague,
  joinLeague,
  type LeagueDeps,
  leagueDetail,
  leaveLeague,
  memberFranchise,
  myLeagues,
  removeMember,
  roomRoster,
  rotateRoomCode,
} from '@arena/league';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../db/client';
import { deleteAccount } from '../services/accounts';
import type { ValkeyClient } from '../valkey/client';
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
  googleEnabled: boolean;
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
function legalDoc(file: string) {
  const text = readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8');
  const version = /Version: \[?([0-9.]+)\]?/.exec(text)?.[1] ?? '0';
  return { version, draft: /draft/i.test(text.slice(0, 400)), text };
}
const LEGAL = {
  terms: legalDoc('TERMS_OF_USE_DRAFT.md'),
  privacy: legalDoc('PRIVACY_POLICY_DRAFT.md'),
};
const Empty = z.null();

export function apiRoutes(
  api: FastifyInstance,
  { db, auth, league, seats, engine, googleEnabled }: ApiDeps,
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
    async () => ({ googleEnabled, termsVersion: TERMS_VERSION }),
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
      if (state !== 'READY' && state !== 'NEEDS_PROFILE') throw new HttpError('NOT_SIGNED_IN');
      const name = state === 'READY' ? await displayName(db, userId) : null;
      return { userId, email, displayName: name, state, termsVersion: TERMS_VERSION };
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
      await completeProfile(db, userId, req.body);
      return reply.status(204).send(null);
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
      return reply.status(201).send(await createLeague(league, userId, req.body));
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
      return joined;
    },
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
        isCreator: d.ownerId === userId,
        bidTimerSeconds: d.bidTimerSeconds,
        lotGapSeconds: d.lotGapSeconds,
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
              .map((s) => describe(s.playerId, s.price, s.round === 2 ? 'ACCELERATED' : 'AUCTION')),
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
}
