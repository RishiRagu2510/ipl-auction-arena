// @arena/game-3d: everything drawn in 3D (README section 5), loaded lazily. `createStage` is the timing
// match's ground (docs/adr/0087); the 3D feasibility test's page (ROADMAP P6-01; docs/adr/0054) is a
// chunk of its own.
export const loadTestPage = async () => (await import('./page')).default;
export {
  type Colours,
  createStage,
  type Stage,
  type StageBall,
  type TossScene,
} from './stage/index';
