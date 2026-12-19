# ADR 0048: History screens for matches

- Status: accepted
- Date: 19 December 2026
- Task: P4-08

## What was built

- **Scorecards.** `GET /seasons/:id/scorecard/:matchNo` (members only) gives a played match's full scorecard:
  - toss, result, and each side's captain and keeper;
  - each innings: the batters and how each was out, extras, did not bat, fall of wickets, and bowling (overs, runs, wickets, wides, no balls);
  - every over ball by ball;
  - the Impact swaps, and the Super Overs.
  
  The scorecard is read from the database while the season runs, and from the season's archive file (checked by SHA-256) once archived (P4-06). Only this league's own matches are shown.
- **How out.** The simulator names no fielders, so a catch reads "caught b Bowler", a caught-and-bowled "c & b Bowler", a stumping "stumped b Bowler". Run outs, retirements and obstructing the field name no bowler.
- **Did not bat** lists the XI as it ended the innings. When the replaced player had already batted, the Impact substitute shows too, so a side can list 12 players, as on a real scorecard.
- **Trophy cabinet.** `GET /leagues/:id/trophies` (members only) gives every archived season's awards, newest first, and titles and runner-up places by franchise.
- **Screens.** League history shows the trophy cabinet, each season's table card (P4-04 and P4-06), and the season's matches by matchday. Each match opens its scorecard, with the ball-by-ball per innings under *Ball by ball*. Final tables, bracket, caps and awards are in the table card.

## Tests

- **server:**
  - ball text and how-out wording;
  - after *Simulate the rest*, every one of the 24 matches has a scorecard read from the archive that adds up: batters and extras make the total; bowlers and byes make it too; the overs' runs make it; balls bowled make the overs; the wickets and fall of wickets agree; the XI is complete; every name is resolved.
  - members only; an unplayed match is not found;
  - the trophy cabinet equals the season's awards and counts the champion's title.
- **Gate G4 (server):** a whole season with two humans offline is played, archived and rolled over into season 2. Season 1's history, table and scorecards are still viewable afterwards.
- **Browser:** after season 1 is simulated to its end, the history shows the trophy cabinet, a match's scorecard and its ball-by-ball.
