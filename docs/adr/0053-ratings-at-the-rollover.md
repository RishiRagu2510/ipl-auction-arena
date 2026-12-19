# ADR 0053: League ratings at the season rollover

- Status: accepted
- Date: 19 December 2026
- Task: P5-05

## Owner decision (19 December 2026)

**The bots and the AI use the league ratings, and owners never see them.** The match simulator plays with each player's league rating. AI lineups for absent owners, bot auction bids and RTM steps, bot retentions, AUTO_TOP for an owner who misses the deadline, and the squad fill after an auction all judge players by it. Owners see only the Arena record, which is what the ratings come from.

## What was built

- **When.** When the creator starts the next season, in the same transaction that creates it, every player who played last season, or already had a league rating, gets this season's rating. Nothing is computed at any other time.
- **How.** It uses `updateRatings` with `RATING_RULES` (ADR 0052): last season's Arena record (`league_player_season_stats`, Super Overs never counted), compared within the role, a 20% pull, at most 5 points a season, within ±15. The calibration table comes from the base rates that season was played with. The rule is pure, so the same results give the same update on every run.
- **Stored.** `league.league_player_ratings` gets one row per player per season: `bat` and `bowl` (start plus adjustment), `vs_pace` and `vs_spin` equal to `bat` (README), the adjustments, `start_version`, and source `ARENA_UPDATE`.
- **Frozen.** Each row is written once (`ON CONFLICT DO NOTHING`), and a database trigger refuses any later update. Past seasons keep their ratings. Deleting a league still removes them.
- **Who has no row.** Everyone in season 1, a newcomer added later, and anyone who has never played. They play at their role's starting value.
- **Read where.** The engine's squads (and so live, tactical and simulated matches, and AI lineups), retention candidates (bots and AUTO_TOP), the squad fill, and the auction bots. Each auction worker reads a league's ratings once per auction (they cannot change while it runs).

## Tests changed

- The retention test expected AUTO_TOP in season 2 to keep the most expensive players, because every rating was still its role value. Season 1 is now played, so it expects AUTO_TOP's documented order: best league form, then price, then id.
