// @arena/catalog: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'catalog',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { PlayerRow, TeamRow } from './csv';
export { PLAYER_COLUMNS, parsePlayers, parseTeams, TEAM_COLUMNS } from './csv';
export type { AdminPlayer, ImportKind, ImportPlan } from './import';
export {
  applyImport,
  CatalogError,
  findPlayers,
  hidePlayer,
  planImport,
  renamePlayer,
  restorePlayer,
  saveImport,
  updatePlayer,
} from './import';
export type { CatalogPlayer, FranchiseInfo, PoolEntry, RoleRatings } from './players';
export {
  auctionPool,
  baseRates,
  catalogNames,
  catalogPlayers,
  franchises,
  overseasPlayerIds,
  playerSummaries,
  playersById,
  ratingsVersion,
  reservePlayers,
  roleRatings,
} from './players';
export type { SeedSummary, SqlClient } from './seed';
export { readSeedFiles, seedCatalog } from './seed';
