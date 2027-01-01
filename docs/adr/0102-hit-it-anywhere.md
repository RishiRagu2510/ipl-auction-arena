# ADR 0102: The ball goes where he swipes, all the way round the ground

Date: 31 December 2026. Status: accepted (owner: "anywhere of the ground we can hit the ball").

- **Direction.** A swipe is a direction on the ground: up is straight back past the bowler, sideways is square,
  down is behind him. The rules take it as whole degrees (`aim`), and the picture sends the ball exactly there.
  The shot follows from it: driven, cut or pulled, swept, sent behind, or inside out when the ball is on the
  other side. This replaces the four kinds of swipe of ADR 0101; a **tap** is the block now.
- **In the air or along the ground** is a switch (or the arrow keys up and down). Guessing it from how hard he
  swipes would get him out for something he did not mean.
- **The field counts** (`shared/cricket-physics/src/field.ts`). Along the ground: straight at a man a four
  becomes 1 or 2; far from everybody each hit is worth more. In the air: with nobody near, a catch falls safe for 2;
  hit flat at a deep man, a four becomes 1. Straight back every ball can be hit, but only a straight ball goes for
  six there.
- **The captain learns:** two hits running within 30 degrees of each other, and the nearest deep man goes there.
- **A small map** shows the men (the moved one in red) and where the last ball went.
- With the buttons there is no direction: the ball goes somewhere on that side, and the field does not count, as
  before. The computer bats that way too.
