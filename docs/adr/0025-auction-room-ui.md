# ADR 0025: Auction room UI

- Status: accepted
- Date: 18 December 2026
- Task: P1-12

## Owner decisions (18 December 2026)

1. **One press bids at once.** The Bid button (or the B key) sends the next legal amount straight away, with no confirm step. The server still decides; a refused bid is explained in plain words.
2. **Sounds exist but are off by default.** A small Web Audio cue for a new lot, a bid and a sale. The speaker button switches them on; the choice is remembered on that device only (`localStorage` key `arena.sound`).
3. **A new set shows a banner during the normal gap between lots**, with no extra wait.

## Choices the docs did not cover

4. **The view is a pure reducer.** `auction/state.ts` turns the room snapshot and each event into the screen's state (`fromSnapshot`, `apply`). The bid button's amount and the reason it is off come from `@arena/rules` (`nextBid`, `maxBid`), the same code the server uses, so the button never offers a bid the server would refuse for purse, squad or overseas reasons. The bid names the price it answers (the event sequence), so a bid that crossed another is refused, not mis-priced.
5. **New endpoint `GET /api/leagues/:id/squads`** (members only): purses and the players of every franchise. During the auction it adds this auction's sales so far; the room then updates it live from `lot.sold` events, without polling.
6. **Keyboard and screen readers.**
   - B bids (ignored while typing in a field; `aria-keyshortcuts="B"` on the button). Everything else is ordinary buttons and links in a sensible tab order.
   - One assertive live region (`data-testid="announcer"`, kept short) reads each event as it happens: the new lot ("Now: …, base …, set …"), each bid, going once and twice, sales, unsold players, pauses, the accelerated round and the end. The line under the Bid button (why it is off, your purse and squad) is a polite region.
   - The visible feed keeps the last 14 lines; "going once/twice" is announced but not added to the feed.
   - The theme's reduced-motion rule (in `@arena/ui`) turns off animations and transitions, including the timer bar.
7. **Arena record panel.** Each lot shows "Arena record: No Arena matches yet" until the league has played matches. No real IPL statistics are shown (CLAUDE.md rule 7).
8. **Development speed settings.** `DEV_AUCTION_TIMER_MS`, `DEV_AUCTION_GAP_MS`, `DEV_BOT_THINK_MS` and `DEV_WORKER_TICK_MS` shorten the clocks so a full 295-player auction plays in about three minutes. The server refuses to start with any of them in production. The real timings (10 s timer, 3 s gap, bots 1 to 2 s) are unchanged.
9. **Browser tests.**
   - `e2e/auction.spec.ts` plays a complete auction (one person, nine bots, the real 295-player pool, the accelerated round and the fill) using only the keyboard inside the room: Tab and Enter to start, B to bid. It checks that the season reaches the league stage and that every squad has at least 18 players, including players the person won with the keyboard.
   - Shared steps live in `test/e2e-steps.ts`, inside the package's test folder, because the boundary check lets only test code use Node built-ins (reading the email log). The check itself was not changed.
