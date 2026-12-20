// The history page's logic (P3-02; docs/adr/0038): how each player came, and the lot filter.
import { describe, expect, it } from 'vitest';
import {
  filterLots,
  PLAYER_SORTS,
  SOURCE_WORDS,
  sortPlayers,
  sourceWords,
} from '../src/history/view';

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
      'TRADE',
    ]);
    expect(sourceWords('RETAINED')).toBe('Kept');
    expect(sourceWords('TRADE')).toBe('Trade');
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

// The players list (P5-03; docs/adr/0051): search by name, sort by a total, ties by name.
describe('the players list', () => {
  const row = (name: string, runs: number, wickets: number) => ({
    name,
    runs,
    wickets,
    sixes: 0,
    mvpTenths: 0,
    matches: 1,
  });
  // Real names from data/input/players.csv.
  const list = [
    row('Karun Nair', 120, 0),
    row('Devon Conway', 300, 0),
    row('Mayank Agarwal', 120, 1),
    row('Shimron Hetmyer', 80, 0),
  ];
  it('sorts highest first, ties by name', () => {
    expect(sortPlayers(list, 'runs', '').map((p) => p.name)).toEqual([
      'Devon Conway',
      'Karun Nair',
      'Mayank Agarwal',
      'Shimron Hetmyer',
    ]);
    expect(sortPlayers(list, 'wickets', '')[0]?.name).toBe('Mayank Agarwal');
  });
  it('searches names ignoring case, accents and spaces around', () => {
    expect(sortPlayers(list, 'runs', '  nAIR ').map((p) => p.name)).toEqual(['Karun Nair']);
    expect(sortPlayers([row('Sineth Jayawardena', 1, 0)], 'runs', 'Sinéth')).toHaveLength(1);
    expect(sortPlayers(list, 'runs', 'nobody')).toEqual([]);
  });
  it('never changes the list it is given', () => {
    const copy = [...list];
    sortPlayers(list, 'runs', '');
    expect(list).toEqual(copy);
  });
  it('offers the sorts the owner chose', () => {
    expect(Object.keys(PLAYER_SORTS)).toEqual(['runs', 'wickets', 'sixes', 'mvpTenths', 'matches']);
  });
});
