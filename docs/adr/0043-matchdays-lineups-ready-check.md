# ADR 0043: Matchdays, lineups and the ready check

- Status: accepted
- Date: 19 December 2026
- Task: P4-03

## Owner decisions (19 December 2026)

- **Pacing: automatic, the creator pauses.** The creator presses *Start the matches* once. Each matchday then runs on its own: lineups (3 minutes), the ready check (45 seconds), the matchday's matches, then the next matchday. This goes on until the league stage ends. The creator can pause and continue.
- **The ready check is a presence check.** Each human owner with a match that matchday presses Ready. The AI covers anyone not ready when it ends. It ends early once everyone playing is ready. P4-05 will use it to choose tactical play or a quick simulation.
- **A missed lineup** reuses the owner's last submitted lineup of the season if every player is still in the squad and it is still legal. Otherwise the AI picks one.
- **Captain and wicketkeeper are labels.** They do not change the simulation, and any XI player may keep (as in the IPL). The AI prefers a WK-role player as keeper.

## What was built

- **Rules (`@arena/rules`, `lineup.ts`).**
  - `lineupErrors`: 11 players in batting order, at most 5 substitutes, no player twice, all from the squad, at most 4 overseas in the XI, captain and keeper in the XI.
  - Overseas substitutes may be named. The overseas rule for bringing one on is the engine's (P4-02).
  - `aiLineup` picks:
    - the best-batting WK as keeper;
    - the 5 best bowlers by bowling rating;
    - then the best batters, at most 4 overseas;
    - batting order by batting rating;
    - captain by the best batting plus bowling;
    - substitutes: the best remaining bowler, the best remaining batter, then the best of the rest.
  - Equal ratings (every player sits at his role's value until phase 5) are broken by the price paid, then the player id. No randomness.
  - `lineupBowlers` names the role bowlers in the XI and among the substitutes. An XI with fewer than 5 is made up to 5 from its other players by bowling rating, since anyone may bowl and the engine needs 5. So an owner's unusual XI is never refused for want of bowlers.
- **Database (`tournament/0003_matchdays.sql`).**
  - `stage`: status, matchday, step, deadline or time left while paused, step lengths. It also holds the base-rates and ratings versions, frozen when the matches start.
  - `lineups`: per matchday and franchise, with the source OWNER, LAST or AI.
  - `ready`: who pressed Ready.
  - `results`: seed, `engine_version` (now `2`), winner, who was covered, a summary, and the full scorecard with every ball. A match can be rebuilt (README "Keeping it cheap").
- **Server (`services/matches.ts`).**
  - `advance` locks the tournament row and ends every step that is due. It is called after each owner action, by a `matches.advance` job at the step's deadline, and by a `matches.sweep` every minute (as with retention), so nothing can stall.
  - A matchday with no human owner playing goes straight to its matches.
  - Each match's seed is a hash of the season and match number. Every played match must pass the engine's `scorecardProblems` before it is stored.
  - If the season leaves the league stage (the creator ended it early), the stage stops.
  - Impact substitutes use the AI's swap for every side until the tactical match center (P4-05).
- **API.** `GET /seasons/:id/matches`; `POST /seasons/:id/matches/start|pause|resume` (creator); `PUT /seasons/:id/lineup`; `POST /seasons/:id/ready`.
  - New error codes: LINEUP_SIZE, TOO_MANY_SUBSTITUTES, CAPTAIN_NOT_IN_XI, KEEPER_NOT_IN_XI, LINEUPS_CLOSED, NOT_PLAYING, READY_CLOSED, MATCHES_ALREADY_STARTED, MATCHES_NOT_RUNNING, MATCHES_NOT_PAUSED.
  - Room events: `matches.step`, `matches.progress` (counts only) and `matches.played`.
- **Room screen.** A league-stage card shows:
  - the start, pause and continue buttons for the creator;
  - the matchday, step and countdown, and how many owners have acted;
  - for an owner playing: the lineup editor (XI order, substitutes, captain, keeper, checked with the rules' own checks), then the Ready button;
  - results by matchday, with notes for owners' sides ("AI lineup", "last lineup", "AI cover").
  - The *End season* button now says that unplayed matches are dropped.
- **Development and browser tests only:** `DEV_LINEUP_MS` and `DEV_READY_MS` shorten the steps. The server refuses them in production.

## Choices the documents did not cover

- A step ends at once when no human owner plays that matchday. Otherwise a league of bots and resting owners would wait 3¾ minutes for nobody.
- "Last lineup" means within the same season. A new season's squads differ, so the first lineup of a season falls back to the AI's.
- The ready check counts only owners with a match that matchday. Resting owners watch.

## Tests

- **rules (11):** the AI's lineup is always legal and the same for the same squad (300 random real squads); price breaks ties; a squad of batters still gets 5 bowlers; each refusal; overseas substitutes are allowed.
- **server (3, with real jobs):**
  - *Two humans offline:* all 20 matches are played on their own with AI lineups and AI cover for both humans. Every stored match passes the engine's checks with its seed and engine version, and the results make a valid points table.
  - *An owner present:* pause and continue; refused lineups; their own lineup; Ready ends the check early; their batting order is used; next time their last lineup is reused and the AI covers them.
  - *A season ended early:* its matches stop.
- **web (4):** the lineup draft and its checks; result lines; notes.
- **Browser:** in the two-season test, Kavya starts the matches, builds her lineup in the screen and presses Ready. Arjun stays away and is covered by the AI.
