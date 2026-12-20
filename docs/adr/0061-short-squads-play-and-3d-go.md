# 0061: Short squads play the season; 3D go with automatic quality

Date: 20 December 2026. Status: accepted (owner).

## Short squads (decision D1, changed)

The owner has no reserve list of uncapped players. Before this, a squad still below 18 after the
fill from real unsold players held the whole season in `AUCTION` until a reserve file was loaded,
which, with no file, could block a league for good.

Decision: a squad still short after the fill plays the season as it is, as long as it can field a
legal XI (`canFieldXi` in `@arena/rules`: 11 players, at most 4 overseas counted). The room is told
which franchises are short and by how many (`auction.filled` carries `short`), and they can fill up
at the next auction. Only a squad that cannot field an XI still holds the season (retried hourly).
The reserve step stays in the code and runs only if a reserve file is ever loaded.

In practice this is rare: the maximum-bid rule keeps ₹30 lakh back for every missing place, and
the unsold pool is large.

Fixed at the same time: `fillSquads` stopped filling every franchise as soon as the shortest one
could take no one; that franchise now sits out and the others go on.

## Gate G6 (3D match center)

The owner decided "go" without a phone frame-rate test: the game "should match with any phone".
Fairness and the download budget were measured (ADR 0054). Requirement for the 3D phase: the match
center measures its own frame rate and lowers render resolution, shadows and crowd detail step by
step until it runs smoothly, with no setting for the owner to choose.
