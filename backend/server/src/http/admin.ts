// The admin API (P1-14; README "Admin page"; docs/adr/0027). Everything under /api/admin needs
// an admin (ADMIN_EMAILS) whose sign-in is under 12 hours old; the check runs before the body is
// read, so a non-admin gets 403 whatever they send. Every change writes an audit row.
import { findPlayers, planImport, saveImport, updatePlayer } from '@arena/catalog';
import {
  AdminAnalyticsResponse,
  AdminPlayersResponse,
  AdminProblemsResponse,
  AdminReportsResponse,
  AdminUsersResponse,
  AuditResponse,
  BanRequest,
  EditPlayerRequest,
  ErrorResponse,
  ImportPreview,
  ImportRequest,
  RenamePlayerRequest,
  Uuid,
} from '@arena/contracts';
import {
  type Auth,
  analyticsSummary,
  audit,
  auditLog,
  displayNames,
  findUsers,
  requireAdmin,
} from '@arena/identity';
import { openReports } from '@arena/league';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  type AdminDeps,
  applyUpload,
  banAccount,
  changePlayer,
  dismissReported,
  hideReported,
  unbanAccount,
} from '../services/admin';
import { finishProblem, problemList } from '../services/problems';
import { toHeaders } from './auth';
import { HttpError } from './errors';

const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
};
const Empty = z.null();
const UserParams = z.strictObject({ id: Uuid });
const MessageParams = z.strictObject({ messageId: z.coerce.number().int().positive() });
const PlayerParams = z.strictObject({ playerId: z.coerce.number().int().positive() });
const ImportParams = z.strictObject({ importId: Uuid });
const tags = ['admin'];

const ADMIN = Symbol('admin');
type WithAdmin = FastifyRequest & { [ADMIN]?: string };
const adminOf = (req: FastifyRequest) => (req as WithAdmin)[ADMIN] as string;

export function adminRoutes(api: FastifyInstance, deps: AdminDeps & { auth: Auth }): void {
  const { db, auth, admins } = deps;
  // Runs first for every admin route: before the body is parsed or checked.
  api.addHook('onRequest', async (req) => {
    const s = await auth.api.getSession({ headers: toHeaders(req) });
    if (!s) throw new HttpError('NOT_SIGNED_IN');
    await requireAdmin(db, admins, s.user.id, new Date(s.session.createdAt));
    (req as WithAdmin)[ADMIN] = s.user.id;
  });
  const app = api.withTypeProvider<ZodTypeProvider>();

  // Usage analytics (P2-07): counts only, never a person (owner decision, 19 Dec 2026).
  app.get(
    '/analytics',
    {
      schema: {
        tags,
        summary: 'Usage events per week (last 12 weeks) and how many accounts opted in',
        response: { 200: AdminAnalyticsResponse, ...errors },
      },
    },
    async () => analyticsSummary(db, 12),
  );

  app.get(
    '/reports',
    {
      schema: {
        tags,
        summary: 'Messages with open reports',
        response: { 200: AdminReportsResponse, ...errors },
      },
    },
    async () => {
      const open = await openReports(db);
      const names = await displayNames(
        db,
        open.flatMap((m) => [
          ...(m.senderId ? [m.senderId] : []),
          ...m.reports.flatMap((r) => (r.reporterId ? [r.reporterId] : [])),
        ]),
      );
      const name = (id: string | null) => (id && names.get(id)) || 'Former owner';
      return {
        reports: open.map((m) => ({
          messageId: m.messageId,
          leagueId: m.leagueId,
          leagueName: m.leagueName,
          body: m.body,
          sentAt: m.sentAt,
          senderId: m.senderId,
          senderName: name(m.senderId),
          reports: m.reports.map((r) => ({
            category: r.category,
            note: r.note,
            reporterName: name(r.reporterId),
            at: r.at,
          })),
        })),
      };
    },
  );
  app.post(
    '/reports/:messageId/hide',
    {
      schema: {
        tags,
        summary: 'Hide the message for everyone; close its reports',
        params: MessageParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await hideReported(deps, adminOf(req), req.params.messageId);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/reports/:messageId/dismiss',
    {
      schema: {
        tags,
        summary: 'Keep the message; close its reports',
        params: MessageParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await dismissReported(deps, adminOf(req), req.params.messageId);
      return reply.status(204).send(null);
    },
  );

  // What people sent with "Report a problem" (docs/adr/0073).
  app.get(
    '/problems',
    {
      schema: {
        tags,
        summary: 'Problems people reported, newest first, until they are closed',
        response: { 200: AdminProblemsResponse, ...errors },
      },
    },
    async () => problemList(db),
  );
  app.post(
    '/problems/:problemId/close',
    {
      schema: {
        tags,
        summary: 'Dealt with: take it off the list',
        params: z.strictObject({ problemId: z.coerce.number().int().positive() }),
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await finishProblem(db, adminOf(req), req.params.problemId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/users',
    {
      schema: {
        tags,
        summary: 'Find accounts by email, name or id, or list all accounts',
        querystring: z.strictObject({ q: z.string().trim().max(100).default('') }),
        response: { 200: AdminUsersResponse, ...errors },
      },
    },
    async (req) => ({ users: await findUsers(db, admins, req.query.q) }),
  );
  app.post(
    '/users/:id/ban',
    {
      schema: {
        tags,
        summary: 'Ban an account: no sign-in, franchises to bots',
        params: UserParams,
        body: BanRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await banAccount(deps, adminOf(req), req.params.id, req.body.reason);
      return reply.status(204).send(null);
    },
  );
  app.delete(
    '/users/:id/ban',
    {
      schema: {
        tags,
        summary: 'Lift a ban',
        params: UserParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await unbanAccount(deps, adminOf(req), req.params.id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/players',
    {
      schema: {
        tags,
        summary: 'Find players by id or name, or list all players',
        querystring: z.strictObject({ q: z.string().trim().max(100).default('') }),
        response: { 200: AdminPlayersResponse, ...errors },
      },
    },
    async (req) => ({ players: await findPlayers(db, req.query.q) }),
  );
  for (const kind of ['hide', 'restore'] as const)
    app.post(
      `/players/:playerId/${kind}`,
      {
        schema: {
          tags,
          summary:
            kind === 'hide'
              ? 'Hide a player: out of future pools, shown as "Player <id>"'
              : 'Restore the real name and the pool place',
          params: PlayerParams,
          response: { 204: Empty, ...errors },
        },
      },
      async (req, reply) => {
        await changePlayer(deps, adminOf(req), req.params.playerId, { kind });
        return reply.status(204).send(null);
      },
    );
  app.post(
    '/players/:playerId/rename',
    {
      schema: {
        tags,
        summary: 'Show a player under a corrected name',
        params: PlayerParams,
        body: RenamePlayerRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await changePlayer(deps, adminOf(req), req.params.playerId, {
        kind: 'rename',
        name: req.body.name,
      });
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/players/:playerId/edit',
    {
      schema: {
        tags,
        summary: 'Edit a player name, role, set number, and base price',
        params: PlayerParams,
        body: EditPlayerRequest,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await updatePlayer(db, req.params.playerId, req.body);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/imports',
    {
      bodyLimit: 3 * 1024 * 1024,
      schema: {
        tags,
        summary: 'Upload players.csv or teams.csv: a preview; nothing changes yet',
        body: ImportRequest,
        response: { 200: ImportPreview, ...errors },
      },
    },
    async (req) => {
      const plan = await planImport(db, req.body.kind, req.body.csv);
      const importId = await db.transaction(async (tx) => {
        const id = await saveImport(tx, req.body.kind, req.body.csv, plan, adminOf(req));
        await audit(tx, adminOf(req), 'import.preview', id, {
          kind: plan.kind,
          rows: plan.rows,
          errors: plan.errors.length,
        });
        return id;
      });
      return { importId, ...plan, errors: plan.errors.slice(0, 200) };
    },
  );
  app.post(
    '/imports/:importId/apply',
    {
      schema: {
        tags,
        summary: 'Apply a previewed file (once)',
        params: ImportParams,
        response: { 204: Empty, ...errors },
      },
    },
    async (req, reply) => {
      await applyUpload(deps, adminOf(req), req.params.importId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/audit',
    {
      schema: {
        tags,
        summary: 'The latest admin actions',
        response: { 200: AuditResponse, ...errors },
      },
    },
    async () => ({ entries: await auditLog(db) }),
  );
}
