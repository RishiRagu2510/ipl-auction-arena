# ADR 0108: A swing (or spin) dial, then a speed dial; over and around the wicket

Date: 31 December 2026. Status: accepted (owner: no colour bar, "speed timer and first swing or spin decision and then speed decision",
"bowler can change the bowling from around to over the stick"). Replaces the sliders and the green marker of ADR 0107.

- **Two dials, one after the other.** Swipe up: the swing or spin dial runs; swipe: it is set and the speed dial runs; swipe: he bowls. A ball
  that does neither has the speed dial only. The limits are those of ADR 0107. The way of the ball on the pitch moves with the dials.
- **How near it comes to its spot** is no longer a matter of a marker. It goes by how much he tries (`greenOf`) and by the match's seed: about
  88 in 100 on the spot as usual, nearly always with the least, about 64 with the most swing and speed, which now and then slips.
  A `meter` in the input still counts as before (tests, older inputs).
- Measured over 700 innings: usual 2.24 runs a ball, the most of both 2.09 but with wides, the least 2.48.
- **Over or around the wicket** (`round`), by a switch or the key O: the ball starts from the other side of the stumps, for either arm. The same
  ball from the other side is only half read by the computer. The bowler, his partner in the middle, the runners, the umpire and the cameras
  go by the side he comes past. The computer's own bowlers stay over the wicket.
