import { describe, expect, it } from 'vitest';
import { teamOfSeason } from '../src/index';
import type { SeasonPlayer } from '../src/team-of-season';

// Whole numbers standing for players: only the choosing is tested here.
const p = (
  playerId: number,
  role: SeasonPlayer['role'],
  wickets: number,
  isOverseas = false,
): SeasonPlayer => ({
  playerId,
  role,
  isOverseas,
  franchiseId: 1,
  innings: 1,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  ballsBowled: 0,
  runsConceded: 0,
  wickets,
  dots: 0,
});
const side = [
  ...[1, 2, 3, 4, 5].map((i) => p(i, 'BAT', 10 - i)),
  ...[11, 12].map((i) => p(i, 'WK', 20 - i)),
  ...[21, 22, 23].map((i) => p(i, 'AR', 30 - i)),
  ...[31, 32, 33].map((i) => p(i, 'PACE', 40 - i)),
  ...[41, 42].map((i) => p(i, 'SPIN', 50 - i)),
];
const ids = (l: SeasonPlayer[]) => l.map((x) => x.playerId).sort((a, b) => a - b);

describe('teamOfSeason (docs/adr/0075)', () => {
  it('picks the best 4 batters, keeper, 2 all-rounders and 4 bowlers', () => {
    expect(ids(teamOfSeason(side))).toEqual([1, 2, 3, 4, 11, 21, 22, 31, 32, 41, 42]);
  });
  it('fields at most 4 overseas, and the 4 that make the best total', () => {
    const abroad = [
      p(101, 'BAT', 30, true),
      p(102, 'BAT', 29, true),
      p(103, 'WK', 28, true),
      p(104, 'AR', 27, true),
      p(105, 'PACE', 40, true),
      p(106, 'SPIN', 10, true),
    ];
    const xi = teamOfSeason([...side, ...abroad]);
    expect(xi).toHaveLength(11);
    // 105, 101, 102 and 104 gain more over the player each displaces than 103 or 106.
    expect(ids(xi.filter((x) => x.isOverseas))).toEqual([101, 102, 104, 105]);
  });
  it('fills a gap when a kind of player is missing; empty before anyone has played', () => {
    const xi = teamOfSeason(side.filter((x) => x.role !== 'WK'));
    expect(xi).toHaveLength(11);
    expect(teamOfSeason([])).toEqual([]);
  });
});
