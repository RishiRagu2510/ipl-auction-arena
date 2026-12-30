// @arena/auction: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'auction',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { BotRatings } from './bots';
export { asBotPlayer, botsLastBids, decideBotBid, decideBotRtm } from './bots';
export type {
  AuctionSetup,
  AuctionSnapshot,
  BidCommand,
  BidResult,
  BotState,
  EngineOptions,
  RoomStreamKeys,
  RtmCommand,
  RtmResult,
  RtmState,
  RtmStep,
  SkipResult,
} from './engine';
export { AuctionEngine, SEQ_STEP_AFTER_REBUILD } from './engine';
export { LEDGER_GROUP, LedgerWriter, writeEntry } from './ledger';
export type { AuctionOutcome } from './results';
export { auctionOutcome, finishedRoom, roomOfSeason, seasonLedger, soldLots } from './results';
export type { LotRow, RoomRecord } from './rooms';
export { createRoom, roomRecord } from './rooms';
export type { SqlClient } from './sql';
