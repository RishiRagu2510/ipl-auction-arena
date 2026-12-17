# ADR 0018: Server skeleton (roles, API, jobs)

- Status: accepted
- Date: 17 December 2026
- Task: P1-05

## Owner decisions (17 December 2026)

1. **Real PostgreSQL now.** PGlite serves one process, but the roles run as separate processes sharing one database, so the server needs PostgreSQL 18. Locally it runs in Docker Compose with Valkey. CI runs a service container. Claude's shell runs PostgreSQL 18.7 from the `embedded-postgres` binaries, kept outside the repo. The server refuses a `pglite:` address with a message. PGlite stays for the fast module tests (`db`, `identity`, `league`).
2. **The routes already built go on the server**, so the owner can try them: sign-in (Better Auth under `/api/auth/*`), `GET /me`, `PUT /me/profile`, `DELETE /me`, `GET /me/leagues`, `POST /leagues`, `POST /leagues/join`, leave, password, room code and member removal.

## Choices the docs did not cover

3. **Roles and ports.** `--role=http|ws|worker`, a comma list, or `all` (the default for `pnpm dev`). A process listens on one port: `PORT` (3000) when it has http, else `WS_PORT` (3001) for ws, else `WORKER_PORT` (3002) for the worker's health checks. Each process has `/healthz` (alive) and `/readyz` (database and Valkey reachable, not stopping).
4. **Graceful stop** on SIGTERM or SIGINT: `/readyz` turns 503, Fastify stops taking requests and finishes running ones, WebSockets close, and pg-boss lets running jobs finish (up to 30 s). Then Valkey and the database close. Anything still running after 35 s ends the process with exit code 1.
5. **Jobs.** pg-boss 12 lives in the `jobs` schema. `enqueue(boss, tx, …)` writes a job through the caller's transaction, so the job and the change commit or roll back together (tested). Queues use heartbeats. A worker that dies stops heartbeating, and pg-boss retries the job on another worker. This instance checks every 10 s (pg-boss's default is 60 s), so a crashed worker's job is retried about 10 to 20 s after its heartbeat lapses. The first job is `identity.cleanup` (hourly), which removes expired sessions and sign-in codes.
6. **OpenAPI** comes from the Zod contracts (`fastify-type-provider-zod` 7 with `@fastify/swagger`) at `/openapi.json`, with a browsable page at `/docs`. Better Auth's own routes are left out of the document.
7. **Error replies** carry a contract code and plain words, never SQL or stack traces. Statuses: 400 validation; 401 not signed in; 403 age, terms, ban, not creator, wrong code or password; 404 not found; 409 league conflicts; 429 too many attempts; 500 `INTERNAL_ERROR` (a new contract code). Unknown failures are logged on the server only.
8. **Client address.** `TRUST_PROXY=true` only behind Caddy. Otherwise `X-Forwarded-For` is ignored, so nobody can dodge the per-network join limit with a forged header (tested against the Valkey counters).
9. **Logs.** Pino through Fastify. Request logs hold no headers or bodies. Cookie, authorization and set-cookie headers are redacted anyway. A test checks that no session cookie, room password or sign-in code appears in the logs.
10. **Valkey keys** carry `VALKEY_PREFIX` (default `arena`), so test runs and apps can share one Valkey without touching each other's counters.
11. **WebSocket skeleton** (`/ws` on the ws role): signed-in connections only (otherwise close code 4401), the protocol version check, command validation and `ping`/`pong` for the client clock. Every other command answers `NOT_IN_ROOM` until P1-06 adds rooms, seats, RESUME and the one-live-room lock.
12. **Test processes** start as one Node process with tsx loaded (`node --import tsx`), not through the tsx CLI. The CLI runs Node as a child, so a kill reached only the wrapper and the "killed" worker kept its job alive. The test caught this.
13. **Turborepo** passes `DATABASE_URL` and `VALKEY_URL` to test tasks (`passThroughEnv`). The test helpers also read the repo-root `.env`.

## Not done here

- Rooms, seat tokens, RESUME and the live-room lock (P1-06); an outbox relay to Valkey Streams (with the auction, P1-07); rate limits on sending sign-in codes in Valkey (Better Auth's own limits apply for now); OpenTelemetry and Sentry (phase 5).
