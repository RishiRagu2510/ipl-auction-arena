// The history page's logic (P3-02; docs/adr/0038): how each player came, and the lot filter.
import { describe, expect, it } from 'vitest';
import { filterLots, SOURCE_WORDS, sourceWords } from '../src/history/view';

const lot = (
  lotNo: number,
  status: 'SOLD' | 'UNSOLD' | 'PENDING',
  franchiseId: number | null,
  rtm = false,
) => ({
  lotNo,
  status,
  franchiseId,
  rtm,
  name: `Player ${lotNo}`,
});

describe('sourceWords', () => {
  it('names every way a player joins a squad', () => {
    expect(Object.keys(SOURCE_WORDS).sort()).toEqual([
      'ACCELERATED',
      'AUCTION',
      'FILL',
      'RETAINED',
      'RTM',
    ]);
    expect(sourceWords('RETAINED')).toBe('Kept');
    expect(sourceWords('RTM')).toBe('Right to match');
  });
});

describe('filterLots', () => {
  const lots = [
    lot(1, 'SOLD', 3),
    lot(2, 'UNSOLD', null),
    lot(3, 'SOLD', 2, true),
    lot(4, 'PENDING', null),
  ];
  it('all, sold only, one team, RTM only', () => {
    expect(filterLots(lots, { team: null, show: 'ALL' }).map((l) => l.lotNo)).toEqual([1, 2, 3, 4]);
    expect(filterLots(lots, { team: null, show: 'SOLD' }).map((l) => l.lotNo)).toEqual([1, 3]);
    expect(filterLots(lots, { team: 2, show: 'ALL' }).map((l) => l.lotNo)).toEqual([3]);
    expect(filterLots(lots, { team: null, show: 'UNSOLD' }).map((l) => l.lotNo)).toEqual([2]);
    expect(filterLots(lots, { team: null, show: 'RTM' }).map((l) => l.lotNo)).toEqual([3]);
  });
});
