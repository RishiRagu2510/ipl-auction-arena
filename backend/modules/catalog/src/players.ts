// Player facts other modules may ask for (they never read catalog tables themselves).
import type { SqlClient } from './seed';

/** Which of these players are overseas. */
export async function overseasPlayerIds(db: SqlClient, playerIds: number[]): Promise<Set<number>> {
  if (playerIds.length === 0) return new Set();
  const { rows } = await db.query<{ id: string }>(
    'SELECT id FROM catalog.players WHERE id = ANY($1::bigint[]) AND is_overseas',
    [playerIds],
  );
  return new Set(rows.map((r) => Number(r.id)));
}

export interface PoolEntry {
  playerId: number;
  auctionSet: number;
  summary: {
    playerId: number;
    name: string;
    role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
    country: string;
    isOverseas: boolean;
    isCapped: boolean;
    basePrice: number;
    auctionSet: number;
    setCode: string;
  };
}

type PlayerRow = {
  id: string;
  name: string;
  display_name_override: string | null;
  role: PoolEntry['summary']['role'];
  country: string;
  is_overseas: boolean;
  is_capped: boolean;
  base_price_lakh: number;
  auction_set: number;
  set_code: string;
  is_active: boolean;
  hidden: boolean;
  is_reserve: boolean;
  in_2027_pool: boolean;
};
const PLAYER_COLUMNS =
  'id, name, display_name_override, role, country, is_overseas, is_capped, base_price_lakh, auction_set, set_code, is_active, hidden, is_reserve, in_2027_pool';
const summaryOf = (r: PlayerRow): PoolEntry['summary'] => ({
  playerId: Number(r.id),
  name: r.display_name_override ?? r.name,
  role: r.role,
  country: r.country,
  isOverseas: r.is_overseas,
  isCapped: r.is_capped,
  basePrice: r.base_price_lakh,
  auctionSet: r.auction_set,
  setCode: r.set_code,
});

/** The players this auction offers: in the 2027 pool, active and not hidden (README "Data files"). */
export async function auctionPool(db: SqlClient): Promise<PoolEntry[]> {
  const { rows } = await db.query<PlayerRow>(
    `SELECT ${PLAYER_COLUMNS} FROM catalog.players WHERE in_2027_pool AND is_active AND NOT hidden ORDER BY id`,
  );
  return rows.map((r) => ({
    playerId: Number(r.id),
    auctionSet: r.auction_set,
    summary: summaryOf(r),
  }));
}

/** Every catalog player with the flags the pool builder needs (P2-05; seasonPool in @arena/rules). */
export interface CatalogPlayer extends PoolEntry {
  isActive: boolean;
  hidden: boolean;
  isReserve: boolean;
  inFirstPool: boolean;
}
export async function catalogPlayers(db: SqlClient): Promise<CatalogPlayer[]> {
  const { rows } = await db.query<PlayerRow>(
    `SELECT ${PLAYER_COLUMNS} FROM catalog.players ORDER BY auction_set, random()`,
  );
  return rows.map((r) => ({
    playerId: Number(r.id),
    auctionSet: r.auction_set,
    summary: summaryOf(r),
    isActive: r.is_active,
    hidden: r.hidden,
    isReserve: r.is_reserve,
    inFirstPool: r.in_2027_pool,
  }));
}

/** These players as the room shows them, whatever their pool flags (lots already made, squads). */
export async function playerSummaries(
  db: SqlClient,
  playerIds: number[],
): Promise<Map<number, PoolEntry['summary']>> {
  if (playerIds.length === 0) return new Map();
  const { rows } = await db.query<PlayerRow>(
    `SELECT ${PLAYER_COLUMNS} FROM catalog.players WHERE id = ANY($1::bigint[])`,
    [playerIds],
  );
  return new Map(rows.map((r) => [Number(r.id), summaryOf(r)]));
}

/** The base rates the engine simulates with (data/out/base-rates.json): a version, or the latest loaded. */
export async function baseRates(
  db: SqlClient,
  version?: string,
): Promise<{ version: string; data: unknown } | null> {
  const { rows } = await db.query<{ version: string; data: unknown }>(
    version
      ? 'SELECT version, data FROM catalog.base_rates WHERE version = $1'
      : 'SELECT version, data FROM catalog.base_rates ORDER BY loaded_at DESC, version LIMIT 1',
    version ? [version] : [],
  );
  return rows[0] ?? null;
}

/** The approved ratings version seasons freeze into their rules. */
export async function ratingsVersion(db: SqlClient): Promise<string | null> {
  const { rows } = await db.query<{ version: string }>(
    'SELECT version FROM catalog.rating_models ORDER BY version DESC LIMIT 1',
  );
  return rows[0]?.version ?? null;
}

export type RoleRatings = Record<
  'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN',
  { bat: number; bowl: number }
>;

/** The approved role starting ratings of a version (season 1: every player starts at his role's). */
export async function roleRatings(db: SqlClient, version: string): Promise<RoleRatings | null> {
  const { rows } = await db.query<{ role: keyof RoleRatings; bat: number; bowl: number }>(
    'SELECT role, bat, bowl FROM catalog.role_ratings WHERE version = $1',
    [version],
  );
  if (rows.length !== 5) return null;
  return Object.fromEntries(rows.map((r) => [r.role, { bat: r.bat, bowl: r.bowl }])) as RoleRatings;
}

/** The owner's reserve list (decision D1): real uncapped Indian players, never auctioned. */
export async function reservePlayers(db: SqlClient): Promise<PoolEntry['summary'][]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    display_name_override: string | null;
    role: PoolEntry['summary']['role'];
    country: string;
    is_overseas: boolean;
    is_capped: boolean;
    base_price_lakh: number;
    auction_set: number;
    set_code: string;
  }>(
    `SELECT id, name, display_name_override, role, country, is_overseas, is_capped, base_price_lakh, auction_set, set_code
       FROM catalog.players WHERE is_reserve AND is_active AND NOT hidden ORDER BY id`,
  );
  return rows.map((r) => ({
    playerId: Number(r.id),
    name: r.display_name_override ?? r.name,
    role: r.role,
    country: r.country,
    isOverseas: r.is_overseas,
    isCapped: r.is_capped,
    basePrice: r.base_price_lakh,
    auctionSet: r.auction_set,
    setCode: r.set_code,
  }));
}

/** Players by id (any, reserves included), for squads and fills. */
export async function playersById(
  db: SqlClient,
  ids: readonly number[],
): Promise<Map<number, PoolEntry['summary']>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<{
    id: string;
    name: string;
    display_name_override: string | null;
    role: PoolEntry['summary']['role'];
    country: string;
    is_overseas: boolean;
    is_capped: boolean;
    base_price_lakh: number;
    auction_set: number;
    set_code: string;
  }>(
    `SELECT id, name, display_name_override, role, country, is_overseas, is_capped, base_price_lakh, auction_set, set_code
       FROM catalog.players WHERE id = ANY($1::bigint[])`,
    [ids],
  );
  return new Map(
    rows.map((r) => [
      Number(r.id),
      {
        playerId: Number(r.id),
        name: r.display_name_override ?? r.name,
        role: r.role,
        country: r.country,
        isOverseas: r.is_overseas,
        isCapped: r.is_capped,
        basePrice: r.base_price_lakh,
        auctionSet: r.auction_set,
        setCode: r.set_code,
      },
    ]),
  );
}

export interface FranchiseInfo {
  franchiseId: number;
  name: string;
  shortCode: string;
  primaryColour: string | null;
  secondaryColour: string | null;
}

/** The ten franchises in teams.csv order, with their colours. */
export async function franchises(db: SqlClient): Promise<FranchiseInfo[]> {
  const { rows } = await db.query<{
    id: number;
    team_name: string;
    short_code: string;
    primary_colour: string | null;
    secondary_colour: string | null;
  }>(
    'SELECT id, team_name, short_code, primary_colour, secondary_colour FROM catalog.franchises ORDER BY id',
  );
  return rows.map((r) => ({
    franchiseId: r.id,
    name: r.team_name,
    shortCode: r.short_code,
    primaryColour: r.primary_colour,
    secondaryColour: r.secondary_colour,
  }));
}

/** Every real name in the catalog (players, reserves, teams and countries), for the chat filter's allow-list. */
export async function catalogNames(db: SqlClient): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT name FROM catalog.players
     UNION SELECT display_name_override FROM catalog.players WHERE display_name_override IS NOT NULL
     UNION SELECT country FROM catalog.players
     UNION SELECT team_name FROM catalog.franchises`,
  );
  return rows.map((r) => r.name);
}
