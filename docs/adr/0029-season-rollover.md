# ADR 0029: Season rollover

- Status: accepted
- Date: 18 December 2026
- Task: P2-01 (also covers P2-06 in the form the owner chose)

## Owner decision (18 December 2026)

1. **Until matches exist (Phase 4), the creator ends a season early.** A creator-only "End season N without matches" in the room moves a season in the league stage to ARCHIVED (with completed_at set, no champion, `endedWithoutMatches: true` in its ruleset), after a confirmation. The ROADMAP had planned this as P2-06, a developer-only action behind an environment flag. The owner chose a button available in real leagues instead. P4-07 still removes it.

## Choices the docs did not cover

2. **Starting the next season** (`POST /api/leagues/:id/seasons`, creator only) needs the current season ARCHIVED; otherwise 409 `SEASON_NOT_OVER`. It locks the league row, so two presses make one season (the other gets 409). The new season gets:
   - its kind from `seasonKind(n, mega_every)` and its purse from `seasonPurse(n, purse_base, purse_growth)`;
   - status RETENTION (the window itself, with its deadline, is P2-02);
   - a frozen ruleset: kind, purse, mega_every, mini_max_retentions, rtm_in_mini, retention minutes and default, bid timer, lot gap, accelerated round, purse base and growth, squad and overseas limits, minimum base price, and the catalog's ratings version.
3. **Contracts are not touched at the rollover.** Squads carry over as they are; retention (P2-02/03) ends the contracts of players who are not kept.
4. **A purse pays only for this season's signings.** A franchise's purse left is the season purse minus the prices of contracts that began this season (retained or bought). Season 1 prices are not charged again in season 2. Before retention closes, every franchise shows the full new purse (₹125 Cr in season 2).
5. **The room shows the live auction from Valkey only while the season is in its auction.** Before this change, a finished season 1 auction left in Valkey would have shown its old purses in season 2.
6. **`season.phase` may carry `franchises`.** When a new season starts, the room event includes every franchise's new purse and squad size, so open rooms update without reloading. The app resets its auction view for the new season.
7. **`ARCHIVED` joins the shared phase list** (the database has had it since ADR 0015).
8. **The lobby says the season kind** (`seasonKind` in the league detail).
9. **The room's between-seasons card** shows the next season's kind and purse from the default settings; the server decides with the league's own settings (league settings cannot be edited yet).
