# 0083: A tour for new people

30 December 2026. Status: accepted (owner request). Since ADR 0084 it opens only from
How to play (*The game in 6 pictures*); somebody new gets the pointer tour instead.

- After signing up, a tour of six steps opens: league, auction, squad, matches, season, next season. One at
  a time from left to right, with Back, Next and Skip. It opens once; people who already have an
  account do not get it. *Show me the tour* on How to play opens it for anybody, signed in or not.
- **The pictures are drawn**, without any player, team or result, because the project shows real data
  only. The words say the same, so screen readers skip the pictures.
- **Never over the live room**, where a bid timer may be running: somebody who goes straight there gets the
  tour on the next other page.
- Kept in the browser (`localStorage`), not in the account: no database change.
