// Right to match in mini auctions (README "Season details and edge cases"; owner decision
// 19 December 2026: the official IPL steps; docs/adr/0033).
//   1. Bidding ends with the winner on `price`. The holder (the franchise that released the player
//      this season) is offered a match if it has a card and could legally pay `price`.
//   2. The holder claims (or passes: the winner buys at `price`).
//   3. The winner gets one final raise, any whole lakh from the next bid step up to his maximum
//      bid (or makes none: the holder buys at `price` with a card).
//   4. The holder matches the raise (buys at it with a card) or declines (the winner buys at it and
//      the holder keeps the card). A raise the holder cannot legally pay goes to the winner.
// The live auction runs these steps in Valkey with a timer on each (auction module); this is the
// reference the engine is tested against.
import { AUCTION_DEFAULTS, maxBid, nextBid } from './money';
import {
  type BidError,
  checkBid,
  DEFAULT_SQUAD_LIMITS,
  type SquadLimits,
  type SquadPlayer,
} from './squad';

export interface RtmSide {
  /** Purse left, in lakh. */
  purse: number;
  squad: readonly SquadPlayer[];
}
export interface RtmHolder extends RtmSide {
  cardsLeft: number;
}
export type RtmPlayer = SquadPlayer & { basePrice: number };
export type RtmError = 'NO_RTM_CARDS' | BidError;

/** Why the holder may not match `price` (empty: it may). The same rules as any bid. */
export function rtmMatchErrors(
  holder: RtmHolder,
  player: RtmPlayer,
  price: number,
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
  minBasePrice: number = AUCTION_DEFAULTS.minBasePrice,
): RtmError[] {
  const errors: RtmError[] = holder.cardsLeft < 1 ? ['NO_RTM_CARDS'] : [];
  return [
    ...errors,
    ...checkBid({
      purse: holder.purse,
      squad: holder.squad,
      player,
      amount: price,
      limits,
      minBasePrice,
    }),
  ];
}

/** The winner's one final raise: from the next step above `price` to his maximum bid; null if none. */
export function finalRaiseRange(
  winner: RtmSide,
  player: RtmPlayer,
  price: number,
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
  minBasePrice: number = AUCTION_DEFAULTS.minBasePrice,
): { min: number; max: number } | null {
  const min = nextBid(price);
  const max = maxBid({
    purse: winner.purse,
    squadSize: winner.squad.length,
    minSquad: limits.minSquad,
    minBasePrice,
  });
  if (max < min) return null;
  if (
    checkBid({
      purse: winner.purse,
      squad: winner.squad,
      player,
      amount: min,
      limits,
      minBasePrice,
    }).length > 0
  )
    return null;
  return { min, max };
}

export interface RtmDecisions {
  /** Step 2: the holder claims. */
  claim: boolean;
  /** Step 3: the winner's final raise, or null for none. */
  raise: number | null;
  /** Step 4: the holder matches the raise. */
  match: boolean;
}

export interface RtmOutcome {
  to: 'WINNER' | 'HOLDER';
  price: number;
  cardUsed: boolean;
  /** Whether the holder was offered the match at all. */
  offered: boolean;
}

/** One sold lot through every RTM step. Throws RangeError for a raise outside finalRaiseRange. */
export function settleRtm(
  lot: { player: RtmPlayer; price: number; winner: RtmSide; holder: RtmHolder },
  d: RtmDecisions,
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
  minBasePrice: number = AUCTION_DEFAULTS.minBasePrice,
): RtmOutcome {
  const { player, price, winner, holder } = lot;
  if (rtmMatchErrors(holder, player, price, limits, minBasePrice).length > 0)
    return { to: 'WINNER', price, cardUsed: false, offered: false };
  if (!d.claim) return { to: 'WINNER', price, cardUsed: false, offered: true };
  const range = finalRaiseRange(winner, player, price, limits, minBasePrice);
  if (d.raise === null || range === null)
    return { to: 'HOLDER', price, cardUsed: true, offered: true };
  if (!Number.isInteger(d.raise) || d.raise < range.min || d.raise > range.max)
    throw new RangeError(`final raise ${d.raise} is outside ${range.min} to ${range.max}`);
  const canMatch = rtmMatchErrors(holder, player, d.raise, limits, minBasePrice).length === 0;
  return d.match && canMatch
    ? { to: 'HOLDER', price: d.raise, cardUsed: true, offered: true }
    : { to: 'WINNER', price: d.raise, cardUsed: false, offered: true };
}
