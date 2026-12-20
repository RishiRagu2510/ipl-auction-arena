# CLAUDE.md: AUCTION ARENA

Working name of a browser game: a live, multiplayer **IPL-style auction** followed by a simulated **season**, repeated season after season in a league of friends. Unofficial, free, virtual money only.

## Read these first, in this order

1. `README.md`: the full design, rules, schema, API plan and open decisions. **It wins whenever documents disagree about rules.**
2. `ROADMAP.md`: the task list. Work through it in order, one task at a time.
3. `BUILD_PLAN.md`: why the work is ordered this way (read when you need context).
4. `TERMS_OF_USE_DRAFT.md` and `PRIVACY_POLICY_DRAFT.md`: drafts for a lawyer; not final.

## Current status

Phase 0 complete (G0 passed). Phase 1: P1-01 to P1-08 and P1-10 to P1-15 done (18 Dec 2026; D5 email decided 19 Dec 2026: generic SMTP; the owner adds SMTP_URL and EMAIL_FROM). The server and its tests need PostgreSQL and Valkey (Docker Compose). P1-09 in progress: accelerated round and fill done; D1 = (A), waiting for the owner's data/input/reserve_players.csv (format in docs/data/reserve-players.md). Gate G1 passed 18 Dec 2026 except P1-09 (owner decision; it waits for the owner's reserve file). Phase 2: P2-01 to P2-08 done (19 Dec 2026); gate G2 waits for the owner's check by hand (owner: Phase 3 starts meanwhile). Phase 3: P3-01 to P3-04 done (19 Dec 2026; P3-04 was already covered by P1-14); P3-05 in part: re-acceptance built, the text waits for the lawyer (docs/adr/0040). Player pool: the updated 2027 list, 463 players (docs/adr/0030); the owner's local database needs one reset. Gate G3 waits for the owner's checks (owner: Phase 4 starts meanwhile). Phase 4 complete: P4-01 to P4-08 done (19 Dec 2026; the P4-02 calibration and the P4-05 intent strength approved by the owner, docs/adr/0042 and 0045); gate G4's conditions met by tests, waiting for the owner's confirmation. Phase 5 complete: P5-01 to P5-05 done (19 Dec 2026; rating update changed by the owner after the 20-season check: compared within role, 20% pull, docs/adr/0052; bots and AI use league ratings, owners never see them, docs/adr/0053). Phase 6: P6-01 built (19 Dec 2026; docs/adr/0054): fairness and download budget met; the go decision waits for the owner's phone frame-rate report. Late grace widened to 250 ms (owner, 20 Dec 2026). Phase 7 started while G6 waits (owner): P7-01 done in the build workspace (20 Dec 2026; docs/adr/0055; hosted rerun still to do). P7-02 done in the build workspace (20 Dec 2026; docs/adr/0056; backups in infra/backup; repeat the drill on the hosted stage). P7-03: automatic audit done (20 Dec 2026; docs/adr/0057; WCAG 2.2 AA, a11y.spec.ts passes); ticked when the owner's VoiceOver check is back. P7-04 done (20 Dec 2026; docs/adr/0058; switched on with settings once a server exists). P7-06: moderation check done (20 Dec 2026; docs/adr/0059); the staged rollout waits for a server and the owner's first group. Next: P7-05 (lawyer review, 18+ gate, trademark search; needs the owner). (Update this line after every task.)

## Commands (planned; they exist only after the matching task is done)

```bash
pnpm install
docker compose -f infra/compose/dev.yml --env-file .env up -d   # PostgreSQL and Valkey (later; PGlite needs nothing)
pnpm db:migrate && pnpm db:seed
pnpm dev
pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries
pnpm sim --leagues 100 --seasons 5 --seed 42     # the rules lab (phase 0)
pnpm load all                                    # load and chaos tests (TEST database only; P1-15)
cd data && uv sync && uv run pytest              # Python data pipeline
```

## Rules you must follow

1. **Real data only.** Never invent players, teams, users, results or numbers. If a real input is missing, stop and ask the owner. Test inputs come from real records.
2. **Ask, do not guess, on open decisions** (ROADMAP section 4). Currently open: short-squad handling (D1) and current-squad players for the pool (rest of D2). D3 is closed (role values approved, ADR 0010).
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
- Mega every 3 seasons (setting): up to 6 retentions (5 capped at 18, 14, 11, 18, 14 Cr; 2 uncapped at 4 Cr), no RTM. Mini: keep up to 5 at last price; RTM cards = 5 minus kept.
- 10 teams in Table A and Table B (5 each), each plays the other 4 in its table once; top 2 of each table to playoffs (seeds: table winners 1 and 2, runners-up 3 and 4; then Qualifier 1, Eliminator, Qualifier 2, Final).
- A room code never expires and is valid every season; joining needs the password; one account can be in many leagues but live in only one room at a time.
- Layout: `backend/`, `frontend/`, `shared/` (pure packages used by both), `data/` (Python); packages are `@arena/<folder>`.
- Ratings: no per-player rating from real IPL history. Role starting values (owner-approved) plus a league adjustment (±5 a season, ±15 total). Cricsheet is used only for league-wide base rates.
- Live 3D matches are a later phase, only between two human owners who both agree, full matches only.
