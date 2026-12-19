// @arena/tournament: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'tournament',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { StoredFixture } from './fixtures';
export { createFixtures, seasonFixtures } from './fixtures';
export type { SqlClient } from './sql';
export type {
  LineupSource,
  NewResult,
  Stage,
  StageStatus,
  StageStep,
  StoredLineup,
} from './stage';
export {
  dueStages,
  lastOwnerLineup,
  markReady,
  matchCard,
  matchdayLineups,
  readyFranchises,
  resultSummaries,
  saveLineup,
  saveResult,
  setStage,
  stageOf,
  startStage,
  tournamentOf,
} from './stage';
