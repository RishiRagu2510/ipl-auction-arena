# ADR 0002: Bid increment boundaries, maxBid floor and test inputs

- Status: accepted (the owner may change the first two points)
- Date: 17 December 2026
- Task: P0-02 (part 1)

## Context

The README lists bid steps as "below ₹1 Cr: 5L; ₹1 to 2 Cr: 10L; ₹2 to 5 Cr: 20L; ₹5 Cr and above: 25L". It does not say which slab exactly ₹2 Cr (200 lakh) belongs to, or what `maxBid` returns when the purse cannot cover the reserve.

## Decisions

1. **Half-open slabs.** A slab starts at its lower bound: 100 lakh steps by 10, 200 lakh by 20, 500 lakh by 25. This matches the README's explicit "₹5 Cr and above" and treats ₹1 Cr and ₹2 Cr the same way.
2. **`maxBid` is never negative.** If the purse is smaller than the reserve (₹30 lakh for every slot still needed to reach 18), `maxBid` is 0, so the franchise cannot bid. The squad maximum (25) and the overseas limit (8) are checked by the squad rules, not by `maxBid`.
3. **Every money function refuses non-whole or negative lakh** with a `RangeError` (CLAUDE.md rule 4).
4. **Test inputs (owner decision, 17 December 2026).** Tests use only the README's rule values and worked examples. No generated numbers are used. Squad and overseas checks, and the property that a franchise bidding within `maxBid` can always complete 18 players, are written with real rows from `players.csv` once the owner adds it.
