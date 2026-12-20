# ADR 0060: Capped sets first; changing your name after signing up

- Status: accepted
- Date: 20 December 2026
- Tasks: P1-07 (lot order), P1-11 (accounts); owner requests while playing

## Owner decisions (20 December 2026)

1. **Lot order: capped sets first.** Every capped set comes up first, in set-number order. Then every uncapped set comes up, in set-number order. Inside a set, players are still drawn in a random order from the season's stored seed.
   - A set is uncapped when its code in `players.csv` starts with `U` (UBA1, UAL2, …).
   - For the 2027 list, the capped sets come up as 1, 2, 3, 4, 5, 11, 12, 18, 19, 25, 26, 30, 40, then the uncapped sets 6 to 10, 13 to 17, 20 to 24, 27 to 29 and 31 to 39.
   - Sets keep their official numbers.
   - The README rule ("Lot order") is changed to match.
2. **Your name can be changed in Settings at any time.**
   - It uses the same word check as sign-up (ADR 0059).
   - Every league shows the new name at once, past seasons included, because names are read by account.

## Built

- **Lot order:**
  - `auctionOrder` in `@arena/rules` ranks sets by capped or uncapped, then by number. It is still deterministic for a seed (rule 5).
  - The server passes each player's set code.
  - Tests use the real list: every capped set comes before the first uncapped set, and a property test checks the order for any seed.
- **Renaming:**
  - `PUT /api/me/display-name` (`RenameRequest`; refused with `NAME_NOT_ALLOWED` by the word check);
  - `renameUser` in the identity module;
  - a "Your name" card at the top of Settings;
  - server tests and a browser check.

## Consequences

- **A running auction keeps its order.** The order is drawn when an auction starts and stored, so an auction already under way is not reordered. The next auction uses the new order.
- **The same seed now gives a different order than before this change,** because the sets are drawn in a different sequence. Stored auctions are unaffected: they keep their lots.
