# ADR 0050: The Arena record on the lot screen

- Status: accepted
- Date: 19 December 2026
- Task: P5-02

## What was built

- **Contracts.** `StatLine` (whole-number counts only) and `ArenaRecord` (`career` plus one line per finished season with the player's franchise). `lot.opened` carries `arenaRecord` (null when he has no Arena matches) and `preload`, the records of the next 3 lots. `room.state` carries the open lot's record, so a reconnecting owner sees it too.
- **When the record is read.** At auction start the server reads every pool player's record from this league's **archived** seasons (`arenaRecords` in the league module) and stores it with the lot in Valkey. The auction never reads the database per lot. Seasons are frozen when archived (ADR 0049), so the record cannot change during an auction.
- **Lot entry format.** `lotId|accId|playerId|base|os|role|arenaJSON|summaryJSON`. The record is JSON in one field; the server refuses a record containing `|`, which no record built from numbers can.
- **Web.** The panel beside the bid controls has two tabs, *This league* (career) and *By season* (one row per season with the team). Batters and keepers show batting, pace and spin bowlers show bowling, all-rounders both. Average, strike rate, economy and bowling average are worked out on the screen from counts; a dash replaces any figure whose divisor is zero. With no record: *No Arena matches yet*. No fielding figures (ADR 0049). Only this league's matches are shown; never real IPL statistics.
- **Size.** A record is well under 2.5 KB (checked by a test), so it travels with every lot.

## Choices the docs did not cover

- Records come only from archived seasons. A mini auction always follows an archived season, so nothing is lost.
- The web keeps only the next 3 lots' records (the latest `preload`); the open lot's record always arrives in its own `lot.opened`.
