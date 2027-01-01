# ADR 0113: The teams' colours from the owner

Date: 1 January 2027. Status: accepted (owner's list).

The colours of ADR 0005 came from the logos, so CSK was orange and RR blue. The owner gave a list of ten pairs; it replaces them in
`data/input/team_colours.csv` and `teams.csv`. Where the list has two accents (LSG, PBKS, RCB, SRH) the first one is used. The list says PX1K for the
team with #DD1F2D, which is PBKS. Migration `0004_team_colours.sql` changes databases that are already filled. Two shirts too much alike in a 3D match are
still told apart as before: one side plays in its accent colour, or in white.
