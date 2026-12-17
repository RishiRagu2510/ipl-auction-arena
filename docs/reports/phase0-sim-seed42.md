# Phase 0 rules lab report: 100 leagues × 5 seasons, seed 42

- Date: 17 December 2026 (task P0-09). Reproduce with `pnpm sim --leagues 100 --seasons 5 --seed 42 --out report.json`; the same seed gives identical output.
- Inputs: the real 2027 auction pool (295 players), the 10 real franchises, Cricsheet 2023–2026 base rates, the approved role values and model, and the bot settings in ADR 0011.
- Limits of this run: every franchise is a bot; ratings stay at the role starting values (the ratings update is phase 5); there are no yearly entrants (no `yearly_entrants.csv` yet) and no current-squad players in the pool.

## Output

```text
AUCTION ARENA rules lab: 100 leagues x 5 seasons, seed 42
Rule violations: 0

1. Purse use, prices and squads (averages per season)
   season kind  purse avail  spent   >=90% spent  unspent    sold unsold  top price  median   squad  min
      1  MEGA    ₹120.0 Cr   41.5%        0.0%   ₹70.2 Cr    209    86   ₹13.5 Cr  ₹1.2 Cr   20.9   20
      2  MINI     ₹94.3 Cr   19.7%        0.0%   ₹76.5 Cr    159    86    ₹5.8 Cr  ₹0.9 Cr   20.9   19
      3  MINI     ₹98.7 Cr   18.0%        0.0%   ₹81.6 Cr    159    86    ₹5.2 Cr  ₹0.9 Cr   20.9   19
      4  MEGA     ₹57.6 Cr   26.3%        0.0%   ₹42.5 Cr    149    86    ₹4.9 Cr  ₹0.8 Cr   20.9   19
      5  MINI     ₹66.5 Cr   25.5%        0.0%   ₹49.7 Cr    159    86    ₹5.0 Cr  ₹0.9 Cr   20.9   19

2. Retention and squad change (season 2 onward)
   season 2 MINI: 5.00 kept per franchise; 34.8% of last season's squad still there after the auction
   season 3 MINI: 5.00 kept per franchise; 36.6% of last season's squad still there after the auction
   season 4 MEGA: 5.99 kept per franchise; 40.1% of last season's squad still there after the auction
   season 5 MINI: 5.00 kept per franchise; 37.2% of last season's squad still there after the auction

3. Right to match (mini auctions only)
   season 2: 0.00 cards per franchise; 0.0 chances per league, 0.0 used (each use changes who gets the player)
   season 3: 0.00 cards per franchise; 0.0 chances per league, 0.0 used (each use changes who gets the player)
   season 5: 0.00 cards per franchise; 0.0 chances per league, 0.0 used (each use changes who gets the player)

4. Playoff cut line (2nd v 3rd in each table, 4 matches per team)
   decided by POINTS            49.6%
   decided by WINS              0.0%
   decided by NRR               50.4%
   decided by WICKETS_PER_BALL  0.0%
   decided by LOTS              0.0%

5. Strength spread and titles
   titles over all leagues: CSK 40, DC 52, GT 54, KKR 50, LSG 49, MI 47, PBKS 55, RR 48, RCB 50, SRH 55
   most titles by one franchise in one league: 3; leagues with a repeat champion: 74 of 100
   champion had won its table: 76.4%
   note: Ratings stay at the approved role starting values in every season: the ratings update is phase 5. Until then, strength differences between franchises come only from squad make-up.

6. Score realism (first innings)
   season 1: 185.6 runs, 13.8% all out
   season 2: 185.0 runs, 14.0% all out
   season 3: 185.3 runs, 14.1% all out
   season 4: 184.4 runs, 15.5% all out
   season 5: 185.5 runs, 14.0% all out
   real IPL 2023-26: 189.7 runs, 7.7% all out

```

## Findings for the P0-10 review

1. **No rule was broken.** Across 100 leagues and 500 seasons, every squad was legal (18–25 players, at most 8 overseas), no purse went below zero, no player had two contracts and every retention passed the checks. Every franchise ended with at least 19 players, so the short-squad question (decision D1) never arose in bot leagues.
2. **Bots spend too little.** They spent 42% of the purse in the season-1 mega auction and 18–26% later; no franchise spent 90% or more. The top price was ₹13.5 Cr in season 1 and about ₹5 Cr in later seasons, and the median was ₹0.8–1.2 Cr. Real franchises spend almost all of their purse. This comes from the bot settings (ADR 0011), not the rules.
3. **Right-to-match cards were never used.** Bots always keep the full 5 players, and cards are 5 minus players kept, so they never hold a card. Human owners who keep fewer would get cards. The question is whether bots should sometimes keep fewer, or whether the shared cap should change.
4. **Mega retention is expensive.** In season 4 bots kept 6 players (5 capped, 1 uncapped) for ₹79 Cr of the ₹135 Cr purse, so they had ₹57.6 Cr for the auction.
5. **Squads change a lot.** After each auction, 35–40% of last season's squad was still there. The cap of 5 keeps squads from becoming static.
6. **Net run rate decides half the playoff cut lines.** With 4 matches per team, 2nd and 3rd in a table were level on points in 50.4% of tables, and net run rate separated them every time. Wins never decided it, because the simulator produces no no-results. Wickets per ball and the draw of lots were never needed.
7. **No franchise dominates, as expected for now.** Titles were spread evenly (40–55 each of 500), and 74 of 100 leagues had a repeat champion, close to the 70% that pure chance gives. Every player of a role has the same rating until the phase 5 ratings update, so strength comes only from squad make-up.
8. **Scores are realistic in runs but have too many all-outs.** First innings averaged 184–186 runs against the real 189.7. First innings were all out 14–15% of the time against the real 7.7%, which is the known v0 gap (no game situation, ADR 0010).
