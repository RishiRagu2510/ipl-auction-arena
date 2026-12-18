// @arena/catalog: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'catalog',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { FranchiseInfo, PoolEntry, RoleRatings } from './players';
export {
  auctionPool,
  catalogNames,
  franchises,
  overseasPlayerIds,
  playersById,
  ratingsVersion,
  reservePlayers,
  roleRatings,
} from './players';
export type { SeedSummary, SqlClient } from './seed';
export { readSeedFiles, seedCatalog } from './seed';
