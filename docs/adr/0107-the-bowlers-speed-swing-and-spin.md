# ADR 0107: The bowler sets his speed, and how much it swings or spins

Date: 31 December 2026. Status: accepted (owner: "bowler can adjust their speed in meter and adjust their spin or swing").

- Two sliders for the player's own balls: **speed** in km/h (12 either side of a fast bowler's usual, at most 150; 8 slower to 10 quicker for a
  spinner) and, for a ball that has any, **swing or spin** from none to half as much again. Each ball keeps its own setting.
- **What it costs**: the green of the marker gets narrower for more pace and more movement, a little wider for less.
- **What it brings**: the computer times it worse; less of either helps it. The same ball at another pace is only half read, and a jump of
  12 km/h or more after the same ball may fool it. A spinner's slower ball turns more.
- Left alone, every ball is as it was. Values out of range are held at the limits. Whole numbers only.
- The result line gives the speed. The line shown before the ball now also has the pitch's own extra movement (it was missing, ADR 0106).
