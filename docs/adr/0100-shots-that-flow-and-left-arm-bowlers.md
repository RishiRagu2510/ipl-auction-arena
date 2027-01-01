# ADR 0100: Shots that flow, more of them to choose, and left-arm bowlers

Date: 31 December 2026. Status: accepted (owner: "proceed and make the animation better").

**The swing.** Measured at the toe of the bat, it almost stopped at the ball and at every position on its way.
- The way of the bat is one smooth curve through its positions (`aimAt`).
- To meet the ball, the whole way is moved over by what is missing at that moment, instead of the bat being held
  at the ball (`play`). It is several times as fast at the ball as before.
- The body goes on through the ball at the pace it came down with; checked shots slow down and do not stop dead.
- Between two movements the bat melts as the body does (`BatMelt`), and is there before the ball is.
- After 1.5 seconds he stands up and watches the ball go.

**Shots to choose:** big hit, along the ground, block, sweep (left: sweep, right: reverse sweep), behind (scoop,
late cut, upper cut to a short ball) and inside out (sends a ball to the other side: a flick, or inside out), and
a button to leave the ball. A sweep is for spinners and full balls; a block is almost never out and brings few
runs. The computer sweeps spinners now and then. A ball left alone counts as no shot, as before.

**Left-arm bowlers** run in, bowl and let go on the other side; the partner, the runners and the umpire change sides.
28 left-arm pace bowlers are in `data/input/bowling_types.csv` with their source. A pace bowler who is not in it
bowls with his right arm, which may be wrong for somebody nobody looked up.

**Still so:** the recordings are of golfers and baseball players. A helicopter shot, and a drive and a bowling
action that are a cricketer's own, need recordings of a cricketer. All batters are right-handed.
