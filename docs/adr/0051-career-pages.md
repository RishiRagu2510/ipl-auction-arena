# ADR 0051: Career pages in the league history

- Status: accepted
- Date: 19 December 2026
- Task: P5-03

## Owner decisions (19 December 2026)

1. **The season being played is included and marked.** A career page counts every match so far, so it changes after each match; that season's row says *in progress* until the season is archived. The lot screen (ADR 0050) still counts only archived seasons, so its numbers stay fixed during an auction.
2. **Two ways to find a career.** A *Players* list in League history (everyone who has played in the league, a name search, sorted by runs, wickets, sixes, MVP points or matches), and player names that link to the career page in scorecards, squads, retentions, the auction list and the trophy cabinet.
3. **More than the figures.** Each season shows the team that held him, the price and how he came (auction, accelerated round, kept, right to match, squad fill). His awards (Orange Cap, Purple Cap, Most Sixes, MVP) are listed with the season and team.

## What was built

- `GET /leagues/:id/players` (members): each player who has played, with his totals (matches, runs, wickets, sixes, MVP points), seasons played and latest team.
- `GET /leagues/:id/players/:playerId/career` (members): the player's details, career totals (null before his first Arena match), one row per season played with `finished`, his team, price and way he came for each season whose squads are settled (the auction is over), and his awards.
- A non-member gets *not found*, as on every league page; an unknown player too.
- Web: League history has a *Players* button beside the seasons; `?player=<id>` opens a career page, with a Back button. Batters and keepers show batting, bowlers bowling, all-rounders both; dashes for zero divisors; no fielding (ADR 0049).

## Choices the docs did not cover

- A season's squad row appears only once its auction is over, so a retention window or a running auction never shows a half-built squad.
- The list's name search ignores case and accents. Sorting ties go by name, so the order never depends on the server.
