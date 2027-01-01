# ADR 0106: More ways to be out, a review, four pitches, your own field, and the players' pavilion

Date: 31 December 2026. Status: accepted (owner's list of seven). The 3D match only: it runs in the browser, counts for nothing
and is not stored (ADR 0086). The rules are in `@arena/cricket-physics`, seeded as before.

- **The card** "Now batting" is gone. Who bats and bowls stands on the strip.
- **Caught and bowled**: a catch from a straight hit. **Run out**: about 2 in 100 singles (5 when badly timed) and 6 in 100 twos; the
  striker is out, the runs completed count, it is not the bowler's wicket. Going for the first, his partner faces next; for the
  second, the new man does. **Edges**: badly timed against pace, the ball may go behind; a slip or a gully takes it, else it is runs.
- **LBW**: a missed ball that is not short and comes on the stumps' line hits the pads. The ball's own path decides: pitched outside leg,
  hit outside the line or missing the stumps is not out; clipping them is the umpire's call. The umpire in the middle is
  right four times in five.
- **The review**: one for each side in each innings, kept when it turns the decision round or is an umpire's call. The player has ten
  seconds. The computer mostly asks when it was wronged. `review: true` on the same input, so nothing after it moves.
  A picture shows the ball's way in three steps: pitching, impact, wickets.
- **Pitches**: normal, flat (less movement, 14 ms more for the bat), green (pace swings and seams more, 14 ms less against it), dry
  (spin turns more, 14 ms less against it). Whole numbers; for the computer 6 points in 100.
- **The field**: nine men anywhere inside the rope, at most five deep and two behind square on the leg side, as in the real game. Three
  ready-made ones. The computer aims for the emptier part, so the field matters. Kept on the device only.
- **The pavilion** beside the ground: the side that bats sits there; the man who is out walks up the steps, the next one comes
  down. Not with less motion asked for; Skip ends it.
- **The players**: eyes with lids, shading of the face, sun cream, a buttoned collar, creases, badges. Still nobody's likeness.
- **The ground**: the stand's shadow by day, cameras, photographers, the roller and the covers.
- **Balance**: over 300 seeds the player wins as often as before (77 in 100 and 77, with the same play).
