# ADR 0057: The accessibility audit

- Status: automatic audit passing; closes when the owner's VoiceOver check is back
- Date: 20 December 2026
- Task: P7-03

## Owner decisions (20 December 2026)

1. **Standard:** WCAG 2.2 level AA.
2. **Scope:** every screen. The dev-only 3D test page (`/spike`) is left out; accessibility for 3D is decided if that phase goes ahead.
3. **Screen reader:** the owner checks with VoiceOver on his Mac, using `docs/accessibility/voiceover-checklist.md`. P7-03 closes when that check comes back clean.

## How the audit works

`frontend/web/e2e/a11y.spec.ts` (Playwright) walks every screen in its real states. The checks are in `frontend/web/test/a11y.ts`:

- **Before the auction:** sign-in (and the code step, and a wrong code), welcome (and its error), My leagues (empty and with a league), terms, privacy, not found, settings, the updated-terms screen, the league lobby (as creator and as member), joining with a franchise to pick, season history before season 1, and the room before the auction.
- **Admin:** every tab (Reports, Accounts with search results, Players, Import, Audit log, Usage).
- **A whole season:**
  - the room with a lot up and a chat message, and the room after the auction;
  - the lineup screen, calls for an over, a live match, results and the table;
  - the simulate confirmation and the end of the season (champion, bracket, awards);
  - history (season, scorecard with ball by ball, players, a player's career);
  - season 2 retention.

Each screen state gets four checks:

| Check | WCAG |
| --- | --- |
| axe-core 4.14.1 with every WCAG 2.0, 2.1 and 2.2 A and AA rule (contrast, names, roles, lists, landmarks, target size and more) | many |
| Reflow: at 320 CSS px wide (the same as 400% zoom), nothing scrolls sideways except tables, which scroll in their own keyboard-reachable box | 1.4.10 |
| Focus: Tab through the page; every stop shows a focus ring and is not covered by something else | 2.4.7, 2.4.11 |
| Zoom is never blocked by the viewport tag | 1.4.4 |

Keyboard-only use of a whole auction was already covered by the two-season browser test (P1-12, P2-08). Screen-reader announcements for prices and the timer were built in P1-12.

## What the first run found, and the fixes

| Finding | Where | Fix |
| --- | --- | --- |
| Faint text at 4.45:1 against cards (needs 4.5:1) | squads, lineup, results, calls | `ink-faint` lightened from #7581a8 to #8490b6: at least 4.67:1 on every surface up to night-700 |
| Sideways scrolling at 320 px | the header, every page with a two-column layout, forms, the room, admin search | the header and button rows wrap; grids state a single column on small screens (`grid-cols-1`); `fieldset` may shrink (`min-inline-size: 0`, browsers default it to its content) |
| Wide tables pushed the page sideways, and their scroll boxes could not be reached by keyboard | history, scorecards, players, the season table, admin, Arena record | new `ScrollX` in `@arena/ui`: a named, focusable region that scrolls sideways; every table is in one |
| Chat messages not announced as a list (`role="log"` on the `<ol>` replaced its list role) | the room's chat | the log is now a wrapper around the list |
| Player-name links 17 px tall, too small to tap | scorecards, the players list | at least 24 px tall |

After the fixes, all three audit tests pass with no findings.

## Consequences

- **New screens must pass `a11y.spec.ts`.** Add each new screen state to it.
- Tables scroll sideways on phones by design (WCAG allows it for content that needs two dimensions). Each scroll box is reachable by Tab and scrolls with the arrow keys.
- **What only a person can judge** is the VoiceOver checklist: whether the announcements are clear and not too chatty during a live auction, and whether the game makes sense heard. P7-03 is ticked when the owner's check is back and any findings are fixed.
