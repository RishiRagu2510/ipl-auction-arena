# ADR 0104: A cricketer's bowling action, left-handed batters, and a ball that bounces

Date: 31 December 2026. Status: accepted (owner: "can we make like a realistic one", and the file he downloaded).

- **The bowling action** is now a cricket one (`over`; source and licence in `assets/LICENSES.md`) instead of a baseball
  pitch: a leap, the front arm high, a tall release over a firm front leg, and a deep follow-through. Changed for
  the game: played 1.3 times as fast, the ground it covers stretched by 1.25, and the bowling arm set straight, timed
  to the release. It takes off from the wrong foot in the original; the run-up hides that. A spinner bowls it slower
  with half the leap. Fielders still throw with the baseball pitch, which suits a throw.
- **Left-handed batters.** `batting_hand` in `data/input/players.csv` says who (135 of 447). The rules see every ball from the
  batter (LEFT is his leg side), so for him the picture is the mirror: stance, shots, field, keeper, the map and
  the swipe. A spinner's ball turns the other way for him, and the words say so. Swing is named by what it does to him.
- **Builds.** Players differ a little in height (at most 4 in 100) and breadth, from their number in the list; pace
  bowlers are a little taller. These are the game's own: nobody's real build.
- **The ball** falls, bounces lower each time and rolls; there is a puff of dust where it pitches. The ground shakes a
  little when the stumps are hit or a six is struck, and a replay starts from a different side each time. Every six now has its slow
  replay all the way round (before, only a perfectly timed one); Skip still ends it.

The batting movements are still from golf and baseball recordings.
