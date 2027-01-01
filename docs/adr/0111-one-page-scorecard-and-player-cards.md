# ADR 0111: A scorecard on one page, and choosing players by their cards

Date: 1 January 2027. Status: accepted (owner: a picture of a broadcast scorecard, "update the scorecard like this", and a better picture of
choosing bowlers and batters).

- **One scorecard** (`season/match-board.tsx`) for every match: both teams in their colours with the score, batting and bowling side by side (under
  each other on a phone), target, run rates, fours and sixes, balls left, the result, the player of the match. It is the first tab of a
  played match in *Results* and the league's history, the end of a 3D match, and on request between its innings. Light, as on
  television. No official logos, trophy or photographs (project rule 7): the team's short name on its colour instead.
- **Cards** (`timed/pick-player.tsx`) in the 3D match: a plain shirt in the team's colours, what he does, his figures. At the start of each over:
  who bowls it; those who may not say why.
- **Batting.** Before an innings against the computer: which two open. At any time: who comes in at the next wicket (the match waits while
  he chooses; during a ball the cards open after it). Against a friend the openers are those of the lineup, since the bowler has to know whom he
  bowls to.
- **Rules.** `TimedInput.openers` (an innings' first ball) and `TimedInput.next` (if this ball is a wicket). Names the rules cannot use change
  nothing. They are sent with the batter's own half of the ball, so there is no extra turn and no waiting. Older matches are as they were. No
  database change; the server goes up before the web app.
