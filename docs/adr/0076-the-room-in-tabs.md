# 0076: The room in tabs outside the auction

29 December 2026. Asked for by the owner: the season's page was one long scroll; its parts go side by
side in tabs instead.

- **Which tabs.** During the matches: Matches, Results, Predictions, Table, Stats, Quick match, Chat.
  After the season: Awards, Best XI (the team of the season), Predictions, Table, Stats, Quick match,
  Chat. Trade window and retention: that step, Quick match, Chat. None before the first auction (a short
  page) and none during an auction, which keeps its own layout.
- **They stay in view** at the top while scrolling. On a phone they are in rows, so none is hidden off
  the side.
- **The phase's own tab opens by itself** when it changes: Trades, then Matches, then Awards. Nothing
  else changes tab by itself.
- **A dot** marks a tab with something new since it was last open: a chat message, a new step of the
  matchday, new results, an invitation to a quick match, a trade offer.
- **Nothing stops while hidden.** Every part stays in the page: a hand cricket match, a half-made
  lineup and the chat go on as they are.
- **Results** (owner: "make this UI better") shows one matchday at a time, the latest unless another is
  chosen, as scoreboards: who batted first on top, the winner marked, "157, all out" for ten wickets,
  my own match framed. A match opens its full scorecard in the same tab. League history uses the same
  scoreboards; otherwise it is as before.

- **The scorecard** (owner: "make this UI better") has its own tabs: Summary (turning point, milestones,
  charts, partnerships), each innings (batting with strike rates beside bowling with economy and the
  fall of wickets), and Ball by ball (both innings side by side, each ball a coloured mark that also says
  what it was).

- **Matches, lineup and table** (owner: "make this UI better"). The matchday shows its three steps. The
  lineup has each player in one list only: the batting order on the left; substitutes, not picked and
  the team check on the right. With a full XI a player is swapped in for another, in his place. A live
  match has the score on top, then the numbers to pick, then the figures. The table marks my team and
  the playoff places, and says first what my team needs.

- **Auction, trades, leaders and retention** (owner: "make this UI better"). A player's role and overseas
  mark look the same on every screen (`player-tags.tsx`). In the auction the creator's buttons are one
  small row and the seconds run down in a ring. A trade shows both sides and both purses before and
  after. The leaders show the first one large; milestones can be shown by kind. Retention has the squad
  on the left and the picks with their prices on the right; after the close, every team's kept players
  by name.

- **Landmark sounds** (owner request, 29 December 2026). A fifty, a hundred, five wickets and a hat-trick
  in a match played ball by ball each have a tune and a crowd's cheer, for either team, when the sound is
  on. The page works out a hat-trick from the figures after each ball, so one begun before the page was
  opened is not announced; the scorecard and the milestones still have it.

- **Removed** (owner, 29 December 2026): the lineup's "Injury Alert" and the squad's "Grade: A" after the
  auction. Neither came from anything in the game (rule 1: real data only).

Only the web app changes.

## Later (30 December 2026, owner request)

- **League history** had the season's matches twice: the results, and a list of 20 fixtures that only
  said "played". They are one card now (`history/season-matches.tsx`), a matchday at a time as in
  the room's Results. A match to come shows both teams. Table A and Table B are listed there only
  until the first result; after that the points table above says it.
- **Best XI** is laid out as a side: batters, keeper and all-rounders, bowlers.
- **League history** is in tabs from left to right too: Awards, Best XI, Table, Stats, Matches,
  Squads, Retentions (from season 2) and Auction, only those with something in them. The tab is in
  the address, so Back from a scorecard or a player returns to it. Trophies and the record against
  Friends are buttons beside the seasons and Players, no longer on top of every season.
