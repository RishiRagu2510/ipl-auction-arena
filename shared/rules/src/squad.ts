// Squad rules (README section 2, "Auction"): 18 to 25 players, at most 8 overseas,
// minimum base price ₹30L. Error codes move to @arena/contracts in P1-01.
import { AUCTION_DEFAULTS, assertLakh, maxBid } from './money';

export interface SquadPlayer {
  playerId: number;
  isOverseas: boolean;
}

export interface SquadLimits {
  minSquad: number;
  maxSquad: number;
  maxOverseas: number;
}

export const DEFAULT_SQUAD_LIMITS: SquadLimits = Object.freeze({
  minSquad: AUCTION_DEFAULTS.minSquad,
  maxSquad: AUCTION_DEFAULTS.maxSquad,
  maxOverseas: AUCTION_DEFAULTS.maxOverseas,
});

export type SquadError =
  'SQUAD_TOO_SMALL' | 'SQUAD_TOO_LARGE' | 'TOO_MANY_OVERSEAS' | 'DUPLICATE_PLAYER';
export type AddPlayerError = 'SQUAD_FULL' | 'OVERSEAS_LIMIT' | 'DUPLICATE_PLAYER';
export type BidError = AddPlayerError | 'BELOW_BASE_PRICE' | 'ABOVE_MAX_BID';

const overseasCount = (squad: readonly SquadPlayer[]) => squad.filter((p) => p.isOverseas).length;
const hasDuplicate = (squad: readonly SquadPlayer[]) =>
  new Set(squad.map((p) => p.playerId)).size !== squad.length;

/** Checks a finished squad. Returns every rule it breaks (an empty list means legal). */
export function checkSquad(
  squad: readonly SquadPlayer[],
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
): SquadError[] {
  const errors: SquadError[] = [];
  if (hasDuplicate(squad)) errors.push('DUPLICATE_PLAYER');
  if (squad.length < limits.minSquad) errors.push('SQUAD_TOO_SMALL');
  if (squad.length > limits.maxSquad) errors.push('SQUAD_TOO_LARGE');
  if (overseasCount(squad) > limits.maxOverseas) errors.push('TOO_MANY_OVERSEAS');
  return errors;
}

/** Can `player` join `squad` without breaking a limit? */
export function canAddPlayer(
  squad: readonly SquadPlayer[],
  player: SquadPlayer,
  limits: SquadLimits = DEFAULT_SQUAD_LIMITS,
): AddPlayerError[] {
  const errors: AddPlayerError[] = [];
  if (squad.some((p) => p.playerId === player.playerId)) errors.push('DUPLICATE_PLAYER');
  if (squad.length >= limits.maxSquad) errors.push('SQUAD_FULL');
  if (player.isOverseas && overseasCount(squad) >= limits.maxOverseas)
    errors.push('OVERSEAS_LIMIT');
  return errors;
}

/** A player's base price must be at least the league's minimum (default ₹30L). */
export function checkBasePrice(
  basePrice: number,
  minBasePrice: number = AUCTION_DEFAULTS.minBasePrice,
): Array<'BASE_PRICE_TOO_LOW'> {
  assertLakh(basePrice, 'base price');
  return basePrice < minBasePrice ? ['BASE_PRICE_TOO_LOW'] : [];
}

export interface BidCheckInput {
  /** Purse left, in lakh. */
  purse: number;
  squad: readonly SquadPlayer[];
  player: SquadPlayer & { basePrice: number };
  /** The bid, in lakh. */
  amount: number;
  limits?: SquadLimits;
  minBasePrice?: number;
}

/**
 * Checks a bid against the squad limits, the player's base price and maxBid. Whether the amount
 * is the next step above the current bid is the auction engine's check (P1-07).
 */
export function checkBid({
  purse,
  squad,
  player,
  amount,
  limits = DEFAULT_SQUAD_LIMITS,
  minBasePrice = AUCTION_DEFAULTS.minBasePrice,
}: BidCheckInput): BidError[] {
  assertLakh(amount, 'bid');
  const errors: BidError[] = [...canAddPlayer(squad, player, limits)];
  if (amount < player.basePrice) errors.push('BELOW_BASE_PRICE');
  const cap = maxBid({ purse, squadSize: squad.length, minSquad: limits.minSquad, minBasePrice });
  if (amount > cap) errors.push('ABOVE_MAX_BID');
  return errors;
}
