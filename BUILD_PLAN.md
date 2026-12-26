# AUCTION ARENA: Build Plan

> Retention rules below are the original plan. The owner changed them on 26 December 2026: none in a mega season, up to 6 at fixed prices in a mini one (`docs/adr/0069`).

This plan turns `README.md` (the design) into an order of work. It replaces the build order in section 7 of the README; the design, rules and decisions there stay as they are.

**All time estimates are mine, are not measured, and assume two engineers.** Working alone, expect the calendar time to be longer. Tell me your team size and target date and I will redo them.

---

## 1. The approach in one paragraph

Build the **rules and a simple match simulator first**, with no screens, accounts or servers, and run a league of 10 bot teams through five seasons to see whether the numbers work (purses, retention, RTM cards, the 4-match group stage). Then build the product in your feature order: **auction season 1, auction season 2, auction season 3 and onward, tournament, player stats.** A short **3D feasibility test** comes before any commitment to the full 3D match center. Every phase ends with something you can run and a "done when" check.

## 2. Phases at a glance

| Phase | Goal | Estimate | You can see |
|---|---|---|---|
| **0. Rules lab** | Prove the rules over 5 seasons with bots | 1 to 2 weeks | A report from a command-line run |
| **1. Auction, season 1 (mega)** | Sign in, make a league, run a live mega auction | 5 to 6 weeks | Ten franchises fill squads in a live room |
| **2. Auction, season 2 (mini)** | Rollover, retentions, RTM cards, mini auction | 2 to 3 weeks | A season 2 auction starting from season 1 squads |
| **3. Auction, season 3 and onward** | The mega/mini cycle, scheduled sessions, auction history | 1 to 2 weeks | Seasons 3 (mini) and 4 (mega with 6 retentions) |
| **4. Tournament** | Table draw, fixtures, matches, table, playoffs, awards | 6 to 7 weeks | A full 24-match season, then the next auction |
| **5. Player stats** | Arena record on the lot screen, ratings update | 2 to 3 weeks | Stats beside every bid; ratings change by season |
| **6. 3D feasibility test** | Prove one live delivery between two browsers | about 1 week | Two browsers, one fair delivery |
| **7. Launch hardening** | Load, backup, accessibility, legal, staged rollout | 3 to 4 weeks | Go or no-go for a public launch |
| **Later: live 3D match center** | The full 3D match (13 to 16 weeks in the README) | separate release | Only after phase 6 says go |

Phases 0 to 5 add up to roughly **17 to 22 weeks**. The README estimated 18 to 21 weeks for its steps 1 to 3 without the headless phase.

---

## 3. Phase 0: Rules lab (headless)

**Why first:** auction and tournament numbers are balance-sensitive, and you cannot tell if they are fair until seasons have been played. It is cheaper to find out in a script than in a live room.

**Build**
- `shared/rules` (TypeScript, no dependencies): season kind and the 3-season cycle; retention checks (mega: 6 with at most 5 capped and 2 uncapped, slab prices; mini: 5 at last price); RTM cards (mini only, 5 minus retained); purse for each season; squad limits (18 to 25 players, 8 overseas); Table A and B fixtures; playoff seeding; points, wins and net run rate ordering.
- `shared/sim-engine` v0: a seeded, ball-by-ball T20 simulation driven by player ratings (role starting values in phase 0) and league-wide base rates. It is simple now and improved in phase 4.
- **Real data only.** The pool comes from your real `players.csv` and the franchises from your real `teams.csv`. Ratings start from role starting values that you approve; the real IPL ball-by-ball history (Cricsheet) is used only for league-wide base rates, never per player. Phase 0's simulation therefore starts when those files are in hand. While they are being prepared, the rules package and its tests can already be written. Test inputs are taken from real player records, and property tests only shuffle and combine real records; nothing is invented.
- A bot that bids and retains with simple, explainable rules.
- A command: `pnpm sim --leagues 100 --seasons 5 --seed 42`, which prints a report.

**The report answers**
1. Do purses run out too early or sit unused? Is ₹120 Cr plus ₹5 Cr per season sensible?
2. With a retention limit of 5, do squads become static after season 2?
3. How often are RTM cards used, and do they change who wins a player?
4. With only 4 matches per team, how often are the top-two cut-off places decided by a tie on points, and how often is net run rate needed?
5. Is the spread between the strongest and weakest team believable? Does one team win too often?
6. Are scores in a believable T20 range? (Check against the Cricsheet averages.)

**Done when**
- 100 leagues of 5 seasons run with **no rule violation** (property tests: squads, overseas limits, purse never negative, one active contract per player).
- The same seed gives **identical output** on every run.
- The report exists and you have read it. Any rule you want to change is changed in the README before phase 1.

---

## 4. Phase 1: Auction, season 1 (mega)

| Step | Work | Needs from you |
|---|---|---|
| **1a Foundations** | Monorepo (pnpm, Turborepo; `backend/`, `frontend/`, `shared/`), CI with the module-boundary check, `contracts`, `ui` and `sdk` packages, PostgreSQL migrations for leagues, seasons, contracts, groups, Docker for PostgreSQL and Valkey, the PWA shell, a seed from your real `players.csv` and `teams.csv` | Your real `players.csv` and `teams.csv` (nothing invented) |
| **1b Accounts and leagues** | Sign-in with Google and an email code (Better Auth), the 18+ confirmation and terms acceptance, create or join a league with room code and password, failed-attempt limits, "My leagues", the limit of 10 leagues per account | A Google sign-in client and an email provider key |
| **1c Bid engine** | Atomic bids in Valkey scripts, the server-owned 10-second timer (reset on every bid), sets and lots, the maximum-bid rule, bots for empty franchises, reconnection, the one-live-room-at-a-time lock, the accelerated round for unsold players, emerging-player fill | Nothing |
| **1d Auction room** | The lot screen with bid button and purses, squad boards, set breaks, the league chat with the creator's mute, retention step skipped for season 1 | Nothing |
| **1e Minimal admin** | Admin allow-list, audit log, player-data import with a preview | Your admin email address |

**Done when**
- 10,000 pairs of bids 20 ms apart each produce **exactly one winner**.
- Killing a server process during an auction **loses no accepted bid**.
- Ten franchises (people or bots) finish with legal squads, and squads are saved as contracts.
- Keyboard-only and screen-reader checks pass on the lot screen.

---

## 5. Phase 2: Auction, season 2 (mini)

- **Season rollover:** contracts carry over, the creator starts the next season in the live room.
- **Retention screen:** up to 5 players at their existing price; picks hidden until the window closes (default 10 minutes, or when everyone has submitted), then revealed together; a missed deadline applies the league's default (`AUTO_TOP`); bots keep automatically.
- **RTM cards:** cards equal 5 minus the players retained; the flow when a released player is won by another franchise.
- **Pool:** released players, earlier unsold players who are still active, and new entrants from `yearly_entrants.csv`.
- **Purse:** retained prices come off the purse; the purse growth setting.
- **Developer-only "finish season" button** so seasons can advance before the tournament exists. It is removed in phase 4.
- **Analytics consent switch and the usage-events table** (opt-in), as in ROADMAP task P2-07.

**Done when:** a season 2 auction starts from the season 1 squads, enforces the cap of 5, applies and refuses RTM correctly, and deducts retained prices; a 6th retention is rejected; a league with a human who goes offline during the retention window still moves on.

---

## 6. Phase 3: Auction, season 3 and onward

- **The cycle:** season 3 is mini; season 4 is mega again with up to 6 retentions (5 capped, 2 uncapped), the slab prices and **no RTM**; the cycle length is a league setting (default 3).
- **Auction history:** squads by season, who bought whom and at what price, retention and RTM prices.
- **Scheduled sessions and reminders:** the creator schedules a session; email reminders at 24 hours and 15 minutes, web push at 15 minutes (needs the PWA service worker).

**Done when:** the season type follows the cycle for at least 8 created seasons; mega retention rules and slabs match the README; a scheduled session sends each reminder once and nothing to people who opted out.

---

## 7. Phase 4: Tournament

| Step | Work |
|---|---|
| **4a Setup** | The Table A and B draw (previous champion and runner-up in different tables once a champion exists), fixtures with 2 home and 2 away per team, lineups with Playing XI and 5 Impact Player substitutes, deadlines and AI cover for absent owners |
| **4b Simulation** | Full `sim-engine`: powerplay, Impact Player, Super Over, net run rate, standings, table order, playoffs (table winners are seeds 1 and 2, runners-up 3 and 4, then Qualifier 1, Eliminator, Qualifier 2, Final) |
| **4c Tactical match center** | Over-by-over tactic calls for matches you choose to play rather than simulate |
| **4d Awards and archive** | Orange and Purple Cap, most sixes, MVP; archive finished seasons to object storage; the real season rollover replaces the developer button |

**Done when:** a full 24-match season completes with two humans offline, rolls over into the next auction, and its history is still viewable; table, net run rate and caps match the engine's own checks.

---

## 8. Phase 5: Player stats

- **Arena record** on every lot screen (empty in season 1), with career, by-season and league tabs; sent with the `lot.opened` event and preloaded for the next 3 lots.
- Stats from every finished match stored per player per season; fixed at the season rollover.
- **Ratings update after each season** (at most 5 points a season and 15 in total from the role starting value; small samples barely move). The design is decided (README "Ratings after each season"); before this phase, a simulation of 20 seasons checks that ratings do not drift toward luck.

**Done when:** stats match the scorecards; averages show a dash when the divisor is zero; ratings change only at the rollover and never by more than 5 points.

---

## 9. Phase 6: 3D feasibility test

One week, thrown away if it fails. Two browsers, one stadium, one pitch, two characters, one delivery with the pitch map, aiming cone and timing meter, with the server deciding the result. Test with artificial lag of 20 to 300 ms and a forced disconnect.

**Go if:** a player at 150 ms round trip reaches the perfect timing window about as often as at 30 ms (within 2 percentage points), it holds 60 fps for an over on a mid-range Android phone, and the first-load download is within budget. Otherwise rethink before committing 13 to 16 weeks.

---

## 10. Phase 7: Launch hardening

Load tests and failover drills; backup and restore drill; accessibility audit; dashboards and alerts; **lawyer review of the terms and privacy policy drafts** and the 18+ gate; chat moderation check; trademark search for the final name; staged rollout to a small group first.

---

## 11. Supporting features and where they land

| Feature | Phase |
|---|---|
| Sign-in, league, room code and password | 1b |
| League chat, creator mute | 1d |
| Admin page: data import | 1e |
| Admin page: reports, bans, quick name removal | 3 |
| Terms and privacy pages with recorded acceptance | 1b |
| Analytics (opt-in) | 2 |
| Scheduled sessions and reminders | 3 |
| Spectators, field placement, save and continue for 3D | later 3D match center |

## 12. Before we start

| Needed | When | Status |
|---|---|---|
| Node.js, pnpm, Docker, Python and `uv` on your computer (versions are listed in README section 6) | Phase 0 | **Please confirm** |
| A place to keep the code (a Git repository) | Phase 0 | Local repository in the project folder; remote at github.com/RishiRagu2510/Auction-Arena |
| Real `players.csv` (every row with an auction set and base price), `teams.csv` and the Cricsheet IPL ball-by-ball files (this workspace cannot reach cricsheet.org) | **Before phase 0's simulation can run** | You will add all three to the project folder |
| Approval of the role starting ratings | Task P0-06 | Proposed in an ADR then |
| Real `yearly_entrants.csv` | Phase 2 | You said you would supply it |
| Your decision on short squads (see section 15) | Phase 1c | **Open** |
| Google sign-in client and an email provider key | Phase 1b | Not set up |
| Operator name, contact email and grievance contact for the legal drafts | Before launch | Not provided |
| Team size and target date | Now, if you can | Not provided |
| Licence and final name | Before launch | You chose to decide later |

## 13. How we work

1. **I write the code and tests directly in your project folder and run them myself** in a Linux shell on your computer, one task at a time, with a git commit per task. You review each task and can run `pnpm test` yourself once Node and pnpm are installed on your Mac. This chat cannot host the live game or run the auction with people in it.
2. **Rules first, with tests.** Every rule in the README gets a test before a screen uses it. Shared code takes a seed and never uses `Math.random`.
3. **Each phase ends with a demo and its "done when" list.** We do not start the next phase until it passes.
4. **The README stays the source of truth.** If we change a rule, we change it there first.
5. **Real data only.** No invented players, teams, users or results in the product, the demo or the seed data. Test inputs come from real records. Load tests use throwaway test accounts in a test environment that is never the real one. What the game itself produces (auction prices, match results, Arena stats, ratings updates) is real game output, not mock data.
6. **If time runs short, cut in this order:** scheduled-session reminders, the accelerated round, the analytics dashboard. Do not cut the tests on bidding or retention.

## 14. Biggest risks and what we do about them

| Risk | What we do |
|---|---|
| Balance numbers feel wrong after players try them | Phase 0 finds most of this early; every rule is a league setting |
| Simultaneous bids or a crashed server losing a bid | Atomic scripts, a 10,000-pair test and a kill test in phase 1 |
| Ratings drift toward luck over many seasons | Role starting value as anchor, small-sample shrinkage, 5-point and 15-point caps, a 20-season simulation before phase 5 |
| Live 3D match does not feel fair or lasts too long | The phase 6 test decides before the big spend |
| Legal exposure from real names and team colours | Disclaimer plus lawyer review in phase 7; keep names in one data file that can change quickly |
| Real data is late or incomplete | Start with the rules package and its tests, and run phase 0 on whatever real part of the pool is ready; do not fill gaps with invented players |
| Solo capacity | Estimates redone once team size is known; use the cut list in section 13 |

## 15. Open decision: short squads and "emerging players"

The README says that if a franchise is below 18 players after the auction and the real unsold players are used up, the server generates **emerging players** at base price. Those players would be invented, which conflicts with your real-data-only rule. Please choose one:

| Option | What it means |
|---|---|
| **A. A reserve list of real players** (my suggestion) | Your data file includes extra real uncapped domestic players, marked as a reserve pool. They are used only when the main pool runs out. Needs more data from you. |
| **B. Allow short squads** | A franchise may start the season below 18 players, down to a minimum we set (for example 15), and may add players from later unsold lists. Needs a minimum squad rule for lineups. |
| **C. Keep generated players, clearly labelled** | They are shown as fictional and never in any real-name list. This breaks "only real data", so only choose it if you accept that. |
