// Right to match in mini auctions (README "Season details and edge cases"; owner decision 30 December
// 2026: the holder names his price; docs/adr/0079, which replaces the steps of 0033).
//   1. Bidding ends with the winner on `price`. The holder (the franchise that released the player
//      this season) is offered him if it has a card and could legally pay `price`.
//   2. The holder names any whole lakh from `price` up to his own maximum bid (or passes: the winner
//      buys at `price`).
//   3. The winner answers once: he pays more, from the next bid step above the holder's price up to his
//      maximum bid, and has the player; or he lets him go, and the holder buys at the price he named
//      with a card. A winner who cannot pay a step more is not asked.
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

/** What the winner may answer a named `price` with: the next step to his maximum bid; null if nothing. */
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
  /** Step 2: the price the holder names, or null for a pass. */
  named: number | null;
  /** Step 3: what the winner pays to keep the player, or null to let him go. */
  answer: number | null;
}

export interface RtmOutcome {
  to: 'WINNER' | 'HOLDER';
  price: number;
  cardUsed: boolean;
  /** Whether the holder was offered the match at all. */
  offered: boolean;
}

/** One sold lot through every RTM step. Throws RangeError for a price either side may not pay. */
export function settleRtm(
  lot: { player: RtmPlayer; price: number; winner: RtmSide; holder: RtmHolder },
  d: RtmDecisions,
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
  minBasePrice: number = AUCTION_DEFAULTS.minBasePrice,
): RtmOutcome {
  const { player, price, winner, holder } = lot;
  if (rtmMatchErrors(holder, player, price, limits, minBasePrice).length > 0)
    return { to: 'WINNER', price, cardUsed: false, offered: false };
  if (d.named === null) return { to: 'WINNER', price, cardUsed: false, offered: true };
  if (
    !Number.isInteger(d.named) ||
    d.named < price ||
    rtmMatchErrors(holder, player, d.named, limits, minBasePrice).length > 0
  )
    throw new RangeError(`the holder may not name ${d.named} over ${price}`);
  const range = finalRaiseRange(winner, player, d.named, limits, minBasePrice);
  if (d.answer === null || range === null)
    return { to: 'HOLDER', price: d.named, cardUsed: true, offered: true };
  if (!Number.isInteger(d.answer) || d.answer < range.min || d.answer > range.max)
    throw new RangeError(`the answer ${d.answer} is outside ${range.min} to ${range.max}`);
  return { to: 'WINNER', price: d.answer, cardUsed: false, offered: true };
}
