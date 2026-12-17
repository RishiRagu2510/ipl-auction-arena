// Money rules (README section 2, "Auction"). All money is a whole number of lakh (₹1 Cr = 100 lakh).

/** League defaults from the README, in lakh and players. Each is a league setting. */
export const AUCTION_DEFAULTS = Object.freeze({
  purseBase: 12000,
  purseGrowth: 500,
  minSquad: 18,
  maxSquad: 25,
  maxOverseas: 8,
  minBasePrice: 30,
});

const assertWhole = (value: number, what: string, min: number): void => {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${what} must be a whole number of at least ${min}, got ${value}`);
  }
};

/** Throws unless `value` is a whole, non-negative number of lakh. */
export function assertLakh(value: number, what = 'amount in lakh'): void {
  assertWhole(value, what, 0);
}

/**
 * The bid step at `price` lakh. Slabs are half-open: ₹1 Cr and ₹2 Cr start the higher slab
 * (docs/adr/0002), and ₹5 Cr and above steps by 25 lakh.
 */
export function bidIncrement(price: number): number {
  assertLakh(price, 'price');
  if (price < 100) return 5;
  if (price < 200) return 10;
  if (price < 500) return 20;
  return 25;
}

/** The next valid bid after `price` lakh. */
export function nextBid(price: number): number {
  return price + bidIncrement(price);
}

/** A season's purse in lakh: `base` in season 1 plus `growth` each season after. */
export function seasonPurse(
  seasonNo: number,
  base: number = AUCTION_DEFAULTS.purseBase,
  growth: number = AUCTION_DEFAULTS.purseGrowth,
): number {
  assertWhole(seasonNo, 'season number', 1);
  assertLakh(base, 'purse base');
  assertLakh(growth, 'purse growth');
  return base + growth * (seasonNo - 1);
}

export interface MaxBidInput {
  /** Purse left, in lakh. */
  purse: number;
  /** Players in the squad before this lot. */
  squadSize: number;
  minSquad?: number;
  minBasePrice?: number;
}

/**
 * The most a franchise may bid: its purse minus the minimum base price for every slot it would
 * still need to fill to reach the minimum squad after winning this player. Never below zero.
 * The squad maximum and overseas limit are checked separately (squad rules).
 */
export function maxBid({
  purse,
  squadSize,
  minSquad = AUCTION_DEFAULTS.minSquad,
  minBasePrice = AUCTION_DEFAULTS.minBasePrice,
}: MaxBidInput): number {
  assertLakh(purse, 'purse');
  assertWhole(squadSize, 'squad size', 0);
  assertWhole(minSquad, 'minimum squad', 0);
  assertLakh(minBasePrice, 'minimum base price');
  const slotsStillNeeded = Math.max(0, minSquad - (squadSize + 1));
  return Math.max(0, purse - minBasePrice * slotsStillNeeded);
}
