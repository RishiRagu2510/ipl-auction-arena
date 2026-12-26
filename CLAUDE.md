# CLAUDE.md: AUCTION ARENA

Working name of a browser game: a live, multiplayer **IPL-style auction** followed by a simulated **season**, repeated season after season in a league of friends. Unofficial, free, virtual money only.

## Read these first, in this order

1. `README.md`: the full design, rules, schema, API plan and open decisions. **It wins whenever documents disagree about rules.**
2. `ROADMAP.md`: the task list. Work through it in order, one task at a time.
3. `BUILD_PLAN.md`: why the work is ordered this way (read when you need context).
4. `TERMS_OF_USE_DRAFT.md` and `PRIVACY_POLICY_DRAFT.md`: drafts for a lawyer; not final.

## Current status

Phases 0 to 7 built (20 Dec 2026). P1-09 done without a reserve list (owner: short squads that can field an XI play the season; docs/adr/0061). G6 go without a phone test (owner; the 3D phase adapts quality automatically). Waiting on the owner: gate checks G2 to G5 (docs/owner-checks.md), the VoiceOver check (P7-03), legal (P3-05, P7-05, D7, D8), deployment and the P7-06 rollout (later, owner). Testing with friends: `pnpm share` (docs/share.md; the owner adds the Gmail app password to .env). (Update this line after every task.)

## Commands (planned; they exist only after the matching task is done)

```bash
pnpm install
docker compose -f infra/compose/dev.yml --env-file .env up -d   # PostgreSQL and Valkey (later; PGlite needs nothing)
pnpm db:migrate && pnpm db:seed
pnpm dev
pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries
pnpm sim --leagues 100 --seasons 5 --seed 42     # the rules lab (phase 0)
pnpm share                                       # play with friends through a free temporary link (docs/share.md)
pnpm live:backup                                 # save the live database and prove the copy restores (docs/adr/0073)
pnpm live:nightly on                             # the same every night on the owner's Mac; also off, status (docs/adr/0074)
pnpm load all                                    # load and chaos tests (TEST database only; P1-15)
cd data && uv sync && uv run pytest              # Python data pipeline
```

## Rules you must follow

1. **Real data only.** Never invent players, teams, users, results or numbers. If a real input is missing, stop and ask the owner. Test inputs come from real records.
2. **Ask, do not guess, on open decisions** (ROADMAP section 4). Currently open: current-squad players for the pool (rest of D2). D1 is closed (20 Dec 2026, ADR 0061). D3 is closed (role values approved, ADR 0010).
3. **Server is the authority.** The client never decides a bid, a ball or a result.
4. **Money is an integer in lakh; balls are integers.** No floating point for either.
5. **Determinism.** Shared packages (`rules`, `sim-engine`, `cricket-physics`) take a seed and never call `Math.random`.
6. **Respect module boundaries** (README section 5). Do not weaken the CI boundary check.
7. **Unofficial.** No official logos or player photographs. Do not scrape iplt20.com. Do not show real IPL statistics anywhere; only the league's own Arena record is shown.
8. **18+ only; opt-in analytics; leagues never share data.**
9. **Secrets stay out of git and logs.** Hash room passwords.
10. **Tests first for rules and logic.** A task without tests is not done.

## How to work

- One task per turn. Before coding, restate the goal and list the files you will touch.
- After coding, run lint, tests and the boundary check, tick the box in `ROADMAP.md`, add a line to its progress log, update the status line above, and tell the owner what to run and look at.
- Small commits whose messages start with the task ID.
- Record any choice the docs do not cover as a short note in `docs/adr/`.
- Check current stable versions of tools before pinning; the README's versions were chosen at design time.
- If you find a conflict between the README and reality (a rule that cannot work, a number that looks wrong), say so and propose a change to the README. Do not silently diverge.

## Facts worth remembering

- Season 1 = mega auction, purse ₹120 Cr (12,000 lakh) plus ₹5 Cr per season. Squad 18 to 25, at most 8 overseas, base price at least ₹30L. Timer 10 s, reset on every bid.
- Mega every 3 seasons (setting): no retentions, no RTM. Mini: keep up to 6 (at most 5 capped at 18, 14, 11, 18, 14 Cr in pick order, and 2 uncapped at 4 Cr); RTM cards = 6 minus kept (docs/adr/0069).
- After each auction, a trade window (two or more human owners): player for player between human owners, prices move with players, the creator starts the season or 48 hours pass (docs/adr/0065).
- 10 teams in Table A and Table B (5 each), each plays the other 4 in its table once; top 2 of each table to playoffs (seeds: table winners 1 and 2, runners-up 3 and 4; then Qualifier 1, Eliminator, Qualifier 2, Final).
- A room code never expires and is valid every season; joining needs the password; one account can be in many leagues but live in only one room at a time.
- Layout: `backend/`, `frontend/`, `shared/` (pure packages used by both), `data/` (Python); packages are `@arena/<folder>`.
- Ratings: no per-player rating from real IPL history. Role starting values (owner-approved) plus a league adjustment (±5 a season, ±15 total). Cricsheet is used only for league-wide base rates.
- Live 3D matches are a later phase, only between two human owners who both agree, full matches only.
