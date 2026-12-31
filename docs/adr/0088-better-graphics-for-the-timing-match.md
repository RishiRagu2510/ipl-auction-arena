# 0088: Better graphics for the timing match

30 December 2026. Status: accepted (the owner asked for better graphics again after ADR 0087).

**Players.** One smooth body made in code replaces the figures put together from pieces: soft shapes melted into one
surface, meshed once when the match opens, bent by 13 bones. The shader paints clothes, creases, face, beard, shirt
number and boots from where a point lies on the resting body, so edges stay sharp close up. Helmet, pads, gloves
and bat are separate and more detailed. The fielders use a coarser copy of the same body. The faces and the numbers
(7, 11, 4) are invented decoration: no real player is meant, and no name is shown.

**Ground.** Rows of seats, a crowd with hair and arms, blocks of supporters in the two sides' colours, four big screens
with the live score, the game's name on the grass, a worn pitch edge, and light taken once from the ground itself.

**Still true from ADR 0087.** All of it is made in code, nothing is copied from another game, it loads only when a match
starts, and slow devices get fewer pixels and then no shadows. The frame rate on a real phone is still not measured.

**Not chosen.** Bought or downloaded player models: they would look more lifelike, but need a licence, a bigger
download and an animator. It stays open if the owner wants it.
