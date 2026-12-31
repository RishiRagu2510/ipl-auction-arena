# ADR 0096: Four men, the field at work, and the whole ground

Date: 31 December 2026. Status: accepted (owner: closer body alignment, batting position, bowling run-ups,
fielding, faces, and the ground all round with 11 in the field).

- **Faces and builds.** `build-body.py` makes four men from different mixes of the same free shapes (ADR 0095):
  same points and faces, so they are stored as small differences. One plays without a cap, with hair. No one
  in particular; no real cricketer.
- **Whole ground.** A button (and G) between balls: the camera goes up and slowly round, all 11 fielders, the
  batter and their positions named; drag and zoom as before. The match waits. Not while a ball is to be hit or
  the meter runs.
- **Run-up.** A fast bowler starts 14 m back instead of 10, comes in at about 6 m/s and leaps into his stride;
  it takes 3 seconds instead of 2.3. A spinner is as before.
- **Batter.** Knees softer in the stance, head over his toes, and a small step back and across as the ball is
  let go.
- **Fielders.** They walk in with the bowler and are low and still at the release. A second man runs round
  behind the one who goes for the ball. It is a picture only: runs and catches are decided as before.
- **Trousers** are cut from the legs; the mesh's cloth layer was one skirt round both and tore.

The field is legal for the 20-over game outside the powerplay: five outside the circle, two behind square leg
at most. The 3D part of the app is now about 0.8 MB compressed, loaded only when this match is opened.
