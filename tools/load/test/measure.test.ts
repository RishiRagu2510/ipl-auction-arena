// The load runner's own logic (P1-15): percentiles, the event-order check that proves no event
// was missed or repeated, and the bidders' choice of a legal amount.
import { describe, expect, it } from 'vitest';
import { decideBid, type LotSeen } from '../src/bidder';
import { percentile, SeqTracker, summary } from '../src/measure';

describe('percentile', () => {
  it('nearest rank on sorted values; empty is null', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect([percentile(v, 50), percentile(v, 95), percentile(v, 99), percentile(v, 100)]).toEqual([
      50, 95, 99, 100,
    ]);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 95)).toBeNull();
    expect(summary([30, 10, 20])).toEqual({ count: 3, p50: 20, p95: 30, p99: 30, max: 30 });
  });
});

describe('SeqTracker: every room event exactly once, in order', () => {
  it('counts gaps and repeats; a fresh snapshot starts a new base', () => {
    const t = new SeqTracker();
    t.snapshot(5);
    for (const s of [6, 7, 8]) t.see(s);
    expect(t.report()).toEqual({ last: 8, gaps: 0, repeats: 0, snapshots: 1 });
    t.see(8); // repeated
    t.see(11); // 9 and 10 missed
    expect(t.report()).toEqual({ last: 11, gaps: 2, repeats: 1, snapshots: 1 });
    t.snapshot(40); // too much missed: the server sent room.state instead
    t.see(41);
    expect(t.report()).toEqual({ last: 41, gaps: 2, repeats: 1, snapshots: 2 });
  });
});

describe('decideBid: only legal amounts, within a private limit', () => {
  // A real player from players.csv: Karun Nair, base ₹75 lakh, not overseas.
  const lot: LotSeen = {
    lotId: '6f1c2b0a-8e4d-4c3b-9a21-5d7e8f901234',
    base: 75,
    overseas: false,
    current: null,
    priceSeq: 10,
  };
  const me = { franchiseId: 3, purse: 12000, squad: 0, overseas: 0 };
  it('opens at the base price, then the next increment, and stops at the limit', () => {
    expect(decideBid(lot, me, 200)).toBe(75);
    expect(decideBid({ ...lot, current: { franchiseId: 5, amount: 95 } }, me, 200)).toBe(100);
    expect(decideBid({ ...lot, current: { franchiseId: 5, amount: 200 } }, me, 200)).toBeNull();
  });
  it('never bids against itself, past the squad or overseas limits, or above its maximum bid', () => {
    expect(decideBid({ ...lot, current: { franchiseId: 3, amount: 95 } }, me, 500)).toBeNull();
    expect(decideBid(lot, { ...me, squad: 25 }, 500)).toBeNull();
    expect(decideBid({ ...lot, overseas: true }, { ...me, overseas: 8 }, 500)).toBeNull();
    // ₹5.5 crore left with 1 player: 16 more places at ₹30 lakh must stay covered, so the most it
    // may bid is 550 − 16 × 30 = ₹70 lakh, below the ₹75 lakh base.
    expect(decideBid(lot, { ...me, purse: 550, squad: 1 }, 500)).toBeNull();
    expect(decideBid(lot, { ...me, purse: 555, squad: 1 }, 500)).toBe(75);
  });
});

describe('summary of a Stage 2 run', () => {
  it('handles a million values (Math.max(...values) overflowed the stack at about 150,000)', () => {
    const values = Array.from({ length: 1_000_000 }, (_, i) => i % 997);
    expect(summary(values)).toMatchObject({ count: 1_000_000, max: 996 });
  });
});
