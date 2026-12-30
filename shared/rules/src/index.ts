// @arena/rules: public entry point.
// Pure package: no imports outside the language, no I/O, no Math.random (see docs/adr/0001).

export type { CatalogEntry, PoolPlayer } from './auction';
export { auctionOrder, seasonPool } from './auction';
export type {
  BidReason,
  BotPlayer,
  BotSettings,
  BotView,
  RetainCandidate,
  Role,
  RoleRatings,
} from './bots';
export {
  autoTopRetentions,
  botAppetitePct,
  botBid,
  botRetentions,
  botUsesRtm,
  botValue,
  DEFAULT_BOT_SETTINGS,
  roleRating,
} from './bots';
export type { CapRace, PlayerTotals } from './caps';
export { mostSixes, mvp, mvpTenths, orangeCap, playerOfMatch, purpleCap } from './caps';
export type { Fill, FillFranchise, FillInput, FillPlayer, FillResult } from './fill';
export { fillSquads } from './fill';
export { IN_FORM, inForm } from './form';
export type { Lineup, LineupError, LineupPlayer } from './lineup';
export {
  aiLineup,
  canFieldXi,
  lineupBowlers,
  lineupErrors,
  MAX_OVERSEAS_IN_XI,
  MAX_SUBSTITUTES,
  MIN_XI_BOWLERS,
  XI_SIZE,
} from './lineup';
export type { MaxBidInput } from './money';
export {
  AUCTION_DEFAULTS,
  assertLakh,
  bidIncrement,
  maxBid,
  nextBid,
  seasonPurse,
} from './money';
export type { Position, PositionNeed } from './positions';
export { positionNeeds, positionOf } from './positions';
export type { PredictedStage, PredictionRow } from './predictions';
export { predictionPoints, predictionTable } from './predictions';
export type { RaceRow } from './race';
export { playoffRace } from './race';
export type { SeededRandom } from './random';
export { seededRandom } from './random';
export type {
  CalibrationRow,
  RatingChange,
  RatingInput,
  RatingRules,
  SeasonAverages,
} from './ratings';
export {
  impliedBatting,
  impliedBowling,
  RATING_RULES,
  seasonAverages,
  updateRatings,
} from './ratings';
export type { RtmDecisions, RtmError, RtmHolder, RtmOutcome, RtmPlayer, RtmSide } from './rtm';
export { finalRaiseRange, rtmMatchErrors, settleRtm } from './rtm';
export type { RetentionError, RetentionPick, RetentionRules, SeasonKind } from './season';
export {
  checkRetentions,
  MAX_RETAINED_CAPPED,
  MAX_RETAINED_UNCAPPED,
  MAX_RETENTIONS,
  RETAIN_CAPPED_PRICES,
  RETAIN_UNCAPPED_PRICE,
  retentionLimit,
  retentionPrices,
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
export type {
  Innings,
  MatchResult,
  PlayoffSeeds,
  PlayoffStage,
  PlayoffWinners,
  StandingRow,
} from './standings';
export {
  compareRows,
  formatNrr,
  netRunRate,
  nextPlayoffs,
  playoffSeeds,
  standings,
} from './standings';
export type { Star, StarBonus, StarPlayer } from './stars';
export { FORM_STARS, PRICE_STARS, starsOf } from './stars';
export type { MatchLine, PlayerStats } from './stats';
export { addStats, careerStats, emptyStats, headToHead, matchStats } from './stats';
export type { SeasonPlayer } from './team-of-season';
export { teamOfSeason } from './team-of-season';
export type { Fixture, TableName, Tables } from './tournament';
export { drawTables, tableFixtures, tournamentFixtures } from './tournament';
export type {
  TradeCheck,
  TradeError,
  TradeInput,
  TradePlayer,
  TradeSideAfter,
  TradeTeam,
  TradeWorth,
} from './trade';
export { botAcceptsTrade, checkTrade, tradeWorth } from './trade';
