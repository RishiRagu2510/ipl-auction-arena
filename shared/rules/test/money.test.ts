// Inputs are the README's rule values and worked examples only (owner decision, 17 Dec 2026):
// tests that need players wait for the real players.csv.
import { describe, expect, it } from 'vitest';
import {
  AUCTION_DEFAULTS,
  assertLakh,
  bidIncrement,
  maxBid,
  nextBid,
  seasonPurse,
} from '../src/index';

describe('AUCTION_DEFAULTS (README section 2, "Auction")', () => {
  it('holds the README defaults in lakh', () => {
    expect(AUCTION_DEFAULTS).toEqual({
      purseBase: 12000, // ₹120 Cr
      purseGrowth: 500, // ₹5 Cr a season
      minSquad: 18,
      maxSquad: 25,
      maxOverseas: 8,
      minBasePrice: 30, // ₹30 lakh
    });
  });
});

describe('assertLakh', () => {
  it('accepts whole, non-negative lakh', () => {
    expect(() => assertLakh(0)).not.toThrow();
    expect(() => assertLakh(12000)).not.toThrow();
  });

  it('refuses fractions, negatives and non-numbers', () => {
    for (const bad of [1.5, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertLakh(bad)).toThrow(RangeError);
    }
  });
});

describe('bidIncrement (README: below ₹1 Cr 5L, ₹1 to 2 Cr 10L, ₹2 to 5 Cr 20L, ₹5 Cr and above 25L)', () => {
  it.each([
    [30, 5], // minimum base price
    [95, 5],
    [100, 10], // ₹1 Cr starts the 10L slab
    [195, 10],
    [200, 20], // ₹2 Cr starts the 20L slab (docs/adr/0002)
    [495, 20],
    [500, 25], // "₹5 Cr and above"
    [1800, 25], // the top mega retention slab
  ])('at %i lakh the step is %i lakh', (price, step) => {
    expect(bidIncrement(price)).toBe(step);
  });

  it('refuses a price that is not whole lakh', () => {
    expect(() => bidIncrement(99.5)).toThrow(RangeError);
  });
});

describe('nextBid', () => {
  it('adds the step for the current price', () => {
    expect(nextBid(30)).toBe(35);
    expect(nextBid(95)).toBe(100);
    expect(nextBid(100)).toBe(110);
    expect(nextBid(190)).toBe(200);
    expect(nextBid(200)).toBe(220);
    expect(nextBid(480)).toBe(500);
    expect(nextBid(500)).toBe(525);
  });
});

describe('seasonPurse (README: ₹120 Cr in season 1 plus ₹5 Cr each season, no reset at a mega)', () => {
  it.each([
    [1, 12000],
    [2, 12500],
    [3, 13000],
    [4, 13500], // season 4 is a mega auction and keeps the growth
  ])('season %i has %i lakh', (seasonNo, purse) => {
    expect(seasonPurse(seasonNo)).toBe(purse);
  });

  it('uses the league settings when given', () => {
    expect(seasonPurse(3, 12000, 0)).toBe(12000);
  });

  it('refuses a season number below 1 or not whole', () => {
    expect(() => seasonPurse(0)).toThrow(RangeError);
    expect(() => seasonPurse(1.5)).toThrow(RangeError);
  });
});

describe('maxBid (README: purse minus ₹30L for every slot still needed to reach 18 after winning this player)', () => {
  it('keeps ₹30L for each of the 17 slots still needed by an empty squad', () => {
    expect(maxBid({ purse: 12000, squadSize: 0 })).toBe(12000 - 30 * 17);
  });

  it('keeps nothing back once winning this player reaches 18', () => {
    expect(maxBid({ purse: 12000, squadSize: 17 })).toBe(12000);
    expect(maxBid({ purse: 12000, squadSize: 20 })).toBe(12000);
  });

  it('never goes below zero when the purse cannot cover the reserve', () => {
    expect(maxBid({ purse: 300, squadSize: 0 })).toBe(0);
  });

  it('uses the league settings when given', () => {
    expect(maxBid({ purse: 12000, squadSize: 0, minSquad: 18, minBasePrice: 50 })).toBe(
      12000 - 50 * 17,
    );
  });

  it('refuses a squad size that is not a whole number of players', () => {
    expect(() => maxBid({ purse: 12000, squadSize: -1 })).toThrow(RangeError);
    expect(() => maxBid({ purse: 12000, squadSize: 2.5 })).toThrow(RangeError);
  });
});
