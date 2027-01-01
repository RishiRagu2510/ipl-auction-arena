# ADR 0099: The ball is put on a spot, and every bowler has his own balls

Date: 31 December 2026. Status: accepted (owner: drag and drop the cursor where the ball pitches; a fast bowler's
options; check whether a spinner bowls leg spin or off spin).

- **The cursor.** While the player chooses, the camera is above the pitch. He drags the red cursor (or taps the
  pitch, or uses the arrow keys) to where the ball is to pitch; full, good and short are marked in colour, and a
  line shows the way the ball will go. This replaces the length buttons. On green the ball lands there, on yellow
  beside it, on red it slips. Fast at the toes is a yorker, so that is not a button any more. A ball that would
  pass too far from the bat is a wide, and the words say so before he bowls.
- **Balls.** Pace: fast, medium, slow, inswing, outswing. Off spinner: off break, carrom ball, arm ball. Leg
  spinner: leg break, googly, flipper. Left-arm spinner: his spin, arm ball, quicker. Left-arm wrist spinner:
  wrist spin, googly, quicker. A spinner of whom no more is known: spin, flighted, quicker. These lists are the
  game's: they do not say that a certain player has a certain ball. The computer's bowlers use the same lists,
  and yorkers.
- **Who bowls what** is in `data/input/bowling_types.csv`: 109 players, each with the style as written on
  Wikipedia (read in December 2026) and the page. 45 spinners and spinning all-rounders were not looked up or
  found there; they stay "Spinner" until somebody adds a row with a source. The web app has the ids in
  `frontend/web/src/timed/bowling-types.ts`; a test keeps the two the same. Where two styles are written, the first
  one counts. Nothing in the database changed.
- **Physics.** Swing curves in the air and goes on in its direction after the bounce; spin turns after it, less
  when the ball is so full that there is no room.
- **Balance.** The computer reads a repeated ball as before, and now also one on the same spot (half as much), so
  that nobody wins with yorkers only. Tested: moving the ball about is better than one spot, better than yorkers
  only, better than one ball all the time.

Still open: every bowler in the picture bowls with his right arm, and every batter bats right-handed.
