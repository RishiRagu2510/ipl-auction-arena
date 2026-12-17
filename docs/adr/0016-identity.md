# ADR 0016: Identity (sign-in, sign-up gate, account deletion)

- Status: accepted
- Date: 17 December 2026
- Task: P1-03

## Decisions

1. **Build now, keys later (owner decision).** Better Auth 1.7.30 with the email-code plugin (6 digits, 5 minutes, 3 tries) and Google. Google is switched on only when a client id and secret are given; until the owner sets up D5 it is off, and tests use stand-in values only to check that switch. The email provider is undecided ("decide later"), so the module takes an `EmailSender`. The console sender prints codes for development and refuses to start in production.
2. **Tables in the `identity` schema.** Migration `0002_sign_in.sql` adds Better Auth's columns to `identity.users` (snake_case) and creates `sessions`, `accounts` and `verifications`. Better Auth makes no tables itself. Ids are PostgreSQL UUIDs. Better Auth's `getMigrations` cannot read schema-qualified names, so `missingSignInSchema` compares Better Auth's expected fields with `information_schema`. A test requires the list to be empty.
3. **Kysely over our own database client.** `Db.kyselyDialect()` gives Better Auth the same PGlite or `pg` pool the rest of the server uses. A small adapter replaces `kysely-pglite`, which has not been maintained since 2024.
4. **Signing in is not signing up.** A first sign-in creates an account in state `NEEDS_PROFILE`. `completeProfile` asks for a display name, the 18+ box (`AGE_NOT_CONFIRMED` without it) and the current terms version (`TERMS_NOT_ACCEPTED` for any other). `requirePlayer` guards every game action. `TERMS_VERSION` is `0.1` until the lawyer-reviewed terms replace the draft, and a new version will ask people to accept again.
5. **Account deletion keeps a tombstone.** The `users` row stays so contracts, results and chat keep their links. Email, name, picture, sessions, sign-in methods, codes, push subscriptions, profile and admin role are removed, and `deleted_at` is set. Others see "Former owner". The same email can later sign up as a new person with no history. The league module's `onAccountDeleted` hands the franchises to bots and passes the creator role to the most recently active human member. The README's attendance-based rule needs the session records that come with live sessions (P1-05 onwards), and will replace this. The server's `deleteAccount` runs both halves in one transaction.

6. **Settings from the environment.** `authConfigFromEnv` reads `AUTH_URL`, `AUTH_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. It refuses a short secret, an address that is not an origin, http in production, a non-Google client id, and only one of the two Google values. Its errors never contain a secret. The development address is `http://localhost:3000`, so Google must list `http://localhost:3000/api/auth/callback/google` as an authorised redirect URI (Better Auth's standard path). Production adds its own https address.
7. **Owner's Google client (17 December 2026).** The owner supplied a Google web client, which is kept only in the git-ignored `.env` (mode 600). `pnpm auth:check-google` confirms the server builds the right sign-in link and asks Google whether it knows the client. Neither this machine nor the cloud workspace can reach Google at present, so the first real Google sign-in is checked in a browser once the server has its routes.

## Not done here

- HTTP routes and the sign-in screens (with the server, P1-04 onwards and P1-10).
- A real email provider and Google client (D5, owner).
- Rate limits on sending codes beyond Better Auth's own (Valkey, with P1-04's limits).
