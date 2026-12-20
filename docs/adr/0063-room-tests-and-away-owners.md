# 0063: Owners away from the room; the room's panels and the commentator under test

Date: 20 December 2026. Status: accepted (owner).

## Owners away from the room

The owner decided that nobody bids for a human owner who has left the room during an auction:
their franchise simply does not bid, so their purse is never spent without them. The auction goes
on by the server's clock, and on return the room catches up. Only the creator's Pause stops an
auction. This is how it already worked (`e2e/away.spec.ts`); it is now written in the README rules.

## Tests added

- `e2e/a11y.spec.ts`, "the live room panels" (WCAG 2.2 AA checks, as in ADR 0057):
  - the commentary strip;
  - the players list on each tab and with nothing found;
  - the room's phone tabs (Players, Chat, Feed, Squads) with a lot open;
  - a saved rename in Settings.
- `e2e/commentary.spec.ts`: the commentator in a real room, with the browser's voice replaced by
  a recorder:
  - off by default;
  - when on, the strip shows full lines (the player with base price, the opening bid, the
    result);
  - the voice says only the one-word set;
  - the choice is remembered after a reload;
  - switching off silences it.

## Fixes the audit found

- **The "What is happening" feed** scrolls, so it is now a focusable, labelled section (WCAG
  2.1.1).
- **On a phone, the fixed bid bar** covered whatever had focus near the bottom (squad rows, the
  footer links). While the bar shows, the page keeps a scroll padding and extra bottom space, so
  focus stays visible (WCAG 2.4.11).
