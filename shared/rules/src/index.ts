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
