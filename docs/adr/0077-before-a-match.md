# 0077: Form, the squad's facts, the next opponent and a suggested XI

29 December 2026. Asked for by the owner ("yes proceed" to these four, offered together) after the made-up
"Injury Alert" and "Grade: A" were removed (ADR 0076). The details are Claude's choices, for the owner to
change. **None of this changes a match, a rating or a result,** and nothing new is stored.

**Form,** beside each player in the lineup: his latest 3 matches in this league, last season's too. A
batter's runs, a bowler's wickets and runs, both for an all-rounder.
- *In form*: at least 2 matches, averaging 35 runs or 2 wickets a match (`inForm` in the rules package;
  Claude's planning values).

**Your squad,** in the trade window, where it can be acted on: how many of each role against the league's
average, what was spent, the dearest player, what is missing, and the best buy.
- The best buy is the player bought for the most below what others with the same role and base price went
  for, at least 3 of them. Players kept or filled in are left out, as nobody bid for them.
- No strength number: ratings are never shown to owners (P5-05).

**The opponent,** above the lineup: their top scorer and wicket-taker this season, their last 3 results,
and every match between the two teams in this league, whoever owned them. The record against a friend in
League history still counts only matches both owners played.

**Suggest my XI** fills in the lineup the AI would pick (`aiLineup`, the one used for owners who are away).
It is only a start: nothing is sent until the owner saves.

**Not built:** tired players. It would change results; the owner decides after a season with friends.

**Putting it online.** No database change. One new address, `GET /seasons/:id/scouting`; the web app leaves
form, opponent and suggestion out while the server does not have it, so the order does not matter.
