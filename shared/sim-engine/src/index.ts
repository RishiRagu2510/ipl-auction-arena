// @arena/sim-engine: public entry point.
// Pure package: no imports outside the language, no I/O, no Math.random (see docs/adr/0001).

export type { CalibrationRow } from './calibration';
export { calibrationTable } from './calibration';
export { scorecardProblems } from './check';
export type {
  HandBall,
  HandBowlerCall,
  HandChange,
  HandInput,
  HandPick,
  HandStar,
  HandState,
  HandTeam,
} from './hand';
export {
  coinToss,
  HAND_AWAY_AFTER,
  handAway,
  handBack,
  handPick,
  playHand,
  tossChoice,
} from './hand';
export { hatTricks } from './hat-tricks';
export type { PlayerLine } from './lines';
export { matchLines } from './lines';
export type {
  BallEvent,
  BattingIntent,
  BattingLine,
  BowlingLine,
  DeliveryKind,
  ImpactPlan,
  ImpactSwap,
  InningsResult,
  IntentModel,
  MatchInput,
  MatchResult,
  MatchSnapshot,
  OverCall,
  Player,
  Result,
  SuperOverResult,
  TeamSheet,
} from './match';
export { INTENT_CALLS, simulateMatch, simulateUntil } from './match';
export type { RatingModel } from './model';
export { APPROVED_MODEL, adjustedWeight, NEUTRAL_MODEL } from './model';
export type { SeededRandom } from './random';
export { seededRandom } from './random';
export type { BaseRates, PhaseCounts, PhaseName, PhaseTable } from './rates';
export { phaseOfOver, phaseTables, SUPPORTED_SCHEMA } from './rates';
export type { InningsState, SituationModel } from './situation';
export { GAME_SITUATION, intent, NO_SITUATION, situationWeight } from './situation';

/**
 * Stored with every played match (README "Keeping it cheap"): a match can be rebuilt from its seed
 * and lineups only with the same engine version. 1: v0 (P0-07); 2: the full engine (P4-02).
 */
export const ENGINE_VERSION = '2';
