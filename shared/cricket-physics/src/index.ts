// @arena/cricket-physics: the live 3D delivery (README "A live 3D match between two owners";
// ROADMAP P6-01). Pure and deterministic: no randomness without a seed, no clocks.

export type { ClockSample } from './clock';
export { clockOffset } from './clock';
export type { Pick } from './delivery';
export {
  ballPath,
  CONTACT_Z,
  flightMs,
  PATH_POINTS,
  PICK_LIMITS,
  pickProblem,
  STUMPS_Z,
} from './delivery';
export type { Ball, BallResult, Shot } from './outcome';
export { resolveBall, SHOTS } from './outcome';
export type { Judgement, TimingConfig } from './timing';
export { judgeShot, SPIKE_TIMING } from './timing';
