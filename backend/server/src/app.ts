// One Fastify app for every role (README "One image, three process roles"; ROADMAP P1-05;
// docs/adr/0018). Each process runs one or more roles: http (API and sign-in), ws (WebSocket
// gateway), worker (background jobs).
import { AuctionEngine } from '@arena/auction';
import {
  type Auth,
  adminEmails,
  createAuth,
  type EmailSender,
  isBanned,
  syncAdmins,
} from '@arena/identity';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { PgBoss } from 'pg-boss';
import { AuctionWorker } from './auction/worker';
import { authConfigFromEnv } from './config/auth';
import { devSpeed, type ServerSettings } from './config/env';
import { type Db, openDb } from './db/client';
import { adminRoutes } from './http/admin';
import { mountAuth, userOf } from './http/auth';
import { replyFor, toReply } from './http/errors';
import { apiRoutes } from './http/routes';
import { appHandlers } from './jobs/handlers';
import { createQueues, type Handlers, openBoss, QUEUES, startWorkers } from './jobs/queues';
import { emailFromEnv } from './notify/email';
import { type PushSender, pushFromEnv } from './notify/push';
import { type Metrics, startMetrics } from './observability/metrics';
import { archiverProbe, jobsProbe, ledgerProbe } from './observability/probes';
import { track } from './services/analytics';
import { mountSpike } from './spike/room';
import { localStore } from './storage/object-store';
import { openValkey, type ValkeyClient } from './valkey/client';
import { valkeyJoinAttempts } from './valkey/join-attempts';
import { type Gateway, mountGateway } from './ws/gateway';
import { RoomEvents } from './ws/room-events';

export interface Running {
  app: FastifyInstance;
  url: string;
  db: Db;
  valkey: ValkeyClient;
  boss: PgBoss;
  /** Publishes room events (the auction, retention and chat will use it). */
  roomEvents: RoomEvents;
  engine: AuctionEngine;
  /** Metrics (P7-04): pushed and/or served when configured, otherwise recorded nowhere. */
  metrics: Metrics;
  auctionWorker?: AuctionWorker;
  /** The 3D feasibility test's rooms (P6-01), when DEV_SPIKE=1. */
  spike?: ReturnType<typeof mountSpike>;
  /** Graceful stop: no new requests, finish running ones and running jobs, then close connections. */
  stop(): Promise<void>;
}

export interface StartOptions {
  env?: Record<string, string | undefined>;
  /** Job handlers for the worker role; the app's own by default. */
  handlers?: (db: Db) => Handlers;
  superviseIntervalSeconds?: number | undefined;
  logger?: boolean;
  /** Where log lines go (tests read them); standard output by default. */
  logStream?: { write(line: string): void };
  /** Email for sign-in codes and reminders; SMTP_URL, or the development console sender. */
  email?: EmailSender;
  /** Web push for reminders; from the VAPID keys in .env by default (null: off). */
  push?: PushSender | null;
  /** Tests only: faster auction worker loops. */
  auctionWorker?: { tickMs?: number; botPollMs?: number };
  /** Tests only: the bots' pause before a turn (random 1 to 2 s otherwise). */
  botThinkMs?: () => number;
  /** Tests only: a metrics reader of their own. */
  metricsReader?: IMetricReader;
}

export async function startServer(
  settings: ServerSettings,
  o: StartOptions = {},
): Promise<Running> {
  const env = o.env ?? process.env;
  const { roles } = settings;
  const db = await openDb(settings.databaseUrl);
  const valkey = await openValkey(settings.valkeyUrl);
  const boss = await openBoss({
    connectionString: settings.databaseUrl,
    application: `arena-${roles.join('-')}`,
    superviseIntervalSeconds: o.superviseIntervalSeconds,
  });
  await createQueues(boss);
  const dev = devSpeed(env);
  // Finished seasons' archive files (P4-06). The ball-by-ball leaves the database only when
  // ARCHIVE_DIR names a folder that lasts: many hosts wipe the server's own disk at every deploy
  // (docs/adr/0073). Files written before are still read from the usual place.
  const archiveReads = localStore(env.ARCHIVE_DIR || '.data/archive');
  const archiveStore = env.ARCHIVE_DIR ? archiveReads : undefined;
  const roomEvents = new RoomEvents(valkey, settings.valkeyPrefix);
  const engine = new AuctionEngine(
    valkey,
    settings.valkeyPrefix,
    { stream: (id) => roomEvents.stream(id), seq: (id) => roomEvents.seqKey(id) },
    o.botThinkMs
      ? { thinkMs: o.botThinkMs }
      : dev.botThinkMs !== undefined
        ? { thinkMs: () => dev.botThinkMs as number }
        : {},
  );
  // Email and web push (P3-03; decision D5: SMTP). Set up once, for sign-in and reminders.
  const email = o.email ?? emailFromEnv(env);
  const push = o.push !== undefined ? o.push : pushFromEnv(env);
  const appUrl = (env.WEB_ORIGIN?.split(',')[0] ?? env.AUTH_URL ?? '').trim();
  const needsAuth = roles.includes('http') || roles.includes('ws');
  const authConfig = needsAuth
    ? {
        ...authConfigFromEnv(env, db.kyselyDialect(), email),
        // A banned account gets no session (README "Moderation", P1-14).
        isBanned: (userId: string) => isBanned(db, userId),
      }
    : undefined;
  /** ADMIN_EMAILS (owner decision, P1-14): the admin allow-list. */
  const admins = adminEmails(env.ADMIN_EMAILS);
  const auth: Auth | undefined = needsAuth
    ? createAuth(authConfig as NonNullable<typeof authConfig>)
    : undefined;

  const app = Fastify({
    trustProxy: settings.trustProxy,
    logger:
      o.logger === false
        ? false
        : {
            level: env.LOG_LEVEL ?? 'info',
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers["set-cookie"]',
            ],
            ...(o.logStream ? { stream: o.logStream } : {}),
          },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  const corsOrigin = env.CORS_ORIGIN?.replace(/\/$/, '');
  if (corsOrigin) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.headers.origin === corsOrigin) {
        reply.header('Access-Control-Allow-Origin', corsOrigin);
        reply.header('Access-Control-Allow-Credentials', 'true');
        reply.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        reply.header('Access-Control-Allow-Headers', 'Content-Type,Authorization');
        reply.header('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') return reply.status(204).send();
    });
  }
  app.setErrorHandler((e, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(e)) {
      const r = replyFor('VALIDATION_FAILED');
      return reply.status(r.status).send(r.body);
    }
    const known = toReply(e);
    if (known) return reply.status(known.status).send(known.body);
    req.log.error(e);
    // A failure on our side: a usage event for a signed-in account that opted in (code and route
    // pattern only, P2-07).
    const userId = userOf(req);
    if (userId)
      void track(
        db,
        userId,
        {
          event: 'ERROR',
          props: { code: 'INTERNAL_ERROR', route: req.routeOptions.url ?? 'unknown' },
        },
        req.log,
      );
    return reply
      .status(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' } });
  });

  let stopping = false;
  app.get('/healthz', { schema: { hide: true } }, async () => ({ status: 'ok', roles }));
  const readiness = async () => {
    const checks: Record<string, boolean> = { accepting: !stopping };
    checks.database = await db.query('SELECT 1').then(
      () => true,
      () => false,
    );
    checks.valkey = await valkey.ping().then(
      (p) => p === 'PONG',
      () => false,
    );
    return checks;
  };
  // Metrics (P7-04; docs/adr/0058). Every request is timed by its route pattern (never the path,
  // which holds ids); the health checks and the room socket are left out.
  const metrics = await startMetrics({
    roles,
    env,
    ready: async () => Object.values(await readiness()).every(Boolean),
    ...(o.metricsReader ? { reader: o.metricsReader } : {}),
  });
  app.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions.url ?? 'unmatched';
    if (route === '/healthz' || route === '/readyz' || route === '/ws') return;
    metrics.request(route, req.method, reply.statusCode, reply.elapsedTime / 1000);
  });
  app.get('/readyz', { schema: { hide: true } }, async (_req, reply) => {
    const checks = await readiness();
    const ok = Object.values(checks).every(Boolean);
    return reply.status(ok ? 200 : 503).send({ status: ok ? 'ready' : 'not ready', roles, checks });
  });

  if (roles.includes('http') && auth) {
    await app.register(swagger, {
      openapi: {
        info: {
          title: 'Auction Arena API',
          version: '0.1.0',
          description: 'Unofficial fan game. All routes need sign-in.',
        },
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
    app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
    mountAuth(app, auth, env.AUTH_URL as string);
    await app.register(
      async (api) =>
        apiRoutes(api, {
          db,
          auth,
          league: {
            db,
            attempts: valkeyJoinAttempts(valkey, undefined, `${settings.valkeyPrefix}:join`),
          },
          seats: { valkey, prefix: settings.valkeyPrefix },
          engine,
          roomEvents,
          admins,
          boss,
          matchTiming: dev.matches,
          archiveStore,
          archiveReads,
          googleEnabled: Boolean(authConfig?.google),
          pushPublicKey: push?.publicKey ?? null,
        }),
      { prefix: '/api' },
    );
    await syncAdmins(db, admins);
    await app.register(
      async (api) =>
        adminRoutes(api, {
          db,
          auth,
          admins,
          engine,
          events: roomEvents,
          valkey,
          prefix: settings.valkeyPrefix,
        }),
      { prefix: '/api/admin' },
    );
  }
  let gateway: Gateway | undefined;
  let spike: ReturnType<typeof mountSpike> | undefined;
  if (roles.includes('ws') && auth) {
    gateway = await mountGateway(app, {
      db,
      auth,
      valkey,
      prefix: settings.valkeyPrefix,
      liveSeatTtlMs: settings.liveSeatTtlMs,
      alert: async (a) => void (await boss.send('alerts.send', a)),
      engine,
      metrics,
      ...(dev.timing ? { timing: dev.timing } : {}),
    });
    // The 3D feasibility test (P6-01), development only.
    if (dev.spike) spike = mountSpike(app, auth, dev.spike);
  }
  let auctionWorker: AuctionWorker | undefined;
  if (roles.includes('worker')) {
    auctionWorker = await AuctionWorker.start(engine, valkey, db, {
      claimIdleMs: settings.ledgerClaimIdleMs,
      ...(dev.workerTickMs !== undefined
        ? { tickMs: dev.workerTickMs, botPollMs: dev.workerTickMs }
        : {}),
      ...o.auctionWorker,
      // Once an auction's last ledger entry is written, queue its finish (one job per room).
      onFinished: async (roomId) => {
        await boss.send('auction.finish', { roomId }, { singletonKey: roomId });
      },
    });
    await startWorkers(
      boss,
      o.handlers
        ? o.handlers(db)
        : appHandlers({
            db,
            engine,
            roomEvents,
            reminders: { email, push, appUrl, log: app.log },
            alerts: { push, valkey, prefix: settings.valkeyPrefix, log: app.log },
            matches: { boss, timing: dev.matches, store: archiveStore },
          }),
    );
    // What the alerts watch for stuck work (P7-04): the bid ledger, job queues, WAL archiving.
    metrics.addProbe(ledgerProbe(valkey, engine.ledgerKey));
    metrics.addProbe(jobsProbe(db, Object.keys(QUEUES)));
    metrics.addProbe(archiverProbe(db));
    await boss.schedule('identity.cleanup', '17 * * * *'); // every hour
    await boss.schedule('auction.retry-held', '41 * * * *'); // every hour
    await boss.send('auction.retry-held', {}); // and now: auctions left unfinished before a restart
    await boss.schedule('chat.purge', '23 3 * * *'); // daily: chat is kept 30 days
    await boss.schedule('analytics.purge', '37 3 * * *'); // daily: usage events are kept 12 months
    await boss.schedule('retention.sweep', '* * * * *'); // every minute: no window outlives its deadline
    await boss.schedule('trades.sweep', '* * * * *'); // every minute: no trade window outlives its 48 hours
    await boss.schedule('session.reminders', '* * * * *'); // every minute: reminders that are due
    await boss.schedule('matches.sweep', '* * * * *'); // every minute: no matchday step outlives its deadline
  }

  const url = await app.listen({ host: settings.host, port: settings.port });
  return {
    app,
    url,
    db,
    valkey,
    boss,
    roomEvents,
    engine,
    metrics,
    ...(auctionWorker ? { auctionWorker } : {}),
    ...(spike ? { spike } : {}),
    async stop() {
      stopping = true;
      await app.close(); // waits for running requests; closes WebSockets
      await gateway?.close(); // releases live seats of the closed sockets
      await auctionWorker?.stop();
      await boss.stop({ graceful: true, timeout: 30_000 }); // lets running jobs finish
      await metrics.shutdown(); // sends the last metrics
      valkey.disconnect();
      await db.close();
    },
  };
}
