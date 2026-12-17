# ADR 0003: players.csv from the official IPL 2027 auction list

- Status: accepted
- Date: 17 December 2026
- Decision D2 (part)

## Context

The owner supplied the official "TATA IPL 2027 Auction List, updated 16.12.26" as a CSV export. It is not in the `players.csv` format of README section 10, and its columns shift between pages and between Indian and overseas rows.

## Decisions

1. **Converter.** `data/src/arena_data/ingest/auction_list.py` reads the export by anchoring on cells with a fixed shape (set code, date of birth, specialism, Capped/Uncapped/Associate). It refuses to write anything if any row cannot be read, and it validates the result with `arena_data.ingest.players` before writing `data/input/players.csv`.
2. **Mapping:**

   | players.csv | Auction list |
   |---|---|
   | `player_id` (new column) | List Sr. No., a stable id |
   | `player_name` | First Name + Surname |
   | `country` | Country |
   | `is_overseas` | Y unless the country is India |
   | `is_capped` | Capped → Y, Uncapped → N, **Associate → Y (owner decision)** |
   | `role` | BATTER → BAT, WICKETKEEPER → WK, ALL-ROUNDER → AR, BOWLER → PACE or SPIN from the bowling style |
   | `bowling_style` | Fast and Medium → PACE; Off Spin, Leg Spin, Slow Orthodox, Unorthodox → SPIN. **Kept for batters and wicketkeepers who have one** (owner decision), so they can bowl occasionally |
   | `batting_hand` | RHB → R, LHB → L |
   | `current_ipl_team` | blank: auction-list players are not in a current squad |
   | `in_2027_pool` | Y |
   | `auction_set`, `set_code` (new column), `base_price_lakh` | Set No., the set code (BA1, UFA2…), Price in lakh |

3. **Dropped columns.** Date of birth, age, state association, Test/ODI/T20 caps, IPL caps, the 2026 team and 2026 IPL matches are read only to find the columns, never written. The game shows no real statistics, and it does not need personal data such as dates of birth.
4. **The original file stays out of git** (owner decision). It lives in `data/raw/`, which is git-ignored. Tests that read it skip when it is absent, as in CI. The committed `players.csv` is checked against a fresh conversion whenever the original is present.
5. **Season 1 pool (owner decision).** For now, the pool is the 295 players of this list, in 40 sets. Current-squad players are added when the owner supplies them.

## Facts from the 16 December 2026 list

There are 295 players in 40 sets (the README had said 39). List numbers 3, 17, 75, 79, 82 and 129 are absent. The list has 81 overseas and 214 Indian players, and 85 count as capped (83 Capped plus 2 Associate). By role: 58 BAT, 29 WK, 99 AR, 81 PACE and 28 SPIN. 10 franchises need at least 180 players and 100 Indians, so season-1 squads are possible.
