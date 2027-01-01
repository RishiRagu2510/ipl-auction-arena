# ADR 0005: teams.csv from the official team list and approved colours

- Status: accepted
- Date: 17 December 2026
- Decision D2 (part)

## Decisions

1. **Source.** The owner's "IPL 2027 Teams, Official List of Competing Franchises" (team code and name), kept in git-ignored `data/raw/` like the auction list.
2. **Franchise ids** follow the order of that list (owner decision): 1 CSK, 2 DC, 3 GT, 4 KKR, 5 LSG, 6 MI, 7 PBKS, 8 RR, 9 RCB, 10 SRH.
3. **Colours.** The list has no colours. Claude looked them up on teamcolorcodes.com, an unofficial site not affiliated with any team, and took the first two colours it lists for each team as primary and secondary. The owner approved all ten as listed. They are kept, with the source page of each, in `data/input/team_colours.csv`. Those palettes seem to come from the team logos: CSK has no yellow, RR no pink and RCB no red. To change a colour, edit that file and rebuild. (Replaced by the owner's own list on 1 January 2027: ADR 0113.)
4. **Columns:** `franchise_id`, `team_name`, `short_code`, `primary_colour`, `secondary_colour` (hex). A team with no approved colours gets blanks, never a guess.
5. **No logos.** As before (CLAUDE.md rule 7), no official logos or team marks are used; names and colours are shown with the "unofficial" disclaimer.
