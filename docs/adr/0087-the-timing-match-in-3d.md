# 0087: The timing match in 3D

30 December 2026. Status: accepted as part of the trial of ADR 0086 (the owner found the 2D picture too poor).

**What changed.** The match fills the screen in 3D: a stadium with a crowd, a batter and a bowler who move, the
field, the ball followed by the camera, a glowing wicket, paper in the air after a boundary. The camera is behind the
batter when the player bats, behind the bowler when he bowls. The flat drawing is gone.

**Left and right.** Two balls in three come to one side. Hitting to the other side costs one step of timing. The
arrow keys, two buttons, or a tap on that half of the picture hit; *Big hit* or *Along the ground* is set
beforehand. A gold line on the pitch marks the moment; on *Easy* a closing ring does too.

**Our own.** The owner showed a screenshot of another cricket game for the level he wants. Only common ideas are
used (behind the batter, two sides, a mark on the pitch). The stadium, the figures, the colours and the boards are
made in code here: no model files, no other game's art or name, no real ground, no player's likeness, no team's kit.

**How.** `@arena/game-3d` `createStage(canvas)`: three.js without React; it is told what happens and decides nothing.
Figures are posed by hips, chest, hands and feet; elbows and knees are worked out. The crowd is instanced. The
chunk (198 KB gzipped) loads only when a match starts, and is never precached. Below about 43 frames a second it
lowers the resolution, then drops shadows. Phones get half the crowd. With *reduced motion* the camera stays still.
Without WebGL the player is told so.

**Not known yet.** The frame rate on a real phone: the test machine has no graphics card.

**Fair?** 3,000 matches for each kind of invented tester (assumed, not measured). This replaces the table in ADR 0086.

| Presses off by about | Wrong side | Easy, won | Normal, won |
|---|---|---|---|
| 130 ms, always the same ball | 30% | 17% | 9% |
| 80 ms, always the same ball | 12% | 50% | 36% |
| 80 ms, mixed balls | 12% | 88% | 73% |
| 50 ms, mixed balls | 4% | 98% | 94% |
