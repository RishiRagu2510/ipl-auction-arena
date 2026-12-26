import { describe, expect, it } from 'vitest';
import { predictionTable } from '../src/index';

describe('predictionTable (docs/adr/0074)', () => {
  const results = [
    { matchNo: 1, stage: 'LEAGUE' as const, winner: 6 },
    { matchNo: 2, stage: 'LEAGUE' as const, winner: null },
    { matchNo: 21, stage: 'Q1' as const, winner: 2 },
  ];
  it('gives 1 point in the league stage and 2 in the playoffs; no winner counts for nobody', () => {
    const rows = predictionTable(
      [
        { userId: 'a', matchNo: 1, pick: 6 },
        { userId: 'a', matchNo: 2, pick: 3 },
        { userId: 'a', matchNo: 21, pick: 6 },
        { userId: 'b', matchNo: 1, pick: 2 },
        { userId: 'b', matchNo: 21, pick: 2 },
      ],
      results,
    );
    expect(rows).toEqual([
      { userId: 'b', points: 2, right: 1, picked: 2, rank: 1 },
      { userId: 'a', points: 1, right: 1, picked: 2, rank: 2 },
    ]);
  });
  it('shares a place on equal points, and lists someone before a result', () => {
    const rows = predictionTable(
      [
        { userId: 'a', matchNo: 1, pick: 6 },
        { userId: 'b', matchNo: 1, pick: 6 },
        { userId: 'c', matchNo: 22, pick: 1 },
      ],
      results,
    );
    expect(rows.map((r) => [r.userId, r.points, r.picked, r.rank])).toEqual([
      ['a', 1, 1, 1],
      ['b', 1, 1, 1],
      ['c', 0, 0, 3],
    ]);
    expect(predictionTable([], results)).toEqual([]);
  });
});
