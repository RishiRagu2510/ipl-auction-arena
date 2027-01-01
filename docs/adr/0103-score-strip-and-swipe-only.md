# ADR 0103: A score strip as on television, and swipes instead of buttons

Date: 31 December 2026. Status: accepted (owner: a picture of a score strip, "update the scorecard like this and in
web also we need to swipe not a button").

- **The strip** runs along the bottom: the two batters in their team's colour with runs and balls (a star for the
  one on strike), team code, score, overs, the bowler in his team's colour with runs, wickets and overs, and the
  balls of this over. A tab above it has the run rate, or in a chase what is needed. The design is our own: no
  broadcaster's or league's marks, no team logos. It replaces the boxes at the top.
- There is no powerplay in a match of 2 overs, so nothing like "P1" is shown.
- **Batting with a mouse or a trackpad** needs no press: a flick of the pointer over the picture is a swipe (80 px
  in 120 ms, so that looking about is none).
- **Bowling is a swipe too.** One swipe up over the pad sets the marker going, the next one on green bowls; or the
  finger stays down in between. A tap, Space and Enter work as well.
- **The batting buttons are gone,** with their setting (ADR 0101). The keys stay, for whoever cannot swipe: arrows,
  D, S, B, I and L; so do the switch for in the air or along the ground, and the choice of the ball.
