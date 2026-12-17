# ADR 0013: Decisions from the phase 0 review (P0-10)

- Status: accepted (owner, 17 December 2026)
- Reports: `docs/reports/phase0-sim-seed42.md` (before) and `phase0-sim-seed42-after-review.md` (after)

## Decisions

1. **Bots spend most of their purse.** Target: 85–95% of the purse in every season.
   - Bots now value a player as his share of the budget per remaining slot, scaled by his base price against the auction pool's average base price (`poolAverageBase`). The budget is the purse after the ₹30L reserve for the slots still needed to reach 18.
   - `pnpm --filter @arena/rules-lab tune` tried 36 settings on 20 leagues × 5 seasons. Three kept every season at 85–95%. All three have a need premium of 0 and a per-player cap of 300%, and they differ only in appetite, which mostly decides who wins rather than how much is spent.
   - **New default: `needPremiumPct` 0.** All other settings are unchanged.
   - Result over 100 leagues: 87–88% spent and top prices of ₹15–17 Cr.
2. **Bots keep only good value (rules unchanged).** `botRetentions` keeps a player only if his fair price to the bot (his value with no need premium) is at least his retention price: his last price in a mini auction; the next slab, or ₹4 Cr uncapped, in a mega auction.
   - A player bought at a premium is therefore released, which earns right-to-match cards and saves purse.
   - The README's AUTO_TOP is unchanged for owners who miss the deadline; it is now `autoTopRetentions`.
3. **Four matches per team stays the default.** Net run rate decides about half of the playoff cut lines, which the owner accepts as part of the game. Hosts can already choose two meetings per pair.
4. **Too many all-outs are fixed in the full engine (P4-02), not now.** Game situation (protecting wickets when the tail is in, chase pressure) is added to the ROADMAP task.
5. **Lesson.** A bot must always be given the pool average when valuing. Without it, every player is valued at his base price, ties go to whoever is asked first, and one bot can hoard players while others end short. A P0-08 test showed this when its harness lacked the average and always asked bot 1 first. The harness now works like the lab.
