// The room's players list (owner request, 20 December 2026): tabs, filters and set groups.
import type { AuctionPlayersResponse } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { type Filter, playersFor, tabOf } from '../src/auction/players-list';

type Entry = AuctionPlayersResponse['players'][number];
const entry = (
  lotNo: number,
  name: string,
  set: number,
  status: Entry['status'],
  more: Partial<Entry['player']> & { round?: 1 | 2 } = {},
): Entry => ({
  lotNo,
  round: more.round ?? 1,
  status,
  player: {
    playerId: lotNo,
    name,
    role: more.role ?? 'BAT',
    country: more.isOverseas ? 'Australia' : 'India',
    isOverseas: more.isOverseas ?? false,
    isCapped: true,
    basePrice: 200,
    auctionSet: set,
    setCode: `BA${set}`,
  },
  franchiseId: status === 'SOLD' ? 3 : null,
  price: status === 'SOLD' ? 500 : null,
  rtm: false,
});
const all: Filter = { query: '', role: 'ALL', overseasOnly: false };

const players = [
  entry(1, 'Rinku Singh', 1, 'SOLD'),
  entry(2, 'Devon Conway', 1, 'UNSOLD', { isOverseas: true }),
  entry(3, 'Shubman Gill', 1, 'ON_BLOCK'),
  entry(4, 'Rishabh Pant', 3, 'UPCOMING', { role: 'WK' }),
  entry(5, 'Travis Head', 1, 'UPCOMING', { isOverseas: true }),
  entry(6, 'Glenn Phillips', 2, 'UPCOMING', { isOverseas: true, role: 'AR' }),
];

describe('the players list', () => {
  it('puts the player on the block with the upcoming ones', () => {
    expect(players.map(tabOf)).toEqual([
      'SOLD',
      'UNSOLD',
      'UPCOMING',
      'UPCOMING',
      'UPCOMING',
      'UPCOMING',
    ]);
  });

  it('upcoming: in the exact lot order, grouped by set', () => {
    const groups = playersFor(players, 'UPCOMING', all);
    expect(groups.map((g) => [g.set, g.players.map((p) => p.player.name)])).toEqual([
      [1, ['Shubman Gill']],
      [3, ['Rishabh Pant']],
      [1, ['Travis Head']],
      [2, ['Glenn Phillips']],
    ]);
  });

  it('sold and unsold tabs hold only their players', () => {
    expect(playersFor(players, 'SOLD', all)[0]?.players.map((p) => p.player.name)).toEqual([
      'Rinku Singh',
    ]);
    expect(playersFor(players, 'UNSOLD', all)[0]?.players.map((p) => p.player.name)).toEqual([
      'Devon Conway',
    ]);
  });

  it('search by part of a name, any case; filter by role and overseas', () => {
    const names = (f: Partial<Filter>, tab: 'UPCOMING' | 'SOLD' | 'UNSOLD' = 'UPCOMING') =>
      playersFor(players, tab, { ...all, ...f }).flatMap((g) =>
        g.players.map((p) => p.player.name),
      );
    expect(names({ query: '  pAnT ' })).toEqual(['Rishabh Pant']);
    expect(names({ role: 'WK' })).toEqual(['Rishabh Pant']);
    expect(names({ overseasOnly: true })).toEqual(['Travis Head', 'Glenn Phillips']);
    expect(names({ overseasOnly: true, role: 'AR' })).toEqual(['Glenn Phillips']);
    expect(names({ query: 'nobody' })).toEqual([]);
  });

  it('the accelerated round is a group of its own after the sets', () => {
    const list = [entry(1, 'A', 2, 'UPCOMING'), entry(9, 'B', 1, 'UPCOMING', { round: 2 })];
    expect(playersFor(list, 'UPCOMING', all).map((g) => g.set)).toEqual([2, 0]);
  });
});
