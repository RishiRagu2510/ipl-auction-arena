// @arena/rules: public entry point.
// Pure package: no imports outside the language, no I/O, no Math.random (see docs/adr/0001).
export type { MaxBidInput } from './money';
export {
  AUCTION_DEFAULTS,
  assertLakh,
  bidIncrement,
  maxBid,
  nextBid,
  seasonPurse,
} from './money';
export type { RetentionError, RetentionPick, RetentionRules, SeasonKind } from './season';
export {
  checkRetentions,
  MEGA_CAPPED_PRICES,
  MEGA_MAX_CAPPED,
  MEGA_MAX_RETENTIONS,
  MEGA_MAX_UNCAPPED,
  MEGA_UNCAPPED_PRICE,
  rtmCards,
  seasonKind,
} from './season';
export type {
  AddPlayerError,
  BidCheckInput,
  BidError,
  SquadError,
  SquadLimits,
  SquadPlayer,
} from './squad';
export { canAddPlayer, checkBasePrice, checkBid, checkSquad, DEFAULT_SQUAD_LIMITS } from './squad';
