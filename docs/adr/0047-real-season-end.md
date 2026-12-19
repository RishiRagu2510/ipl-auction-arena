# ADR 0047: The real season end and "Simulate the rest"

- Status: accepted
- Date: 19 December 2026
- Task: P4-07

## Owner decision (19 December 2026)

The temporary *End season without matches* (P2-06, ADR 0029) is replaced by a creator's **Simulate the rest** button. It plays every match still to play, league and playoffs, at once:
- owners who are not there are covered by the AI;
- matches being played over by over finish in Instant mode with the calls made so far.

The table, champion and awards are then written as usual and the season is archived.

## What was built

- **Removed.** `POST /leagues/:id/seasons/end-early`, the league module's `endSeasonWithoutMatches`, the server's `endSeasonEarly`, the SDK call and the room button. The route now answers 404. Seasons archived early before this change keep `endedWithoutMatches` in their ruleset; nothing reads it now.
- **The real season end** is what P4-04 and P4-06 built:
  - the Final sets COMPLETE;
  - the archive job writes the champion, runner-up and awards and sets ARCHIVED;
  - the season's archive file is written.
  The creator then starts the next season (P2-01), and the draw keeps the champion and runner-up apart (P4-01).
- **`POST /leagues/:id/seasons/finish`** (creator; league stage or playoffs, otherwise SEASON_NOT_OVER):
  - starts the matches if they have not started, or continues them if paused;
  - runs every remaining step at once (`advance` with `force`);
  - archives the season within the request, so it does not wait for the worker.
- **Room.** During the matches the season card explains the season end and gives the creator *Simulate the rest…* with a confirmation.

## Found and fixed

With two meetings per pair the league stage has 10 matchdays, so the playoffs fall on matchdays 11 to 13. The fixtures table refused a round above 10. Migration `tournament/0007_playoff_rounds.sql` allows up to 13. The test that found it plays a season with two meetings to the end through *Simulate the rest*.

## Tests

- **server:** the creator's *Simulate the rest* from the league stage:
  - it is creator only;
  - the room sees PLAYOFFS, COMPLETE, ARCHIVED;
  - all 24 fixtures are played and the six awards written;
  - it works once only, and the old route is gone;
  - it is refused in the auction or set-up.
- **server, mid-matchday:** *Simulate the rest* gives 24 results, an archive file, a champion and the awards.
- **The test clock.** Tests that used to end seasons early (cycle, fixtures, history, pool, retention) now simulate the rest, so every season in them is played to its Final. The one retention test whose season 2 has only the kept players marks that season archived directly.
- **Browser:** in the two-season test Kavya, the creator, simulates the rest of season 1; the room shows the champion before season 2 starts.
