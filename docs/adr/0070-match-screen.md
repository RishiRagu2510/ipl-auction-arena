# 0070: The computer takes over, a chase line, player of the match, match sounds

26 December 2026. Asked for by the owner ("Build 1 to 4"). The numbers and the choices below are
Claude's, for the owner to change. Closes the "Not solved" part of ADR 0068.

**The computer takes over.** In a match between two owners, one who misses two balls in a row is away
(`HAND_AWAY_AFTER`). From the next ball the computer picks for his side, at once, as a bot does; the
two missed balls stand. The other owner is told. He is back when he picks a number: if his ball has
just been played, that ball stands and the next one is his. No clock change; no database change (each
ball keeps who missed it). If both leave, the simulator finishes the match, as before.

**Chase line.** Second innings only: runs and balls left. When the 20 overs end level it says Super
Over; there is no chase line inside a Super Over.

**Player of the match.** The league's MVP points for that match alone (3.5 a wicket or six, 2.5 a
four, 1 a dot ball; Super Overs excluded). Equal points: the winning side, then more runs, then more
wickets. Worked out from the match's card, so it is also on the scorecards of matches played before,
and is not stored.

**Sounds.** Made in the browser like the auction's; the same switch and setting, off by default. A
wicket, a four and a six only.

**Putting it online.** Two answers have a new optional field (`computerFor`, `playerOfMatch`). An old
web app refuses them, so the web app goes up before the server.
