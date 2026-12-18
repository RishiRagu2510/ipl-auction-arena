# Reserve list: `data/input/reserve_players.csv`

Decision D1 (owner, 17 December 2026): option (A). A squad still below 18 players after the auction and its accelerated round is completed in this order:

1. **Real unsold players from this auction**, at their base price: highest rated first, within the overseas limit and the purse (README "Squad below 18").
2. **This reserve list**, at ₹30 lakh each, for any places still empty.

Every reserve player must be a **real** cricketer. Nothing in this file may be invented (CLAUDE.md rule 1).

## Who belongs on the list

- An **Indian, uncapped** cricketer: no senior international match for India.
- Currently **playing domestic cricket** in India for a state or association team.
- **Not in the 2027 auction list** (`data/input/players.csv`), and **not in any IPL franchise's current squad**.
- **18 or older.** Do not put dates of birth in this file; just include no one younger.

## How many

At least **60**, so a fill never runs out:

| Role | At least |
|---|---|
| BAT | 12 |
| WK | 6 |
| AR | 12 |
| PACE | 18 |
| SPIN | 12 |

More is fine. Order does not matter.

## Columns

One header row exactly as below, then one row per player. UTF-8, comma-separated, no blank lines.

| Column | What to put | Rules the loader checks |
|---|---|---|
| `player_id` | A number you choose for this player | Whole number from **100001** upward; unique in this file; never used in `players.csv` |
| `player_name` | Full name as the source lists it | Filled; no leading or trailing spaces; not a name already in `players.csv` |
| `country` | `India` | Must be `India` |
| `is_overseas` | `N` | Must be `N` |
| `is_capped` | `N` | Must be `N` |
| `role` | `BAT`, `WK`, `AR`, `PACE` or `SPIN` | One of these five |
| `bowling_style` | `PACE`, `SPIN` or blank | Same rules as `players.csv`: PACE and SPIN bowlers must match their role, an all-rounder must have one, BAT and WK may have one (part-time) or be blank |
| `batting_hand` | `L` or `R` | One of these two |
| `domestic_team` | The state or association team, e.g. `Tamil Nadu`, `Mumbai`, `Vidarbha` | Filled |
| `source` | Where the player is listed: a squad announcement, a scorecard or a profile page (a URL or a document title) | Filled. It is how anyone can check the player is real |
| `base_price_lakh` | `30` | Must be `30` (the reserve price) |

Example of the layout (header only; the rows must come from your real source):

```
player_id,player_name,country,is_overseas,is_capped,role,bowling_style,batting_hand,domestic_team,source,base_price_lakh
```

## What happens with it

- The loader (`data/`, Python) checks every rule above and lists every problem with its row number. Nothing is loaded until the file is clean.
- Reserve players go into the catalog marked as reserves. They are never offered in an auction and are used only to complete short squads, with `FILL` contracts at ₹30 lakh.
- Statistics: like every player, a reserve player shows only the league's own Arena record (CLAUDE.md rule 7).
