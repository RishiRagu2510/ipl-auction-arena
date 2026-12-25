# Auction Arena: project reference

Snapshot of 26 December 2026: commit `b1eb2cf` plus 40 uncommitted changes. Read this for where
things are and where the code no longer matches the documents. `README.md` is the design,
`ROADMAP.md` the task list, `docs/adr/` the reasons.

**Start here:** the README, ROADMAP and ADRs describe the game as of 20 December. Code written on
22 to 25 December is not in any of them. Sections 2 and 3 cover that gap.

## 1. What it is

A browser game for a league of friends: a live IPL-style auction (10 franchises, people or bots),
then a 24-match season with the drafted squads, repeated season after season. Unofficial, free, 18+.

Season flow: `SETUP → RETENTION (season 2 on) → AUCTION → TRADES → LEAGUE_STAGE → PLAYOFFS → COMPLETE → ARCHIVED`

| Part | Technology |
|---|---|
| Web app | React 19, Vite, Tailwind 4, TanStack Query; installable PWA |
| Server | Node, Fastify, `ws`; one app with roles `http`, `ws`, `worker` or `all` |
| Data stores | PostgreSQL 18 (truth), Valkey (live bids, timers, room events), pg-boss (jobs) |
| Sign-in | Better Auth: Google or an email code |
| Data pipeline | Python 3.14 with uv, in `data/` |
| Workspace | pnpm and Turborepo; 19 packages; Biome, Vitest, Playwright |

## 2. Built after 20 December, not in the documents

| Change | Main files | State |
|---|---|---|
| **Hand cricket**: a toss, then each ball both sides pick 1, 2, 3, 4 or 6; the same number is out; at most two 4s and two 6s an over | `shared/sim-engine/src/hand.ts`, `backend/server/src/services/matches.ts` (from line 1307), `frontend/web/src/season/hand.tsx`, table `tournament.hand` | Committed, with later uncommitted edits |
| **Retention rules changed**: none in a mega season; up to 6 in a mini season at slab prices (18, 14, 11, 18, 14 Cr; uncapped 4 Cr) | `shared/rules/src/season.ts` | Committed |
| Mini retention default 5 → 6; also changes every existing league set to 5 | league migrations `0012`, `0013` | Uncommitted |
| **Trades with bots**, bot-to-bot trades, a trade window even with one human owner | `services/trades.ts`, `services/finish.ts` | Uncommitted |
| Gemini decides a bot's answer to a trade; accepts if there is no key or the call fails | `services/gemini.ts` | Uncommitted |
| Custom bid amounts (any amount from the next step up), Skip player | `backend/modules/auction/src/lua.ts`, `frontend/web/src/auction/panel.tsx` | Uncommitted |
| "AI Squad Coach" (a formula in the browser, no AI call), shortlist, invite link | `frontend/web/src/auction/` (`panel.tsx`, `watchlist.ts`), `pages/league.tsx` | Uncommitted |
| Admin: edit a player, list all accounts | `backend/server/src/http/admin.ts` | Uncommitted |
| Player pool 463 → 447 (30 names out, 14 in; most ids renumbered) | `data/input/players.csv` | 458 committed, 447 uncommitted |
| Hosting on separate web and API addresses | `firebase.json`, `VITE_API_URL`, `CORS_ORIGIN`, cookie settings in `identity/src/auth.ts` | API address support is uncommitted |

### Conflicts with the written rules (owner to confirm which is right)

| Topic | README / CLAUDE.md | Code now |
|---|---|---|
| Mega retentions | Up to 6, at slab prices | None |
| Mini retentions | Up to 5, at last price | Up to 6, at slab prices |
| RTM cards | 5 minus kept | League limit (now 6) minus kept |
| Trades | Human owners only; needs two or more | Bots too; one human is enough |
| Bids | Next step only | Any amount from the next step up |
| Lot order | Reproducible from the stored seed | `catalogPlayers` now sorts with `random()`, so the seed alone may not reproduce it |

## 3. Known problems (checked 26 December)

**Fixed 26 December: an auction could not finish.** `finish.ts` used a column and a table that do
not exist, so after the last player (or Skip to tournament) the season stayed in AUCTION. See ADR 0066.

**Likely bugs, from reading the code**

1. Hand cricket's clock moves only when a browser requests the match. `dueHand` (the worker's
   query for overdue matches) is never called.
2. If the last ball of a hand cricket match times out, `handView` marks it DONE without storing a
   result.
3. The bot-trade answer calls Gemini (up to 4 seconds) inside a database transaction.
4. The admin player edit writes no audit row, though every admin action is meant to.

**Checks, run on a scratch copy**

| Check | Result |
|---|---|
| `pnpm typecheck`, `pnpm check:boundaries` | Pass |
| `pnpm lint` | Fails: 10 errors, 15 warnings |
| `shared/rules` | 10 of 15 test files cannot load: `players.csv` now has Windows (CRLF) line endings. With normal endings: 17 of 176 tests fail, mostly the retention rules |
| `shared/contracts` | 3 fail (1 with normal line endings: no example for `auction.skip_player`) |
| `frontend/web` | 6 of 79 fail (5 with normal line endings) |
| `frontend/sim-lab` | 1 of 5 fails (expects 463 players) |
| `shared/sim-engine` | Usually passes; a test failed now and then, also on the 20 December commit |
| Whole server suite (run later, after the fix) | 21 of 231 fail, the same ones as before it: old retention, bid and player-count expectations |
| Playwright | Only `skip-solo.spec.ts` run (passes). Older browser tests stop at Create league, which no longer has a team picker |
| Python tests | **Not run** (Python 3.14) |

At the 20 December commit (`c4a08eb`), the rules, contracts, web and sim-lab tests all passed.
Hand cricket has engine tests but no server or browser tests.

## 4. Where things are

| To change | Look in |
|---|---|
| Money, bid steps, squad limits, retentions, RTM, trades, bots, table | `shared/rules/src/` |
| Match simulation, hand cricket | `shared/sim-engine/src/` (`match.ts`, `hand.ts`) |
| API and WebSocket message shapes, error codes | `shared/contracts/src/` (`http.ts`, `ws.ts`, `errors.ts`) |
| Live auction: bids, timer, skipping | `backend/modules/auction/src/` (`lua.ts`, `engine.ts`) |
| Leagues, seasons, contracts, chat, ratings | `backend/modules/league/src/` |
| Sign-in, profiles, bans | `backend/modules/identity/src/` |
| Players, teams, imports | `backend/modules/catalog/src/` |
| Fixtures, matchdays, results | `backend/modules/tournament/src/` |
| HTTP routes | `backend/server/src/http/routes.ts` |
| Work that spans modules (finish, matches, trades) | `backend/server/src/services/` |
| Timed work | `backend/server/src/jobs/handlers.ts` |
| Live room connection | `backend/server/src/ws/gateway.ts`, `frontend/sdk/src/room.ts` |
| Screens | `frontend/web/src/` (`pages`, `auction`, `season`, `history`, `admin`) |
| Database schema | `backend/modules/*/migrations/`; add a new file, never edit an applied one |
| Load tests, rules lab, friend link | `tools/load`, `tools/rules-lab`, `tools/share` |
| Backups, monitoring | `infra/backup`, `infra/monitoring` |

The biggest files, so read them in parts: `services/matches.ts` (1,765 lines), `http/routes.ts`
(1,366), `contracts/src/http.ts` (1,202), `sim-engine/src/match.ts` (1,052).

The README's structure section lists folders that do not exist: `backend/modules/match-session`,
`frontend/auction-ui`, `frontend/tournament-ui`, `infra/docker`, `infra/tofu`.

## 5. Running it

```bash
docker compose -f infra/compose/dev.yml --env-file .env up -d   # PostgreSQL 55432, Valkey 56379
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev                    # web http://localhost:5173, API http://localhost:3000/docs
pnpm share                  # temporary public link; stop pnpm dev first (docs/share.md)
pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries
cd data && uv sync && uv run pytest
```

- Sign-in codes print in the terminal unless SMTP is set. Fast-auction settings for testing are in
  `docs/owner-checks.md`.
- Renumbered player ids: read ADR 0030 before seeding a database that already has leagues.
- `.env` holds real secrets and is ignored by git. `GEMINI_API_KEY`, `CORS_ORIGIN` and
  `VITE_API_URL` are used by the code but missing from `.env.example`.

## 6. Hosting

- **Web:** Firebase Hosting, project `auction-arena-25`, serving `frontend/web/dist`. Last deploy
  recorded: 25 December, 20:25 UTC. That build contains uncommitted work.
- **API:** that build calls `https://ipl-auction-arena-wsnc.onrender.com` (Render). There is no
  Render configuration in the folder, and which code runs there is **not known** from it.
- `finish.ts` was last edited at 20:51 UTC that day, after the web deploy.
- Code: `github.com/RishiRagu2510/Auction-Arena`, branch `main`.
- The documents still say "not yet deployed" and plan DigitalOcean with Cloudflare.

## 7. Still open

- Owner checks for gates G2 to G5, and VoiceOver (P7-03): `docs/owner-checks.md`
- Lawyer review of the terms and privacy drafts (P3-05, P7-05)
- Final name and licence (D7); operator and grievance contact (D8)
- Players in current IPL squads (rest of D2)
- Staged rollout (P7-06); live 3D matches (approved, not built beyond the `/spike` test)

## 8. Safe to ignore

`Claude outputs/`, `.e2e/`, `.share/` (logs and old working copies), `.turbo/`, `.DS_Store`.
Keep `.data/` (local database and season archives) and `data/raw/` (original source files, not in git).
