// @arena/sim-engine: public entry point.
// Pure package: no imports outside the language, no I/O, no Math.random (see docs/adr/0001).

export { scorecardProblems } from './check';
export type {
  BallEvent,
  BattingLine,
  BowlingLine,
  DeliveryKind,
  ImpactPlan,
  ImpactSwap,
  InningsResult,
  MatchInput,
  MatchResult,
  Player,
  Result,
  SuperOverResult,
  TeamSheet,
} from './match';
export { simulateMatch } from './match';
export type { RatingModel } from './model';
export { APPROVED_MODEL, adjustedWeight, NEUTRAL_MODEL } from './model';
export type { SeededRandom } from './random';
export { seededRandom } from './random';
export type { BaseRates, PhaseCounts, PhaseName, PhaseTable } from './rates';
export { phaseOfOver, phaseTables, SUPPORTED_SCHEMA } from './rates';
export type { InningsState, SituationModel } from './situation';
export { GAME_SITUATION, intent, NO_SITUATION, situationWeight } from './situation';
