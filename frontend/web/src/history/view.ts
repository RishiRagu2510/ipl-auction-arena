// The history page's pure logic (P3-02; docs/adr/0038), tested without a browser.
import type { MatchSummary, SeasonHistoryResponse } from '@arena/contracts';
import { resultDays } from '../season/lineup';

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

/** Every matchday of a season in order: the league stage's, then the playoffs played. */
export function seasonDays(
  fixtures: SeasonHistoryResponse['fixtures'],
  results: readonly MatchSummary[],
): { day: number; short: string; title: string }[] {
  const played = new Map(resultDays(results).map((d) => [d.day, d]));
  return [...new Set([...fixtures.map((f) => f.matchday), ...played.keys()])]
    .sort((a, b) => a - b)
    .map((day) => played.get(day) ?? { day, short: `Day ${day}`, title: `Matchday ${day}` });
}

/** The teams with no match on a league-stage day: one in each table of five. */
export function resting(
  { tables, fixtures }: Pick<SeasonHistoryResponse, 'tables' | 'fixtures'>,
  day: number,
): number[] {
  const today = fixtures.filter((f) => f.matchday === day);
  if (!tables || !today.length) return [];
  const playing = new Set(today.flatMap((f) => [f.home, f.away]));
  return [...tables.A, ...tables.B].filter((id) => !playing.has(id));
}

export type HistoryTab =
  'AWARDS' | 'BEST' | 'TABLE' | 'STATS' | 'MATCHES' | 'SQUADS' | 'RETENTIONS' | 'AUCTION';

/** A season's tabs, only those with something in them, and the one it opens on. */
export function historyTabs(s: {
  seasonNo: number;
  /** The awards are given. */
  over: boolean;
  /** A match has been played. */
  started: boolean;
}): { tabs: { id: HistoryTab; label: string }[]; first: HistoryTab } {
  return {
    tabs: [
      ...(s.over
        ? [
            { id: 'AWARDS' as const, label: 'Awards' },
            { id: 'BEST' as const, label: 'Best XI' },
          ]
        : []),
      ...(s.started
        ? [
            { id: 'TABLE' as const, label: 'Table' },
            { id: 'STATS' as const, label: 'Stats' },
          ]
        : []),
      { id: 'MATCHES', label: 'Matches' },
      { id: 'SQUADS', label: 'Squads' },
      ...(s.seasonNo > 1 ? [{ id: 'RETENTIONS' as const, label: 'Retentions' }] : []),
      { id: 'AUCTION', label: 'Auction' },
    ],
    first: s.over ? 'AWARDS' : 'MATCHES',
  };
}
