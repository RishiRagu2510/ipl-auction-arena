# 0069: Retentions: none in a mega season, up to 6 at fixed prices in a mini one

26 December 2026. Owner decision. Replaces the retention rules of ADR 0032 and 0037 and the README.

| | Mega season | Mini season |
|---|---|---|
| Players kept | None | Up to 6: at most 5 capped and 2 uncapped |
| Price | - | Capped ₹18, 14, 11, 18, 14 Cr in the order picked; uncapped ₹4 Cr |
| RTM cards | None | 6 (the league's limit) minus players kept |

The code had this since 22 December; the README, tests and parts of the code did not. Now all agree:
- `retentionLimit` is the one place for the limit. The league setting (0 to 6) is enforced; before,
  a league set to 3 still let owners keep 6. A league saved with 7 to 10 is treated as 6.
- The screen lets an owner move a capped player earlier in a mini season, as the order sets the price.
- A season already created keeps the limit frozen in its ruleset.
- The database's own limit for a mega season (6) stays as an unused net; the rules refuse any pick.

**Rules lab** (20 leagues, 5 seasons, seed 42): no violations; bots keep about 1.9 players each and get
about 4 RTM cards; 98% of the purse spent.

**Open.** `AUTO_TOP`, for an owner who misses the window, keeps as many as allowed, up to ₹79 Cr of a
₹125 Cr purse. At fixed prices that can be worse than keeping nobody.
