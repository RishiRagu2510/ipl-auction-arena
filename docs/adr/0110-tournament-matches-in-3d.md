# ADR 0110: Tournament matches in 3D

Date: 1 January 2027. Status: accepted. Owner: a tournament match may be played as hand cricket or in 3D; asked, he decided: **5 overs a
side**; **against the computer and between friends**; the result **counts fully** (points, net run rate, records). This replaces the README's
"full 20-over matches only" for this game. ADR 0086's "nothing counts" stays true for the *Quick match* tab.

**Choosing.** At the ready check: *Play in 3D*, *Play hand cricket* (was: Play over by over) or *Simulate quickly*. Two owners play in 3D only if
both choose it; 3D and hand cricket together give hand cricket.

**The match.** 5 overs, 10 wickets, the elevens and the batting order of the lineup, nobody bowls more than one over, level Normal for
everybody, a pitch drawn from the match's seed. Stars as in hand cricket (dearest and in form). A tie: up to 3 Super Overs, then a coin. No
Impact Player. Only stars differ; the ratings do not count here, as in hand cricket.

**Who decides (project rule 3).** The server. A match is its seed, its sides and its balls (`tournament.timed`), and the server works out each ball
with the same rules as the screen. What it cannot know is *when* somebody swung: that comes from his device, and the seed is sent to
the players so that a ball is shown without waiting. So an owner who can program could cheat. The owner was told and accepts it among friends.

**Two owners.** The bowler sends his ball; the batter sees it, swings and sends that; then the bowler sees what came of it. Nothing depends on
the speed of the connection. Each has 75 seconds for his part; then the computer does it. Twice running and it plays for him until he says
he is back. Who may ask for a review is asked on his own screen.

**Left alone.** After 5 minutes without a ball, or when the creator simulates the rest, the computer plays the match to its end from where it
stands (hand cricket is simulated anew instead).

**The table.** Net run rate takes the runs and balls as they are. A side all out counts as having faced all of *its* overs, 5 here, not 20
(`MatchSummary.overs`), the usual rule for a shorter match. Runs come faster in 3D, for both sides alike, and a 5-over match weighs less than
a 20-over one. Figures go into the Arena record, the caps and next season's ratings.

**Putting it online.** A database change (`tournament/0012_timed.sql`) first, then the server, then the web app: an older web app cannot read a
season once a match in 3D has been played.
