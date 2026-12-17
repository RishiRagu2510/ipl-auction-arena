// @arena/league: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'league',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export type { SqlClient } from './accounts';
export { onAccountDeleted } from './accounts';
