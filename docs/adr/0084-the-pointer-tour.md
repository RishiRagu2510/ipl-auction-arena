# 0084: The pointer tour, on the real screens

30 December 2026. Status: accepted (owner chose it from six ideas). Amends ADR 0083.

- Somebody who has just signed up is shown around the real screens: a gold ring round a real button and a
  small box saying what it is for, with Next, Back and Skip. Each screen has its own part (home, league,
  before the auction, auction, trades, season, lineup, ready check, match), shown once, the first time
  he gets there. The tour in pictures no longer opens by itself: two tours would be too many.
- **The page stays usable.** Presses go through; doing the thing itself moves the tour on. So it can run
  in a live auction and in a match, where the page is not darkened and the box never covers the Bid
  button or the numbers (`place`, tested over many positions and both screen sizes).
- *Show me around the screens* on How to play starts it again, for anybody with an account.
- **How.** Real elements carry `data-guide`; the words are in `tour/guide-steps.ts`. An element that is not
  there (a friend cannot start the auction) is left out. While a dialog is open the tour waits.
- Screens already shown are kept in the browser (`localStorage`): no database change. On another device an
  existing account does not get the tour by itself.
