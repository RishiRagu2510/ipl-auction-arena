# ADR 0015: Database, migrations and seed

- Status: accepted
- Date: 17 December 2026
- Task: P1-02

## Decisions

1. **PGlite now, Docker later (owner decision).** `DATABASE_URL` chooses the database:
   - `pglite:memory` for tests;
   - `pglite:<folder>` for local development (the default is `pglite:.data/pg`, which git ignores);
   - `postgres://…` for Docker Compose, staging and production.

   PGlite (0.6.3) is real PostgreSQL running inside Node. `infra/compose/dev.yml` (`postgres:18`, `valkey/valkey:9.2`) is ready for when Docker Desktop is installed; it has not been run here.
2. **One schema per module (README boundary rule 2).** The schemas are `identity`, `catalog`, `league`, `auction` and `tournament`. Each module package holds its own numbered SQL files in `migrations/` and exports their folder. Chat, scheduled sessions and history live in `league`. Admin, bans, the audit log, push subscriptions and analytics live in `identity`. Foreign keys cross schemas as in the README (for example `league.contracts → catalog.players`); code still reads only its own module's tables.
3. **Plain SQL migrations, not drizzle-kit.** The README's schema relies on a constraint trigger (the retention cap) that drizzle-kit cannot express. `backend/server/src/db/migrate.ts` applies the modules in a fixed order (identity, catalog, league, auction, tournament). Each file runs once, in its own transaction, and is recorded in `public.schema_migrations` with its SHA-256. A file that changed after it was applied is refused, so a change needs a new migration. Drizzle may still be used for queries from P1-04.
4. **Seed (`@arena/catalog`).** It loads `teams.csv`, `players.csv` (each row checked with the contract `PlayerSummary`), the approved role ratings and model (refused unless `status` is `APPROVED`), and the base rates (schema 2). Everything goes in one transaction with upserts, so it can run again and writes nothing if any row is wrong.
5. **Changes from the README's SQL:**
   - `seasons.status` allows `ARCHIVED`. The README's state diagram and rollover need it, but its `CHECK` left it out (a README bug).
   - The player checks use `COALESCE`, because a `CHECK` passes when its expression is NULL. A pace bowler or all-rounder without a bowling style is now refused, and a test covers it.
   - `leagues.room_code` is checked against the room-code alphabet (ADR 0014). `max_league_adjustment` is a league setting (README "Ratings after each season"). `contracts.source` includes `ACCELERATED`.
   - `players.generated_for_league` is **left out** until decision D1. It is only needed if generated players are chosen.
   - `identity.users` is the README stub. The sign-in library in P1-03 may reshape it.
   - `auction.rooms` and `tournament.tournaments` are stubs that gain their tables in P1-07 and phase 4.
6. **Test data.** Constraint tests create throwaway test users and leagues in an in-memory test database (allowed by ROADMAP constraint 1). Players and franchises are always the real seeded rows.
