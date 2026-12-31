# 0089: Recorded movements for the timing match

30 December 2026. Status: accepted (the owner disliked the hand-made movements and asked for an animation system).

**Problem.** The poses of ADR 0087 were written by hand: stiff, with sliding feet, and the field stood still.

**What.** Parts of 8 motion capture recordings of real people (CMU, free for commercial use; `assets/LICENSES.md`), fitted
to the game's skeleton: 11 movements, 43 KB gzipped. Nobody recorded cricket, so a golf swing is the drive, a baseball
swing the pull, a baseball pitch the delivery.

**Laid over the recordings.**
- Both hands stay on the bat. The bat's direction is set by hand, and at the contact it is led through the ball.
- The bowling arm goes over straight, as the laws ask; the rest of the delivery is the recording.
- Feet go by the ground covered, so they do not slide. One movement melts into the next.
- Fielders wait, run to the ball, catch it or pick it up, and celebrate a wicket. For a four one chases in vain.

**The timing line moved.** A swing takes time, so the right moment is now when the ball crosses the gold line, 2.4 m
before the bat, and not when it arrives. How much each result allows (60, 145, 270 ms) has not changed. The run-up is 2.3
seconds instead of 1.5, a real pace.

**Why not three.js's AnimationMixer.** It plays whole skeletons; here most frames need the bat, the arm or the feet
corrected, and the figure is ours. Frames are 16 points, blended before the bones are worked out.

**Not done.** Batters do not run between the wickets; no throw to the keeper. Still not measured on a real phone: 9
fielders now move, each frame.
