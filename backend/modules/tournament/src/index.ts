// @arena/tournament: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'tournament',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { StoredFixture } from './fixtures';
export { createFixtures, seasonFixtures } from './fixtures';
export type { StoredPrediction } from './predictions';
export { forgetPredictions, savePrediction, seasonPredictions } from './predictions';
export type { SqlClient } from './sql';
export type {
  BigLine,
  FixtureStage,
  HandMatch,
  HandStarRow,
  LineupSource,
  LiveMatch,
  MatchFixture,
  NewResult,
  Stage,
  StageStatus,
  StageStep,
  StoredLineup,
  StoredPlayerLine,
} from './stage';
export {
  addPlayoffFixture,
  allFixtures,
  archiveContent,
  bigLines,
  createHand,
  dropCards,
  dueHand,
  dueLive,
  dueStages,
  handMatch,
  handMatches,
  lastOwnerLineup,
  liveMatches,
  markReady,
  matchCard,
  matchCards,
  matchdayLineups,
  matchesBetween,
  matchesBothPlayed,
  playerTotals,
  readyFranchises,
  recentLines,
  resultSummaries,
  resumeHands,
  saveHand,
  saveLineup,
  saveLive,
  savePlayerLines,
  saveResult,
  seasonsWithCards,
  setSeeds,
  setStage,
  stageOf,
  startStage,
  tacticalFranchises,
  tournamentOf,
} from './stage';
export type { TimedMan, TimedRow, TimedSide } from './timed';
export {
  resumeTimed,
  saveTimed,
  threeDFranchises,
  timedMatch,
  timedMatches,
} from './timed';
