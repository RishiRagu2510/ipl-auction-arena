# 0075: The season's story: playoff race, match charts, milestones, team of the season

29 December 2026. Asked for by the owner ("yes" to these four, offered together). The details are
Claude's choices, for the owner to change. **None of this changes a match, the table, a rating or an
award:** it is worked out from results already stored, and nothing new is stored.

**Playoff race.** Under the tables while the league stage is on: what my team needs, and every other
team in a list. A team is *through* (Q) or *out* only when no set of results left can change it.
- Exact, not a chance in per cent. The rule (`playoffRace`) is tested against trying every possible end
  of 60 seeded seasons, at every point of each.
- Teams level on points and wins are separated by net run rate, which nobody can know beforehand: a
  place that rests on it is never called certain.
- "Win 2 of the 3 matches left to be sure" means any 2, whatever the others do.

**Match charts,** on each scorecard in the league's history, old matches too: runs in each over with
its wickets, every partnership (extras included, as is usual), and the turning point.
- The turning point is the over that did most for the winners against the match's runs an over, a
  wicket counting as 6 runs (Claude's planning value). None when a Super Over decided it.

**Milestones.** Fifties, hundreds, five wickets in a match and hat-tricks, under the table and on the
scorecard. A hat-trick is 3 wickets credited to the bowler with 3 of his balls in a row, over a break
between his overs too; a run out ends the run; Super Overs do not count.
- During hand cricket and over-by-over matches, a fifty or hundred is called out as it is reached;
  in hand cricket five wickets as well. A hat-trick shows once the match is over.
- Hat-tricks need the ball-by-ball. Where an old season's file was lost (ADR 0073), they are missing.

**Team of the season,** with the awards: the best total of MVP points for a side of 4 batters, a
keeper, 2 all-rounders and 4 bowlers, at most 4 overseas. MVP points favour wickets and sixes, as they
do for the MVP award; the fixed shape keeps that from filling the side with bowlers. It is not an
award: it is not in the trophy cabinet or a player's career.

**Putting it online.** No database change. One new address, `GET /seasons/:id/highlights`; the web app
leaves these parts out while the server does not have it, so the order does not matter.
