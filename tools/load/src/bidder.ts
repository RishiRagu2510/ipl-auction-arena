// How a load-test bidder chooses an amount: only what the rules allow (P1-15).
import { maxBid, nextBid } from '@arena/rules';

export interface LotSeen {
  lotId: string;
  base: number;
  overseas: boolean;
  current: { franchiseId: number; amount: number } | null;
  /** The seq of the event that set the current price (bids must name it). */
  priceSeq: number;
}
export interface Me {
  franchiseId: number;
  purse: number;
  squad: number;
  overseas: number;
}

/** The next legal bid for this franchise, or null when it should not bid (or would pass `limit`). */
export function decideBid(lot: LotSeen, me: Me, limit: number): number | null {
  if (lot.current?.franchiseId === me.franchiseId) return null;
  if (me.squad >= 25) return null;
  if (lot.overseas && me.overseas >= 8) return null;
  const amount = lot.current ? nextBid(lot.current.amount) : lot.base;
  if (amount > limit) return null;
  if (amount > maxBid({ purse: me.purse, squadSize: me.squad })) return null;
  return amount;
}
