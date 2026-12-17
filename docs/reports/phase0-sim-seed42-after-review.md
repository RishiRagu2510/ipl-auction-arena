# Phase 0 rules lab report after the P0-10 review: 100 leagues × 5 seasons, seed 42

- Date: 17 December 2026. This is the run after the owner's review decisions (`docs/adr/0013`). The first run is in `phase0-sim-seed42.md`.
- Reproduce with `pnpm sim --leagues 100 --seasons 5 --seed 42`. The same seed gives identical output.

```text
AUCTION ARENA rules lab: 100 leagues x 5 seasons, seed 42
Rule violations: 0

1. Purse use, prices and squads (averages per season)
   season kind  purse avail  spent   >=90% spent  unspent    sold unsold  top price  median   squad  min
      1  MEGA    ₹120.0 Cr   86.7%       42.9%   ₹15.9 Cr    210    85   ₹17.1 Cr  ₹2.8 Cr   21.0   19
      2  MINI     ₹76.1 Cr   87.8%       50.9%    ₹9.3 Cr    161    85   ₹15.3 Cr  ₹3.4 Cr   21.0   19
      3  MINI     ₹79.2 Cr   88.4%       52.7%    ₹9.2 Cr    160    85   ₹15.7 Cr  ₹3.6 Cr   21.0   19
      4  MEGA     ₹99.3 Cr   86.9%       48.4%   ₹12.7 Cr    183    84   ₹16.7 Cr  ₹3.4 Cr   21.1   18
      5  MINI     ₹92.2 Cr   87.9%       53.6%   ₹11.0 Cr    165    85   ₹16.6 Cr  ₹3.8 Cr   21.0   19

2. Retention and squad change (season 2 onward)
   season 2 MINI: 5.00 kept per franchise; 38.3% of last season's squad still there after the auction
   season 3 MINI: 4.98 kept per franchise; 39.2% of last season's squad still there after the auction
   season 4 MEGA: 2.78 kept per franchise; 28.1% of last season's squad still there after the auction
   season 5 MINI: 4.58 kept per franchise; 36.9% of last season's squad still there after the auction

3. Right to match (mini auctions only)
   season 2: 0.01 cards per franchise; 0.4 chances per league, 0.0 used (each use changes who gets the player)
   season 3: 0.02 cards per franchise; 1.5 chances per league, 0.1 used (each use changes who gets the player)
   season 5: 0.42 cards per franchise; 21.6 chances per league, 2.5 used (each use changes who gets the player)

4. Playoff cut line (2nd v 3rd in each table, 4 matches per team)
   decided by POINTS            50.2%
   decided by WINS              0.0%
   decided by NRR               49.8%
   decided by WICKETS_PER_BALL  0.0%
   decided by LOTS              0.0%

5. Strength spread and titles
   titles over all leagues: CSK 43, DC 53, GT 53, KKR 52, LSG 44, MI 48, PBKS 54, RR 45, RCB 53, SRH 55
   most titles by one franchise in one league: 3; leagues with a repeat champion: 73 of 100
   champion had won its table: 76.6%
   note: Ratings stay at the approved role starting values in every season: the ratings update is phase 5. Until then, strength differences between franchises come only from squad make-up.

6. Score realism (first innings)
   season 1: 185.4 runs, 14.0% all out
   season 2: 184.9 runs, 14.0% all out
   season 3: 185.3 runs, 14.1% all out
   season 4: 184.3 runs, 15.5% all out
   season 5: 185.5 runs, 14.0% all out
   real IPL 2023-26: 189.7 runs, 7.7% all out

```

## Changes since the first run

| | First run | After review |
|---|---|---|
| Purse spent | 18–42% | 87–88% in every season |
| Franchises spending ≥90% | none | 43–54% |
| Top price | ₹13.5 Cr in season 1, then ~₹5 Cr | ₹15–17 Cr every season |
| Median price | ₹0.8–1.2 Cr | ₹2.8–3.8 Cr |
| Players kept at the mega auction (season 4) | 6, costing ₹79 Cr | 2.8 per franchise |
| Right-to-match cards used | never | 2.5 per league in season 5, few in seasons 2–3 |
| Rule violations | 0 | 0 |

Unchanged by design: net run rate still decides about half of the playoff cut lines (4 matches per team kept as the default), first innings are still all out too often (to be fixed in P4-02), and titles are spread evenly until the phase 5 ratings update. Cards are rare in seasons 2 and 3 because bots bought at fair prices in the season-1 mega auction, so keeping 5 is still good value.
