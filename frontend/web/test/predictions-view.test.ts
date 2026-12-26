import type { Predictions } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { bestPredictors, latestClosed, openDays } from '../src/season/predictions-view';

const open = (matchNo: number, matchday: number): Predictions['open'][number] => ({
  matchNo,
  matchday,
  stage: 'LEAGUE',
  home: 1,
  away: 2,
  mine: null,
  onlyTeam: null,
});
const row = (rank: number, points: number) => ({
  ownerName: 'Asha',
  isMe: false,
  points,
  right: points,
  picked: 4,
  rank,
});

describe('the predictions card', () => {
  it('asks for the next matchday first and keeps the later ones apart', () => {
    const d = openDays([open(9, 3), open(5, 2), open(6, 2)]);
    expect([d.next?.matchday, d.next?.matches.map((m) => m.matchNo)]).toEqual([2, [5, 6]]);
    expect(d.later.map((x) => x.matchday)).toEqual([3]);
    expect(openDays([])).toEqual({ next: null, later: [] });
  });
  it('shows the picks of the latest matchday that started', () => {
    const closed = [1, 2].map((d) => ({
      matchNo: d,
      matchday: d,
      stage: 'LEAGUE' as const,
      home: 1,
      away: 2,
      mine: null,
      winner: 1,
      picks: [],
    }));
    expect(latestClosed(closed).map((m) => m.matchNo)).toEqual([2]);
    expect(latestClosed([])).toEqual([]);
  });
  it('names every shared best predictor, and nobody without a point', () => {
    expect(bestPredictors([row(1, 3), row(1, 3), row(3, 1)])).toHaveLength(2);
    expect(bestPredictors([row(1, 0)])).toEqual([]);
  });
});
