// The history page's pure logic (P3-02; docs/adr/0038), tested without a browser.
export const SOURCE_WORDS = {
  AUCTION: 'Auction',
  ACCELERATED: 'Accelerated round',
  RTM: 'Right to match',
  RETAINED: 'Kept',
  FILL: 'Squad fill',
  TRADE: 'Trade',
} as const;
export const sourceWords = (s: keyof typeof SOURCE_WORDS) => SOURCE_WORDS[s];

export interface LotFilter {
  /** One franchise's purchases, or every lot. */
  team: number | null;
  show: 'ALL' | 'SOLD' | 'UNSOLD' | 'RTM';
}

export function filterLots<T extends { status: string; franchiseId: number | null; rtm: boolean }>(
  lots: readonly T[],
  f: LotFilter,
): T[] {
  return lots.filter(
    (l) =>
      (f.team === null || l.franchiseId === f.team) &&
      (f.show === 'ALL' ||
        (f.show === 'SOLD' && l.status === 'SOLD') ||
        (f.show === 'UNSOLD' && l.status === 'UNSOLD') ||
        (f.show === 'RTM' && l.rtm)),
  );
}

/** How the players list can be sorted (P5-03; docs/adr/0051). */
export const PLAYER_SORTS = {
  runs: 'Runs',
  wickets: 'Wickets',
  sixes: 'Sixes',
  mvpTenths: 'MVP points',
  matches: 'Matches',
} as const;
export type PlayerSort = keyof typeof PLAYER_SORTS;

/** Letters only, without accents, in lower case: "Bumrah" matches "bumrah", "Rashid" "rashid". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The players list as shown: names containing the search (accents and case ignored), highest
 * first by the chosen total, then by name, so the order never depends on the server's order.
 */
export function sortPlayers<T extends { name: string } & Record<PlayerSort, number>>(
  players: readonly T[],
  by: PlayerSort,
  search: string,
): T[] {
  const q = fold(search.trim());
  return players
    .filter((p) => q === '' || fold(p.name).includes(q))
    .sort((a, b) => b[by] - a[by] || a.name.localeCompare(b.name));
}
