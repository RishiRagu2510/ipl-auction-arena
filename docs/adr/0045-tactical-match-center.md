# ADR 0045: The tactical match center

- Status: accepted (the owner approved the intent strength as is, 19 December 2026)
- Date: 19 December 2026
- Task: P4-05

## Owner decisions (19 December 2026)

- **Calls.** Before each over:
  - the batting side chooses its intent: defend, normal or attack;
  - the bowling side chooses who bowls;
  - either side may bring on its Impact substitute (at an over end).
  Anything not chosen is the AI's.
- **The call window is 20 seconds.** It ends early when every owner playing the match over by over has confirmed. Missed calls are the AI's.
- **Choosing at the ready check.** There are two buttons: *Play over by over* and *Simulate quickly*. An owner who presses neither is covered by the AI, and the match is simulated quickly.
  - The matchday's other matches are played at once.
  - The next matchday waits for the tactical matches.
- **Intent strength:** calibrated, with a report for the owner to approve (below).

## What was built

- **Engine (`@arena/sim-engine`).**
  - `MatchInput.calls` carries the owners' calls by innings, over and franchise. `simulateUntil(input, at)` plays the match to the first call window at or after `at` and returns what the owners decide from:
    - the score, the batters and every ball so far;
    - the fielding side's bowlers, with who may bowl, and the AI's choice;
    - each side's Impact options.
  - A match is always its seed, its lineups and its calls, so the server replays it to the current window. A call changes nothing before its over; the tests check this over many seeds.
  - A called bowler or swap that the laws refuse is an error. The server tries every call before storing it and answers CALL_REFUSED.
  - The innings break is a window (innings 2, over 0). There an owner may *hold* the substitute, which stops the AI's swap at the break, or let the AI decide.
  - Super Overs have no calls.
- **Intent.** ATTACK raises boundaries by 20% and wickets by 45%, and cuts dot balls by 10%. DEFEND does the opposite. Both apply on top of the game situation (`INTENT_CALLS`).
- **Server.**
  - The ready check records each owner's choice.
  - At its end, matches with a tactical owner go live (`tournament.live`: the window, its deadline, who has confirmed, and the calls). The matchday step becomes PLAYING.
  - Each window ends at its deadline (a job, plus the sweep) or when every tactical owner has confirmed. The match is then replayed to the next window, or finished and stored like any other match, with its lines and the engine's checks.
  - README "long matches finish in Instant mode": if a matchday's tactical matches are not over after 42 windows plus a minute, they are finished at once with the calls made so far.
- **API.**
  - `POST /seasons/:id/ready` takes `{mode: TACTICAL | QUICK}`.
  - `GET /seasons/:id/live/:matchNo` shows the match as it stands to every member. Only an owner playing it sees his own options. Nobody sees the other side's call before the over is bowled.
  - `PUT /seasons/:id/live/:matchNo/call` sends the window's calls and confirms. Answers: CALL_CLOSED if the window has moved on, CALL_REFUSED if the call is not his side's or the laws refuse it.
  - Room event `live.window`.
- **Screens.** In the room the ready check has the two buttons. While tactical matches are played, each shows:
  - the window and its countdown, the score, the target, the batters and the last two overs, ball by ball;
  - for its owner, the calls: intent; bowler (with "AI's choice" and overs bowled); the Impact Player (bring on, for whom, or keep for later); and *Confirm over*.
- **Development and browser tests only:** `DEV_CALL_MS`.

## Intent calibration report (approved by the owner as is)

Real XIs from the 2027 pool with the approved role ratings and real base rates, on seeds the search never saw (1,500 matches each from seed 1,000,000). One side presses the same button in every over it bats; the other side is left to the AI.

| Batting first | Runs | Run rate | Wickets | All out | Wins |
|---|---|---|---|---|---|
| AI (game situation only) | 187.5 | 9.42 | 6.31 | 7.7% | 49.9% |
| ATTACK every over | 188.3 | 9.70 | 8.09 | 33.4% | 48.7% |
| DEFEND every over | 180.8 | 9.04 | 3.83 | 0.2% | 41.6% |
| ATTACK in overs 17-20 only | 188.9 | 9.53 | 6.88 | 15.2% | 51.1% |

| Chasing | Runs | Run rate | Wickets | All out | Wins |
|---|---|---|---|---|---|
| AI | 175.5 | 9.28 | 6.27 | 13.7% | 50.1% |
| ATTACK every over | 171.4 | 9.49 | 7.47 | 33.8% | 53.2% |
| DEFEND every over | 174.7 | 8.97 | 4.23 | 1.1% | 40.9% |
| ATTACK in overs 17-20 only | 175.0 | 9.34 | 6.65 | 20.7% | 51.5% |

**What it means:**

- **ATTACK scores faster**, by about 0.3 runs an over, at a high cost in wickets. All-innings attacking is about even, because sides are bowled out a third of the time. Attacking late with wickets in hand helps a little (+1 to 1.5 points).
- **DEFEND protects wickets** but costs 7 to 9 points of win chance if used all innings. It is for saving a collapse, not a default.
- **No button wins by itself.** The skill is in when to press it. The one exception at the edge: always attacking in a chase wins 3 points more (about 2 standard errors over 1,500 matches).
- **Other strengths tried.** Smaller wicket penalties made all-innings ATTACK a clear winner (58% at 300 on the situation scale). Larger ones (600) made it clearly losing.

The search script is `tools/rules-lab/scripts/intent.ts`. A rules-lab test checks the bands on other unseen seeds: attack faster with more wickets, defend slower with fewer, no button worth more than 6 points.

## Not covered by the documents, decided here

- **Calls and confirming.** An owner's calls for a window are sent together and confirm it; they cannot be changed afterwards in the same window.
- **Impact Player.** A swap can be called in any window; HOLD only at the break.
- **Who sees what.** Members watch every tactical match on the matchday; only the two owners have calls.
- **A covered side.** An owner who chose to play over by over is not "covered", even when he misses windows; those overs are the AI's.

## Tests

- **engine (7):**
  - a window shows exactly the match so far;
  - the innings break is a window;
  - a call changes nothing before its over, and every match with calls keeps the laws (100 seeds);
  - refused bowlers;
  - HOLD stops the AI's swap, and a called swap is made;
  - attack and defend move runs and wickets the right way;
  - calls for a franchise not playing or an over out of range are refused.
- **rules-lab (1):** the intent bands on unseen seeds.
- **server (1, real jobs):** an owner chooses to play over by over and the match goes live. A member watching sees no options. Wrong-side calls, another owner's calls and late calls are refused. His call changes the over and the window moves at once. A bowler who bowled the last over is refused. Then he stops calling, and the windows end on their own with the AI's calls. The result is stored and checked, and the matchday goes on.
- **web (4):** the calls sent from the screen's choices.
- **Browser:** in the two-season test (now allowed 20 minutes; her XI is built from whatever overseas players she bought, and Arjun's watcher no longer waits on an RTM box that has closed) Kavya plays her match over by over. She attacks, or picks her bowler, in the first window, and the match then finishes with the AI's calls.
