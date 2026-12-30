// Who may act in the right-to-match steps, for the screen (docs/adr/0079).
import { maxBid, nextBid } from '@arena/rules';
import type { AuctionView } from './state';

export type RtmOption =
  /** The holder names a price; the winner pays the next step (min) or lets him go. */
  | { act: 'NAME' | 'ANSWER'; price: number; min: number; max: number }
  | { act: 'WAIT'; price: number };

/**
 * What this franchise may do in the right-to-match steps (docs/adr/0079): the holder names a price, the
 * winner answers it once, everyone else waits. Null when no RTM step is running. The server checks
 * every step again.
 */
export function rtmOption(v: AuctionView, myFranchise: number | null): RtmOption | null {
  const r = v.lot?.rtm;
  if (!r) return null;
  const me = v.franchises.find((f) => f.franchiseId === myFranchise);
  if (!me || me.isBot || me.franchiseId !== (r.step === 'OFFER' ? r.holderId : r.winnerId))
    return { act: 'WAIT', price: r.price };
  const max = maxBid({ purse: me.purse, squadSize: me.squadSize });
  return r.step === 'OFFER'
    ? { act: 'NAME', price: r.price, min: r.price, max }
    : { act: 'ANSWER', price: r.price, min: nextBid(r.price), max };
}
