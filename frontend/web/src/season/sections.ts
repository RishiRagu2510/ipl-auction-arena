// Which tabs the room has outside the auction (docs/adr/0076). Tested in test/sections.test.ts.
export type RoomSection =
  'MAIN' | 'BEST' | 'RESULTS' | 'PREDICT' | 'TABLE' | 'STATS' | 'QUICK' | 'CHAT';
export interface SectionTab {
  id: RoomSection;
  label: string;
}

/** What the phase is about comes first and opens by itself. */
const MAIN: Record<string, string> = {
  RETENTION: 'Retention',
  TRADES: 'Trades',
  LEAGUE_STAGE: 'Matches',
  PLAYOFFS: 'Matches',
  COMPLETE: 'Matches',
  ARCHIVED: 'Awards',
};

/** None before the first auction (a short page) or during one (it has its own layout). */
export function sectionTabs(phase: string | undefined, lotOpen: boolean): SectionTab[] {
  const main = phase && !lotOpen ? MAIN[phase] : undefined;
  if (!main) return [];
  const matches = main === 'Matches';
  return [
    { id: 'MAIN', label: main },
    ...(main === 'Awards' ? [{ id: 'BEST' as const, label: 'Best XI' }] : []),
    ...(matches ? [{ id: 'RESULTS' as const, label: 'Results' }] : []),
    ...(matches || main === 'Awards'
      ? [
          { id: 'PREDICT' as const, label: 'Predictions' },
          { id: 'TABLE' as const, label: 'Table' },
          { id: 'STATS' as const, label: 'Stats' },
        ]
      : []),
    { id: 'QUICK', label: 'Quick match' },
    { id: 'CHAT', label: 'Chat' },
  ];
}
