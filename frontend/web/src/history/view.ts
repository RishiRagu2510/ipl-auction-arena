// The history page's pure logic (P3-02; docs/adr/0038), tested without a browser.
export const SOURCE_WORDS = {
  AUCTION: 'Auction',
  ACCELERATED: 'Accelerated round',
  RTM: 'Right to match',
  RETAINED: 'Kept',
  FILL: 'Squad fill',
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
