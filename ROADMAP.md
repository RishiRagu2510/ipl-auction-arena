# AUCTION ARENA: Roadmap for the coding agent

This file is the task list. It tells you **what to build, in what order, and how to know a task is finished**. Read it with `CLAUDE.md` (working rules) and `README.md` (the full design). `BUILD_PLAN.md` explains the reasoning behind the order.

---

## 0. How to use this file

1. Read `CLAUDE.md`, then `README.md`, then this file. If they disagree, **`README.md` wins** for rules and design; this file wins for order of work.
2. Work on **one task at a time**, in ID order, unless a task is marked blocked. Do not start a phase before the previous gate (section 6) has passed.
3. Before each task: restate the goal in two lines, list the files you will touch, write the tests first when the task is rules or logic.
4. After each task: run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:boundaries` (and the Python tests for `data/`). Tick the box here, add one line to the progress log (section 8), and stop to show the owner what changed.
5. If a task needs an **open decision** (section 4) that has not been answered, **stop and ask**. Never invent the answer, and never invent data.
6. Anything not specified here or in the README: choose the simplest option, record it as a short decision record in `docs/adr/`, and tell the owner.

## 1. The product in ten lines

- A web game: friends run a live **IPL-style auction**, then play a **season** with the squads they drafted. Unofficial and free; virtual money only.
- **10 franchises** per league, each run by a person or a bot. 2 to 10 humans.
- **Accounts are required** (Google or email code; 18+ confirmed) because league history is saved.
- A league has a **room code that never expires, plus a password**. One account can belong to many leagues (limit 10) but can be **live in only one room at a time**.
- **Season 1** is a **mega auction** (empty squads, ₹120 Cr purse). Later seasons are **mini auctions** (keep up to 5, RTM cards = 5 minus kept). A **mega** returns every 3 seasons (up to 6 retentions: 5 capped, 2 uncapped, slab prices; no RTM).
- Season format: **Table A and Table B**, 5 teams each, each team plays the other 4 in its table once (20 league matches), top 2 of each table go to IPL-style playoffs (4 more matches).
- Players have **0 to 99 ratings** that start from an owner-approved value for their role and then change with each league's own results (no real IPL history is used per player); the server simulates matches, with league-wide base rates from real IPL ball-by-ball data. Later, two human owners can play a fixture **live in 3D** (both must agree).
- Each lot shows the player's **Arena record** (his numbers in this league). **No real IPL statistics are shown anywhere.**
- Everything happens in **live sessions** (like a room). Leagues never share data with each other.
- Stack: TypeScript monorepo (Node, Fastify, PostgreSQL, Valkey, pg-boss), React/Vite web app (PWA), Python for the data pipeline. See README section 3.

## 2. Hard constraints (never break these)

1. **Real data only.** No mock, sample or invented players, teams, users or results in the product, the demo or the seed data. Test inputs come from real records. Load tests use throwaway test accounts in a test environment. What the game produces (prices, results, stats, rating updates) is real game output.
2. **Unofficial.** Do not use official logos, team marks or player photographs. Real team and player names and colours are allowed with an "unofficial" disclaimer; keep all names in the data file so they can be changed or hidden fast. Do not scrape iplt20.com. Do not show real IPL statistics.
3. **Server is the authority.** Clients never decide a bid, a ball, a result or a rule. Every rule check is on the server and in `shared/rules`.
4. **18+ only**, confirmed at sign-up. Record terms acceptance with a version.
5. **Determinism.** `rules`, `sim-engine` and `cricket-physics` take a seed, never call `Math.random`, and have the same output for the same seed.
6. **Module boundaries** (README section 5) are enforced in CI. Do not bypass them.
7. **Money is an integer number of lakh** (₹1 Cr = 100 lakh; ₹120 Cr = 12,000). **Balls are integers** (`19.4` overs = 118 balls). Never use floating point for money or balls.
8. **Leagues are isolated.** Nothing is combined across leagues: history, stats, ratings and chat are per league.
9. **Every rule that the README calls a "league setting" is a column on `leagues` with the README default.** A season stores a frozen copy of its rules (`seasons.ruleset`); changing a setting affects the next season only.
10. **Secrets** live in environment variables, never in git. Room passwords are hashed. No passwords, tokens or message text in logs.
11. **Accessibility** on the auction screen: keyboard only, screen-reader announcements for price changes and timer states.
12. **Privacy.** Analytics are opt-in; reminders can be switched off; account deletion replaces the name in other members' history with "Former owner".

## 3. Conventions

- **Language and tooling:** TypeScript (strict), pnpm workspaces, Turborepo, Biome, Vitest, fast-check for property tests, Playwright for end-to-end, k6 for load. Python with `uv` for `data/`. Versions in the README were chosen at design time: **check current stable versions before pinning them**, and record any change in an ADR.
- **Layout:** `backend/` (server only), `frontend/` (browser only), `shared/` (pure packages used by both), `data/` (Python). Packages are named `@arena/<folder>`. See README section 5 and `docs/adr/0001`.
- **Names:** season numbers start at 1. Season kinds `MEGA` and `MINI`. Contract sources `AUCTION`, `RETAINED`, `RTM`, `FILL`. Franchise ids 1 to 10.
- **Errors:** every rejected action returns a stable machine code (for example `PURSE_EXCEEDED`, `TOO_MANY_RETENTIONS`, `RTM_NOT_ALLOWED`) defined in `shared/contracts`.
- **Time:** store UTC; the server owns all deadlines; clients display the server's time.
- **Protocol:** every WebSocket message has a `version` and a sequence number; clients can RESUME after a disconnect.
- **Commits:** small, one task per commit, message starts with the task ID, for example `P1-07: atomic bid script`.
- **Tests:** a task is not done without tests. Rules and simulation get unit and property tests. Anything concurrent gets an integration test.

## 4. Open decisions (stop and ask if you reach one)

| ID | Decision | Blocks | Owner's status |
|---|---|---|---|
| D1 | Short squads after the auction: **(A)** reserve list of real uncapped domestic players in the data file, **(B)** allow short squads down to a minimum, **(C)** generated players labelled fictional (breaks "real data only") | P1-09 | **Decided 17 Dec 2026: (A).** Real unsold players fill first, then the reserve list. File format in `docs/data/reserve-players.md`; the owner prepares the file |
| D2 | The real files: `players.csv` (every row with an auction set and base price), `teams.csv` and the Cricsheet IPL ball-by-ball files | P0-05 onward | **All three in hand, 17 Dec 2026** (ADR 0003, 0005, 0007). Current-squad players still to follow |
| D3 | Ratings (README "Ratings after each season") | P0-06, P5-04 | **Decided 17 December 2026:** no per-player ratings from real history; role starting values plus a league adjustment, ±5 a season, ±15 in total, K = 300 and 240 balls; newcomers start from their role's value; Cricsheet only for league-wide base rates. **Closed:** starting values approved 17 Dec 2026 (ADR 0010) |
| D4 | Full list of 3D field-placement restrictions beyond the powerplay circle limits | later 3D | Not written |
| D5 | Google sign-in client and an email provider key | P1-03 | Google client supplied 17 Dec 2026 (in `.env` only; redirect URI to register; first browser sign-in pending). Email provider not chosen: development prints codes to the terminal |
| D6 | Team size and target launch date | planning only | Not given |
| D7 | Licence and final name | before launch | Deferred by the owner |
| D8 | Operator name, contact and grievance contact for the legal drafts | before launch | Not given |

## 5. Phases and tasks

`[ ]` means not done. Each task lists its **goal** and **done when**.

### Phase 0: Rules lab (headless, no screens)

Purpose: find out if the rules produce a fair, playable game before building any UI.

- [x] **P0-01 Workspace skeleton.** pnpm workspace, Turborepo, Biome, Vitest, fast-check; empty `shared/rules`, `shared/sim-engine`, `shared/config`; CI workflow running lint, test and the boundary check. *Done when:* `pnpm test`, `pnpm lint` and `pnpm check:boundaries` pass on the empty skeleton, and a deliberately illegal import makes CI fail.
- [x] **P0-02 Money and squad rules.** Bid increments (below ₹1 Cr: 5L; 1 to 2 Cr: 10L; 2 to 5 Cr: 20L; ₹5 Cr and above: 25L), `maxBid` (purse minus ₹30L for each slot still needed to reach 18), `seasonPurse(seasonNo, base=12000, growth=500)`, squad checks (18 to 25 players, at most 8 overseas, minimum base price ₹30L). *Done when:* property tests show a franchise that always bids within `maxBid` can always still complete 18 players. Done 17 Dec 2026 with real player records (ADR 0002, 0004).
- [x] **P0-03 Season and retention rules.** `seasonKind(seasonNo, megaEvery=3)`; `checkRetentions` for MEGA (max 6; 5 capped at 18, 14, 11, 18, 14 Cr in order; 2 uncapped at 4 Cr; none in season 1) and MINI (max `miniMaxRetentions`=5 at last price); purse check; `rtmCards` (MINI only, `miniMaxRetentions` minus retained, when `rtmInMini`). *Done when:* the README's examples pass (keep 3, get 2 cards; a 6th mini retention is rejected; mega cost uses the slab order).
- [x] **P0-04 Tournament rules.** Table A/B fixtures (5 teams per table, circle method, 5 rounds, one rest per round, 2 home and 2 away per team, at most one match per team per matchday); table order (points, wins, net run rate, wickets per fair ball, seeded draw); net run rate with all-out counted as 20 overs; playoff seeding (table winners seeds 1 and 2, runners-up 3 and 4, each pair ordered by the table order across tables); Qualifier 1, Eliminator, Qualifier 2, Final. *Done when:* property tests over many seeds show every pair in a table meets once, 4 matches per team, 20 league matches, and no same-table pair in Qualifier 1 or the Eliminator.
- [x] **P0-05 Real data ingest (Python).** Loaders and validators in `data/src/arena_data/ingest/` for the Cricsheet IPL files, `teams.csv` (`franchise_id`, `team_name`, `short_code`, `primary_colour`, `secondary_colour`) and `players.csv` (columns: `player_name`, `country`, `is_overseas`, `is_capped`, `role`, `bowling_style`, `batting_hand`, `current_ipl_team`, `in_2027_pool`, `auction_set`, `base_price_lakh`). Report rows that fail validation; never fill gaps with invented values. *Blocked by D2.* *Done when:* the real files load, and the validator reports counts and every rejected row. *Progress:* the auction-list converter and the `players.csv` validator are done (ADR 0003); the `teams.csv` builder and validator are done (ADR 0005); the Cricsheet loader and validator are done (ADR 0007). Done 17 Dec 2026.
- [x] **P0-06 Base rates and role starting ratings.** From the Cricsheet IPL files, league-wide base rates per phase (powerplay, middle, death): dots, singles, twos, threes, fours, sixes, wickets and each kind of extra, as totals over all matches and never per player; export `base-rates.json` with a schema version. Propose one `bat` and `bowl` starting value per role (BAT, WK, AR, PACE, SPIN) in an ADR, with the reasoning, for the owner to approve; export `role-ratings-v1.json`. *Done when:* both files match their schemas, the base rates are printed beside the match totals they came from, and the owner has approved the starting values. *Progress:* base rates and role evidence done (ADR 0007, seasons 2023–2026, phases 1–6, 7–15, 16–20). Role starting values and model strengths fitted and **approved by the owner on 17 Dec 2026** (ADR 0010, `data/out/role-ratings-v1.json`).
- [x] **P0-07 Simulation engine v0.** Seeded ball-by-ball T20 simulation from ratings: 20 overs, powerplay, 4 overs per bowler, no consecutive overs, wides, no balls with free hit, byes, leg byes, wickets, innings result. Impact Player and Super Over may be stubbed here and are required in P4-02. *Done when:* same seed, same scorecard; average first-innings scores over many matches are in a believable T20 range when compared with the base rates and match totals from P0-06.
- [x] **P0-08 Bot policy.** Explainable bidding and retention rules for bots (value from rating and role, squad needs, overseas and purse limits). *Done when:* bots never produce an illegal bid or retention in property tests.
- [x] **P0-09 `pnpm sim` command.** `pnpm sim --leagues 100 --seasons 5 --seed 42` runs mega auction, season, retentions, mini auctions and prints a report on: purse use, price levels, retention behaviour, RTM card use, strength spread, title distribution, tie rate on points at the playoff cut line, how often net run rate decides it, and score realism. *Done when:* the run has no rule violations and identical output for the same seed.
- [x] **P0-10 Review with the owner.** Walk through the report. Record any rule change in `README.md` and an ADR before phase 1.

### Phase 1: Auction, season 1 (mega)

- [x] **P1-01 `shared/contracts`.** Zod schemas, error codes, WebSocket event types (all versioned), generated API client types. *Done when:* a schema change breaks the build of every consumer.
- [x] **P1-02 Database.** Migrations for the README schema (leagues with all settings columns, league_franchises, seasons, contracts with the one-active-contract index, season_retentions and its cap trigger, season_groups, season_awards, season_archives, user_profiles, chat tables, scheduled_sessions, push_subscriptions, chat_reports, admin tables, analytics_events); Docker Compose for PostgreSQL and Valkey; seed command that loads the **real** `players.csv`, `teams.csv`, the role starting ratings and the base rates. *Done when:* `pnpm db:migrate && pnpm db:seed` works on an empty database and the README's constraint tests pass (a mini season accepts 5 retentions and rejects a 6th; a player cannot have two active contracts).
- [x] **P1-03 Identity.** Better Auth with Google and email code; 18+ confirmation and terms acceptance (with version) at sign-up; sessions; account deletion replacing the name with "Former owner" in other members' history. *Blocked by D5.* *Done when:* a new user can sign up, is refused without the 18+ box, and a deleted account leaves league history intact.
- [x] **P1-04 League module.** Create a league (room code, hashed password), join with code and password, the same error for a wrong code or password, 5 failed tries per 15 minutes then a 15-minute lock (Valkey counters) plus a per-IP limit, leave, remove member, change password, replace room code, "My leagues", limit of 10 leagues per account, one franchise per league, bot takes a vacated franchise. *Done when:* the README's join tests pass.
- [x] **P1-05 Server skeleton.** One Fastify app with `--role=http|ws|worker`, OpenAPI from the Zod schemas, health checks, graceful shutdown, pg-boss jobs written in the same transaction as state changes. *Done when:* each role starts alone and together, and a killed worker's job is picked up by another.
- [x] **P1-06 WebSocket gateway.** Versioned protocol with sequence numbers, seat tokens (one per room per user), RESUME after disconnect, newest tab takes the seat, the **one-live-room-at-a-time** lock. *Done when:* a client that drops mid-auction resumes with no missed or duplicated events, and opening a second live room is refused with a message naming the first.
- [x] **P1-07 Auction engine.** Atomic Valkey scripts for bids (check lot, price, increment, sequence, purse, `maxBid`, squad and overseas limits); lot lifecycle in `auction_set` order using the real set numbers and base prices from the data file; server-owned timer (default 10 s, reset to full on every bid, "going once" at 6 s, "going twice" at 3 s); idempotent bid ids; a ledger in PostgreSQL. *Done when:* 10,000 pairs of bids 20 ms apart give exactly one winner each, and killing a worker loses no accepted bid.
- [x] **P1-08 Bots.** Fill empty franchises with the P0-08 policy; humans can join a bot franchise later at a safe point (between lots). *Done when:* an auction with 1 human and 9 bots completes.
- [ ] **P1-09 Unsold players and short squads.** Accelerated round for unsold players (setting `accelerated_round`, default on). Short-squad handling **per decision D1**. *Blocked by D1.* *Done when:* every franchise ends with at least the legal minimum under the chosen option.
- [x] **P1-10 Finish the auction.** Write contracts (`AUCTION`), purses, league and season state moves from auction to the next state; squads saved. *Done when:* ten franchises finish with legal squads that match the ledger exactly.
- [x] **P1-11 Web shell.** Vite app, routes, auth screens, "My leagues", league lobby, room join, PWA manifest and service worker shell. *Done when:* the whole path from sign-up to entering a room works in a browser.
- [x] **P1-12 Auction room UI.** Lot screen (player, base price, current bid, timer, bid button, purses and squad boards, set breaks), the empty-state Arena record panel ("No Arena matches yet"), announcements for screen readers. *Done when:* a full auction can be played with the keyboard only, and Playwright covers a complete auction.
- [ ] **P1-13 Chat v1.** Room chat over the WebSocket: 300 characters, one message per second, profanity filter, Report button, creator mute and remove, 30-day deletion job. *Done when:* the README chat tests pass.
- [ ] **P1-14 Admin v1.** Admin allow-list with recent sign-in, audit log, player-data import with a preview (nothing changes until confirmed). *Done when:* a non-admin gets 403 on every admin route and every admin action writes an audit row.
- [ ] **P1-15 Load and chaos tests.** k6 scenarios: double bid, 1,000 bidders, worker failover, reconnect storm. *Done when:* the targets in README section 8 are met.

### Phase 2: Auction, season 2 (mini)

- [ ] **P2-01 Season rollover.** The league creator starts the next season in the live room; contracts carry over; the season's frozen ruleset and purse (`seasonPurse`) are created. *Done when:* season 2 starts from season 1 squads with the right purses.
- [ ] **P2-02 Retention window.** Opens when the next season starts; default 10 minutes or until everyone has submitted; picks hidden until it closes, then revealed together; missed deadline applies `retention_default` (`AUTO_TOP`); bots keep automatically; events `retention.opened`, `.submitted` (count only), `.closed`, `.revealed`. *Done when:* a human who goes offline does not stall the league.
- [ ] **P2-03 Retention screen and validation.** UI for choosing up to 5 players; server uses `checkRetentions`; retained prices are deducted from the purse; retained players keep a `RETAINED` contract. *Done when:* the 6th pick, a duplicate pick and a cost over the purse are all rejected with the right codes.
- [ ] **P2-04 RTM.** Cards = 5 minus retained (when `rtm_in_mini`); when a player a franchise released is won by someone else, the releasing franchise is offered a match of the winning bid within a short timer; a used card creates an `RTM` contract; cards and purse are checked. *Done when:* property tests show cards never exceed the allowance and an RTM never breaks squad or purse limits.
- [ ] **P2-05 Pool builder.** Released players, earlier unsold players who are still active, and new entrants from the real `yearly_entrants.csv`; hidden or retired players excluded. *Done when:* nobody under contract is ever in the pool.
- [ ] **P2-06 Developer-only "finish season" action** so seasons can advance before the tournament exists. Behind an environment flag; removed in P4-07.
- [ ] **P2-07 Usage events table and analytics consent switch** (opt-in, no IP or chat text, 12-month deletion job).
- [ ] **P2-08 End-to-end test.** Season 1 auction, finish, season 2 mini auction. *Done when:* the README's season-2 acceptance checks pass.

### Phase 3: Auction, season 3 and onward

- [ ] **P3-01 The cycle.** Season 3 mini; season 4 mega with up to 6 retentions (5 capped, 2 uncapped), slab prices, **no RTM**; `mega_every` is a league setting. *Done when:* the kind follows the cycle for at least 8 created seasons.
- [ ] **P3-02 Auction history screens.** Squads by season, who bought whom and at what price, retention and RTM prices. Only members of the league can see them.
- [ ] **P3-03 Scheduled sessions and reminders.** Creator schedules a session; email reminders 24 hours and 15 minutes before; web push 15 minutes before for those who allowed it; per-user switches; reminders never contain the password. *Done when:* each reminder is sent once and nothing goes to people who opted out.
- [ ] **P3-04 Admin v2.** Report queue, ban and unban, hide or rename a player quickly (placeholder name), all in the audit log. *Done when:* a banned account cannot sign in and its franchise goes to a bot.
- [ ] **P3-05 Terms and privacy pages** with acceptance recording; text comes from the drafts after lawyer review.

### Phase 4: Tournament

- [ ] **P4-01 Table draw and fixtures.** Seeded draw into Table A and B when the season is created (previous champion and runner-up in different tables once a champion exists); fixtures persisted with 2 home and 2 away per team. `group_meetings` setting (1 or 2).
- [ ] **P4-02 Full `sim-engine`.** Add Impact Player (one swap, allowed moments), overseas XI limits, Super Over, no-result handling, and **game situation** (protecting wickets when the tail is in, chase pressure; P0-10 review: v0 has first innings all out 14% of the time against 7.7% in real IPL); keep determinism. *Done when:* the engine's checks on net run rate, table order and caps pass.
- [ ] **P4-03 Lineups and deadlines.** Playing XI plus up to 5 Impact substitutes, captain and wicketkeeper; lineup deadline (default 3 minutes); AI cover for absent owners; ready check (45 seconds). *Done when:* a full season completes with two humans offline.
- [ ] **P4-04 Standings, playoffs and jobs.** Table, Orange and Purple Caps, bracket, season state moves, all driven by pg-boss jobs.
- [ ] **P4-05 Tactical match center UI.** Over-by-over calls for matches the owner chooses to play; quick-simulate option.
- [ ] **P4-06 Awards and archive.** Champion, runner-up, Orange Cap, Purple Cap, most sixes, MVP; ball-by-ball moved to compressed object storage after the season; summary tables stay in the database.
- [ ] **P4-07 Real rollover.** Replace the developer "finish season" action with the real season end; remove the flag.
- [ ] **P4-08 History screens for matches.** Final tables, scorecards, ball-by-ball, trophy cabinet.

### Phase 5: Player stats

- [ ] **P5-01 Stats write path.** `league_player_season_stats` filled after every match (Super Overs excluded), fixed at the season rollover. *Done when:* career totals equal the sum of seasons and match the scorecards.
- [ ] **P5-02 Lot-screen panel.** Arena record (career and by season), sent inside `lot.opened` and preloaded for the next 3 lots; dashes when a divisor is zero; "No Arena matches yet" in season 1.
- [ ] **P5-03 Career pages** inside the league history.
- [ ] **P5-04 Rating update design check.** Write the decided design (D3) as an ADR; run a 20-season simulation from the approved role starting values with the simulator's calibration table; check that the spread of ratings stays stable and that ratings do not drift toward luck; tune K and the limits if not, and agree any change with the owner.
- [ ] **P5-05 Rating update implementation.** `league_player_ratings` per league with the role starting value, adjustments and `start_version`; computed only at the season rollover from `league_player_season_stats` (Super Over balls excluded); batting from runs per ball and balls per dismissal, bowling from runs per ball and balls per wicket, against the league average; weight `balls / (balls + K)`; at most 5 points a season; adjustment within ±15; no change under about 30 balls faced or 24 balls bowled; newcomers start from their role's value; frozen when the next season is created. *Done when:* the same results give the same update on every run, and the README's ratings tests pass.

### Phase 6: 3D feasibility test (about one week, may be thrown away)

- [ ] **P6-01 Spike.** Two browsers, one stadium, one pitch, two characters, one delivery with pitch map, aiming cone and timing meter; the server judges timing using the README's `judgeShot`. Test with artificial lag of 20 to 300 ms and a forced disconnect. **Go** only if: a player at 150 ms round trip reaches the perfect window about as often as at 30 ms (within 2 percentage points), 60 fps holds for an over on a mid-range Android phone, and the first-load download is within budget.

### Phase 7: Launch hardening

- [ ] **P7-01** Full load tests and failover drills.
- [ ] **P7-02** Backup and restore drill.
- [ ] **P7-03** Accessibility audit with no open blockers.
- [ ] **P7-04** Dashboards, alerts and error and performance monitoring.
- [ ] **P7-05** Lawyer review of terms and privacy policy; the 18+ gate; trademark search for the final name; fill the placeholders (D7, D8).
- [ ] **P7-06** Chat moderation check, then a staged rollout to a small group.

### Later: Live 3D match center (only after P6-01 says go)

Server match room with scheduled releases and timestamped inputs; tactics and field-placement setup window before each over (the field is checked against the playing-conditions limits, powerplay circle limits first; the full list is decision D4); fielders that move automatically; pause, save and continue in a later session (both owners agree to save; the saved state is the seed, lineups, tactics and ball log); read-only spectator feed for league members that never shows a hidden pick; AI cover for disconnects; free 3D assets with their licences recorded in `assets/LICENSES.md`. Only between two human-owned franchises, only full matches, and the result counts in the table.

## 6. Gates (a phase is finished only when all of these are true)

| Gate | Pass conditions |
|---|---|
| **G0** | P0 tasks ticked; 100 leagues times 5 seasons with no rule violation; identical output for the same seed; the report reviewed with the owner; rule changes recorded in the README **Passed 17 Dec 2026** (owner) |
| **G1** | P1 tasks ticked; the 10,000-pair bid test and the kill test pass; keyboard-only auction passes; a 10-franchise auction ends with legal squads |
| **G2** | A season 2 mini auction runs from season 1 squads; retention, RTM and purse rules verified by tests and by hand |
| **G3** | 8 seasons created with the right kinds; scheduled reminders verified; admin tools verified |
| **G4** | A full 24-match season completes with two humans offline, rolls over, and the history is viewable |
| **G5** | Stats match scorecards; ratings change at most 5 points and only at the rollover |
| **G6** | Go or no-go for the 3D match center, written down with the measurements |
| **G7** | All P7 tasks ticked; the owner decides on launch |

## 7. Definition of done for every task

- Code and tests merged; `pnpm lint`, `pnpm test`, `pnpm check:boundaries` pass (and `uv run pytest` for `data/`).
- Behaviour matches the README; if you had to choose something the README does not say, there is an ADR in `docs/adr/`.
- No invented data, no secrets, no personal data in logs.
- The box is ticked above and the progress log has a line.
- You have told the owner what to look at, and how to run it.

## 8. Progress log

| Date | Task | Result | Notes for the owner |
|---|---|---|---|
| 2026-12-17 | Docs | Owner decisions recorded: `backend/` `frontend/` `shared/` layout; no per-player ratings from real history (role starting values plus league adjustment; Cricsheet only for league-wide base rates); `teams.csv` added; D2 and D3 updated | Read README sections 2 ("Ratings after each season"), 5 and 10 |
| 2026-12-17 | P0-01 | Done. pnpm 12.29 workspace, Turborepo, Biome, Vitest, TypeScript 7; empty `@arena/rules` and `@arena/sim-engine`; `@arena/config` with TypeScript bases and the boundary check (17 tests, including a determinism guard); CI workflow. Lint, typecheck, tests and boundary check pass; an illegal import and a `Math.random` call both fail the check | Run `pnpm install`, then `pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries`. See `docs/adr/0001` |
| 2026-12-17 | P0-02 (part 1) | Bid increments, `nextBid`, `seasonPurse`, `maxBid` and lakh checks in `@arena/rules`, 24 tests from README values; slab boundaries and the `maxBid` floor in ADR 0002. **Not ticked:** squad checks and the property tests wait for `players.csv` | Read `shared/rules/src/money.ts` and `docs/adr/0002`; say if ₹2 Cr should stay in the 20L slab |
| 2026-12-17 | D2 / P0-05 (part) | `data/` Python project (3.14, uv, pytest); converter from the official IPL 2027 auction list and `players.csv` validator, 37 tests on the real records; `data/input/players.csv` written with 295 players in 40 sets; original list in git-ignored `data/raw/`; CI job for `data/` | Run `cd data && uv sync && uv run pytest`; open `data/input/players.csv`; read `docs/adr/0003` |
| 2026-12-17 | D2 / P0-05 (part) | `data/input/teams.csv` built from the owner's official team list (ids in its order) and owner-approved colours from teamcolorcodes.com; builder, validator and 10 more tests | Open `data/input/teams.csv`; change colours in `data/input/team_colours.csv` if you want |
| 2026-12-17 | P0-02 | Done. `checkSquad`, `canAddPlayer`, `checkBasePrice`, `checkBid`; property tests on shuffled real players show a franchise bidding within `maxBid` (or exactly at it) can always complete 18; both fail when `maxBid` is deliberately broken. 39 rules tests | Read `shared/rules/src/squad.ts` and `docs/adr/0004` |
| 2026-12-17 | P0-03 | Done. `seasonKind` (refuses `mega_every` below 2, as the leagues table does), `checkRetentions` (mini and mega, slab order, purse), `rtmCards`, following the README reference code; 19 tests on real players, including the README examples (keep 3, get 2 cards; 6th mini retention rejected; slab order) and two properties; deliberately breaking the slab order or the card count fails the tests. Not checked here (league module, P2-03): that each pick is in the franchise's own squad | Read `shared/rules/src/season.ts` |
| 2026-12-17 | P0-04 | Done. Seeded integer random numbers; Table A/B draw (champion and runner-up apart); circle-method fixtures (2 home, 2 away, one rest per round; second leg swapped); table order with exact-fraction NRR (all out = 20 overs); playoff seeding and Q1/Eliminator/Q2/Final. 20 new tests on the real franchises; NRR matches all ten teams of the real IPL 2024 table; deliberately broken rules fail the tests. Head-to-head setting not implemented yet (off by default) | Read `docs/adr/0006`, `shared/rules/src/standings.ts` |
| 2026-12-17 | P0-05, P0-06 (part 1) | Cricsheet loader and validator (all 1,243 matches pass; rebuilds the real 2024 table's runs and overs exactly); `data/out/base-rates.json` (counts per phase, 2023–2026, 293 matches) and `role-evidence.json` (group totals by batting position and overs bowled). 59 Python tests. Role starting values moved to after P0-07 (needs the rating model) | Run `cd data && uv run python -m arena_data.base_rates.build raw/cricsheet_ipl out/base-rates.json out/role-evidence.json` to see the report; read `docs/adr/0007` |
| 2026-12-17 | P0-07 | Done. Seeded ball-by-ball simulator drawing every ball from the real 2023–2026 counts (base rates schema 2); laws: 4 overs per bowler, no consecutive overs, wides, no balls and free hits, byes, leg byes, chase stops at the target. Rating model with a neutral default (strengths to be approved with the role values). Average sides: first innings 188.0 runs v 189.7 real, 6.38 v 6.32 wickets, ties 1.25% v 1.3%. Known gap: no chase pressure (second innings all out 8% v 15%). 15 tests; five deliberate faults all caught | Read `docs/adr/0008` |
| 2026-12-17 | Owner request | Simulator preview page `frontend/sim-lab` (developer tool, not a ROADMAP task): one self-contained HTML file with real teams, XIs drawn from the 2027 pool, full scorecard, ball-by-ball and averages over many matches beside the real figures; 5 tests; build scripts may use Node (boundary check, 2 tests) | Open `frontend/sim-lab/dist/sim-lab.html` in Chrome; rebuild with `pnpm --filter @arena/sim-lab build`; read `docs/adr/0009` |
| 2026-12-17 | P0-06 (part 2) | Role evidence per phase (schema 2); `pnpm calibrate` fits role values and model strengths with the engine's own weights. Proposed: BAT/WK 53 bat 13 bowl, AR 51/40, PACE/SPIN 34/55; strengths boundary 27, dot 0, wicket 10 (fixed). Full-match check: first innings 184.8 v 189.7 real. **Waiting for approval** | Read `docs/adr/0010` |
| 2026-12-17 | P0-06 | Done. Owner approved the role values and model strengths as proposed. The engine default is now the approved model; the preview page rates players by role; 4 new tests lock the values and check the top order outscores the tail. Known gap recorded: first innings all out 14.6% v 7.7% real (no game situation in v0) | Open `frontend/sim-lab/dist/sim-lab.html` |
| 2026-12-17 | P0-08 | Done. Bot bidding, right-to-match and retention rules in `@arena/rules`, each decision with a reason; base price as the season-1 preference signal (owner decision); settings chosen and listed in ADR 0011. 13 tests: 20 whole mega auctions of the real pool among 10 bots, every bid legal and every squad legal. Found: bots leave ₹30–98 Cr unspent, to tune at P0-09 | Read `docs/adr/0011` and `shared/rules/src/bots.ts` |
| 2026-12-17 | P0-09 | Done. `pnpm sim --leagues 100 --seasons 5 --seed 42`: 0 rule violations, identical output for the same seed, 4.3 s. Findings for P0-10: bots spend 18–42% of the purse; RTM cards never used (bots keep 5); mega retention costs ₹79 Cr; NRR decides 50% of playoff cut lines; first innings all out 14% v 7.7% real | Read `docs/reports/phase0-sim-seed42.md` |
| 2026-12-17 | P0-10 | Review with the owner: bots spend 85–95% (budget-share valuation, need premium 0 after tuning 36 settings), bots keep only good value (RTM cards now used), 4 matches kept as default, all-outs to P4-02. Re-run: 0 violations, 87–88% spent, top prices ₹15–17 Cr. **Owner closed phase 0 (G0 passed)** | Read `docs/reports/phase0-sim-seed42-after-review.md` and `docs/adr/0013` |
| 2026-12-17 | P1-01 | Done. `@arena/contracts` (Zod 4.6.7): common values, 43 error codes, WebSocket protocol v1 (20 server events, 6 client commands, versioned and sequenced), league HTTP bodies; 10 tests with real players. Removing a contract code breaks the consumer's build (`tools/rules-lab` checks the rules codes at compile time); Turborepo now re-checks consumers when a dependency changes | Read `docs/adr/0014` and `shared/contracts/src/` |
| 2026-12-17 | P1-02 | Done. One schema per module with plain SQL migrations (checksummed, in module order), PGlite now and a Docker Compose file for later; `pnpm db:migrate && pnpm db:seed` works on an empty database (10 franchises, 295 players, approved ratings, base rates) and again changes nothing; 17 tests incl. every README constraint check. README fix: seasons may be ARCHIVED | Run `pnpm db:migrate && pnpm db:seed`; read `docs/adr/0015` |
| 2026-12-17 | P1-03 | Done (keys later). Better Auth email-code sign-in in the `identity` schema, Google switched on only with keys (D5 still open); sign-up gate (18+ box, terms 0.1); account deletion keeps a tombstone, shows "Former owner", hands franchises to bots, keeps contracts and chat; 8 tests, each checked by breaking the code on purpose | Read `docs/adr/0016` and `backend/server/test/identity.test.ts` |
| 2026-12-17 | P1-03 | Google client from the owner stored in git-ignored `.env`; settings loader with checks (4 tests) and `pnpm auth:check-google`. Owner to add the redirect URI `http://localhost:3000/api/auth/callback/google` in Google Cloud | Run `pnpm auth:check-google` |
| 2026-12-17 | P1-04 | Done. Create (creator picks a franchise; season 1 made), join (same reply for a wrong code or password; 5 failed tries per account and code, 50 per network, 15-minute locks in real Valkey 9.2.2), choose-a-franchise reply, leave, remove, new password, new room code, "My leagues" with badge, 10-league limit; 20 tests incl. all README join tests except the live-room lock (P1-06); 5 deliberate breakages each caught. CI now runs a Valkey service. README: per-network limit, creator's franchise, join choice | Install Docker Desktop, then `docker compose -f infra/compose/dev.yml up -d valkey` and `pnpm test`; read `docs/adr/0017` |
| 2026-12-17 | P1-05 | Done. One Fastify app, `--role=http|ws|worker|all`, health and readiness checks, graceful stop, OpenAPI from the Zod contracts at `/docs`, pg-boss jobs written in the caller's transaction; the sign-in, profile and league routes are live (owner decision); WebSocket skeleton. Server now on real PostgreSQL 18 (owner decision; PGlite kept for module tests). 15 new tests: each role alone and together, a SIGKILLed worker's job finished by another, a graceful stop finishing a running job, jobs rolled back with their change, the HTTP flow, no secrets in logs; 5 deliberate breakages each caught | `docker compose -f infra/compose/dev.yml --env-file .env up -d`, `pnpm db:migrate && pnpm db:seed`, `pnpm dev`, then open http://localhost:3000/docs; read `docs/adr/0018` |
| 2026-12-17 | P1-06 | Done. Seat tokens (`POST /leagues/:id/seat`), `room.enter` with RESUME by last seq, numbered room events in Valkey streams, one live room per account (newest tab takes the seat, across servers; another room refused naming the first; a crashed server's seats free within 30 s). Members enter any time (owner decision). 9 new tests: 300 events across two hard drops and a server switch arrive once each in order; 5 deliberate breakages each caught. README: seat-token row corrected to the one-live-room rule | Read `docs/adr/0019` and `backend/server/test/gateway.test.ts` |
| 2026-12-17 | P1-07 | Done. Bids, ticks, pause and resume as atomic Valkey scripts (Valkey's clock; room event and ledger entry in the same step); lots set by set with a seeded draw within each set (owner decision); 10 s timer reset by every bid, going once at 6 s and twice at 3 s, 3 s between lots (owner decision, a setting); repeated commands get the first answer; ledger copied to PostgreSQL by a worker group, append-only bids. 10,000 pairs of bids 0 to 20 ms apart: exactly one winner each; a worker killed holding 33 to 56 unfinished entries lost no accepted bid. 9 new tests; 6 deliberate breakages each caught. Compose keeps Valkey on disk | Read `docs/adr/0020`; in a room, the creator's `auction.start` begins the auction |
| 2026-12-17 | P1-08 | Done. Bots run on workers with the phase-0 policy, bid through the same atomic script as people, after a random 1 to 2 s pause (owner decision); a person takes over a bot franchise (and hands it back) at the next lot. The whole real auction with 1 human and 9 bots completed: 197 of 295 sold, bot squads 20 to 23, bot spend ₹92.6 to ₹115.7 Cr, no bot bid for the human, every squad legal. 3 new tests; 4 deliberate breakages each caught | Read `docs/adr/0021` |
| 2026-12-17 | P1-09 | In progress. D1 decided by the owner: (A) real unsold players first, then the owner's reserve list of real uncapped Indian players at ₹30L; file format written (`docs/data/reserve-players.md`), README updated (no generated players). Accelerated round done (all unsold once more, first order, same timer; owner decisions) and `fillSquads` done (roles needed, then rating, then base price); 7 new tests, 4 deliberate breakages each caught. Waiting for `data/input/reserve_players.csv` to finish the reserve step | Read `docs/data/reserve-players.md` and prepare the file; read `docs/adr/0022` |
| 2026-12-18 | P1-10 | Done. A finish job (pg-boss, queued by the ledger writer) checks the result against the bid ledger exactly, writes the sales as contracts, fills short squads (unsold first, then reserves), checks every squad and moves the season to LEAGUE_STAGE; a squad still short holds the season, naming the franchises, retried hourly (owner decision). Whole real auction: 204 sold, 3 filled, squads 18 to 23, contracts equal the ledger. 4 new tests; 3 deliberate breakages each caught | Read `docs/adr/0023` |
| 2026-12-18 | P1-11 | Done. Dark "auction night" web app (owner decision): sign-in by email code (and Google when set up), sign-up with 18+ and terms, My leagues, create and join (choosing a free franchise), lobby with creator tools, live room (RESUME after drops, seat moves, live elsewhere), installable PWA. API moved under /api; Better Auth origin check always on. Playwright in Chrome (desktop and phone): the whole path from sign-up to entering the room and the auction starting, plus installability, 4 of 4 pass; 7 new unit tests | `pnpm dev`, then open http://localhost:5173; read `docs/adr/0024` |
| 2026-12-18 | P1-11 fix | Owner's first run on the Mac: another PostgreSQL (5432) and a password-protected Redis (6379) were already running, so the game's containers could not start and the server reached the wrong databases. The game's containers now use 55432 and 56379 (owner's other services untouched), `.env` updated, server tests read `.env`, and sign-in says "server not reachable" instead of blaming the email address | Re-run the four commands in README section 6 |
| 2026-12-18 | P1-12 | Done. Auction room: player on the block, current bid and leader, server-synced timer with going once/twice, one-press Bid (button or B key) that only offers legal amounts, plain-word refusals, set banners, the accelerated round, purses and squad boards updated live, the empty Arena record panel, optional sounds (off by default) and screen-reader announcements. New `GET /api/leagues/:id/squads`; development speed settings. Playwright: a complete 295-player auction played with the keyboard only (about 3 minutes on the fast clock), plus the P1-11 journey on desktop and phone, 5 of 5 pass; 7 new web unit tests, 2 new server tests | `pnpm dev`, create a league, Enter the room, Start the auction, press B; read `docs/adr/0025` |
