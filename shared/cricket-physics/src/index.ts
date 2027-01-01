// @arena/cricket-physics: the live 3D delivery (README "A live 3D match between two owners";
// ROADMAP P6-01). Pure and deterministic: no randomness without a seed, no clocks.

export { isLefty, styleOf } from './bowling-types';
export type { ClockSample } from './clock';
export { clockOffset } from './clock';
export type { Pick } from './delivery';
export {
  atBat,
  atStumps,
  ballPath,
  CONTACT_Z,
  flightMs,
  PATH_POINTS,
  PICK_LIMITS,
  PRESS_Z,
  pickProblem,
  pressMs,
  STUMPS_Z,
} from './delivery';
export type { Dismissal, Fielder } from './field';
export {
  apart,
  edged,
  FIELD_LIMITS,
  FIELD_PLANS,
  FIELDERS,
  fieldFor,
  fieldProblem,
  isDeep,
  named,
  placedAt,
  placeName,
} from './field';
export type { Ball, BallResult, Shot } from './outcome';
export { resolveBall, SHOTS } from './outcome';
export type {
  BallKind,
  BatHalf,
  BowlHalf,
  BowlStyle,
  Delivery,
  Lbw,
  Length,
  Level,
  Side,
  Surface,
  TimedBall,
  TimedInnings,
  TimedInput,
  TimedMatchInput,
  TimedMatchState,
  TimedPlayer,
  TimedRules,
  TimedShot,
  TimedState,
  TimedSwap,
  TimedTeam,
  TimedTeams,
  Timing,
  Way,
} from './timed';
export {
  BALL_KINDS,
  BALLS,
  behind,
  canGoBehind,
  canMove,
  canSweep,
  comesTo,
  greenOf,
  isYorker,
  kindsOf,
  kphOf,
  LENGTHS,
  leftArm,
  lengthAt,
  MUCH,
  meterOf,
  pickOf,
  playTimed,
  playTimedMatch,
  SPOT,
  STAR,
  STRAIGHT,
  SURFACES,
  speedsOf,
  TIMED,
  timedCard,
  timingOf,
  track,
  verdict,
  wouldBe,
} from './timed';
export type { Judgement, TimingConfig } from './timing';
export { judgeShot, SPIKE_TIMING } from './timing';
