# ADR 0044: The table, the playoffs and the caps

- Status: accepted
- Date: 19 December 2026
- Task: P4-04

## Owner decisions (19 December 2026)

- **3 playoff matchdays** follow the league stage. The first has Qualifier 1 and the Eliminator, the second Qualifier 2, the third the Final. Each has lineups and a ready check, like a league matchday, and they run on from the league stage by themselves.
- **After the Final the season archives at once.** It goes from PLAYOFFS to COMPLETE. A job then stores the champion and runner-up and moves the season to ARCHIVED, so the creator can start the next season. P4-06 adds the other awards and the archive file to that job.
- **Orange Cap ties:** equal runs go to the higher strike rate (fewer balls faced). Still level, the cap is shared.
- **Purple Cap ties:** equal wickets go to the better economy (fewer runs conceded per ball, compared exactly). Still level, the cap is shared.

## What was built

- **Each player's line in every match.** `matchLines` in `@arena/sim-engine` gives runs, balls, fours, sixes, out, balls bowled, runs conceded and wickets, from the 20-over innings only, so Super Overs never count. Lines are stored in `tournament.player_lines` when a match is played. The caps read them now; phase 5's Arena record and rating update will build on them.
- **The caps.** `orangeCap` and `purpleCap` in `@arena/rules` rank the top 5 and name the holders, more than one when shared. They count the league stage and the playoffs.
- **The table.** Worked out from the stored results with the rules package's `standings`:
  - order: points, wins, net run rate, wickets per ball, then a draw of lots;
  - all-out sides count 120 balls;
  - no results and Super Overs stay out of net run rate.
  The draw of lots uses a seed fixed by the season and the table.
- **The playoffs.** When the league stage's last matchday is played:
  - `playoffSeeds` seeds the top 2 of each table, with a seed fixed by the season. The seeds are kept on the stage row.
  - Qualifier 1 (#1 v #2) and the Eliminator (#3 v #4) are added for the next matchday, and the season moves to PLAYOFFS.
  - Qualifier 2 (loser of Q1 v winner of the Eliminator) and the Final follow, from `nextPlayoffs`. The higher seed is the home side.
  - Playoff fixtures sit beside the league's, with a `stage` and no table.
  - After the Final the season goes to COMPLETE and a `season.archive` job archives it. The once-a-minute sweep also archives any season left at COMPLETE.
- **API.** `GET /seasons/:id/table` returns Tables A and B (position, P W L NR, points, NRR as published, qualified), the seeds and bracket, the champion and runner-up, and the Orange and Purple Cap races.
  - The matches view adds `leagueMatchdays` and each match's `stage`.
  - Season history adds `seasonId`.
- **Screens.** A table card in the room (from the league stage until the season is archived) and in Season history shows:
  - the champion and runner-up;
  - both tables, with the qualifiers marked;
  - the bracket;
  - the top 5 of each cap race. Strike rate and economy are shown for reading only; the caps are decided on whole numbers.
  The matches card names playoff matches and playoff matchdays.
- The creator's *End season* also works during the playoffs, until P4-07 replaces it.

## Choices the documents did not cover

- The awards table's key allows one row per award, so a shared cap cannot be stored there yet. The caps are worked out from the lines whenever they are shown. P4-06 will change the key when it stores awards.
- Matches played before migration 0004 have no player lines. None exist outside tests; P4-03 had only just been built.

## Tests

- **rules (3):** cap order and ties, shared caps, no holder before a run or wicket, top 5.
- **sim-engine (2):** the lines add up to every innings over 300 seeds, and a no result counts nothing.
- **server, with real jobs.** A whole season with two humans offline:
  - all 24 matches are played and checked;
  - Tables A and B equal a table worked out again from the scorecards, NRR included;
  - the seeds and the bracket follow the README;
  - both caps equal those worked out from every match's lines;
  - the season is archived with the Final's winner as champion and its loser as runner-up;
  - the next season starts, and its draw puts the two in different tables.
- **Browser:** in the two-season test the table and the Orange Cap race show after Kavya's matchday.
