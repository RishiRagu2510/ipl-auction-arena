# ADR 0036: The two-season browser test

- Status: accepted
- Date: 19 December 2026
- Task: P2-08

## What it covers

`frontend/web/e2e/auction.spec.ts` now plays two whole seasons in Chrome on the development fast clock. It replaces the one-season test and checks the README's season-2 acceptance items.

**Season 1** (P1-12, kept):
- Kavya plays a keyboard-only mega auction over the whole real pool.
- Arjun, a second owner, joins and never bids, so the short-squad fill completes his squad.
- Eight bots run the other franchises.

**Season 2:**
1. **Start.** The season starts from the season 1 squads, with ₹125 Cr purses.
2. **Retention.**
   - The cap of 5 holds: a 6th pick shows the reason and disables the button.
   - Kavya keeps 3 and Arjun keeps 2. The picks stay hidden until both have submitted, then are revealed together.
   - Kavya's purse is ₹125 Cr less her kept prices.
3. **The auction.** It never offers a kept player.
   - The room shows each owner's RTM cards: 5 minus the players kept (2 for Kavya, 3 for Arjun).
4. **RTM.**
   - Kavya bids for players Arjun released.
   - When she wins one, Arjun uses a card and Kavya makes no final raise, so Arjun gets the player through RTM.
   - Arjun passes every other offer, and Kavya passes offers on her own released players.
5. **The finish.** The season moves to the league stage. Every squad has 18 to 25 players and at most 8 overseas, and no player is on two teams. Kavya's kept players are RETAINED, Arjun has exactly one RTM player (one he released), and no purse is below zero.

The other RTM paths (a raise, a match of the raise, declining it, timeouts) and every refusal are covered by the server tests (ADR 0033).

## Choices the docs did not cover

1. **`DEV_RTM_TIMER_MS`** (development only, refused in production like the other speed settings) sets the length of each RTM step. The test uses 3 s, so a person in the browser can answer while bids still run at 250 ms. Without it each step lasts the bid timer, as the owner decided. The auction state keeps it as `rtmMs`.
2. **The room shows RTM cards.**
   - Each franchise's row in the squads panel shows its cards left during a mini auction.
   - Players show "kept" or "RTM" next to their names.
   - When an auction starts, `season.phase AUCTION` carries the live purses and cards, so the room shows them at once.
3. **The run takes about 8 minutes.** It runs once, in Chrome only (`workers: 1`).
