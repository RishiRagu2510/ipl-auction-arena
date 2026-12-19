// The Arena record on the lot screen (P5-02): averages, strike rate and economy from whole-number
// counts, a dash whenever the divisor is zero, the parts each role shows.
import type { StatLine } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  battingAverage,
  best,
  bowlingAverage,
  DASH,
  economy,
  highest,
  mvpPoints,
  oversOf,
  showsBatting,
  showsBowling,
  strikeRate,
} from '../src/auction/arena';

const line = (over: Partial<StatLine>): StatLine => ({
  matches: 0,
  batInnings: 0,
  notOuts: 0,
  runs: 0,
  ballsFaced: 0,
  highestScore: 0,
  highestNotOut: false,
  fours: 0,
  sixes: 0,
  fifties: 0,
  hundreds: 0,
  bowlInnings: 0,
  ballsBowled: 0,
  runsConceded: 0,
  wickets: 0,
  maidens: 0,
  bestWickets: 0,
  bestRuns: 0,
  fourWickets: 0,
  fiveWickets: 0,
  mvpTenths: 0,
  ...over,
});

describe('Arena figures', () => {
  it('batting: average per dismissal, strike rate, highest with a star when not out', () => {
    const s = line({
      matches: 8,
      batInnings: 8,
      notOuts: 2,
      runs: 312,
      ballsFaced: 208,
      highestScore: 88,
      highestNotOut: true,
    });
    expect([battingAverage(s), strikeRate(s), highest(s)]).toEqual(['52.00', '150.00', '88*']);
  });
  it('bowling: overs, economy, average, best figures', () => {
    const s = line({
      bowlInnings: 8,
      ballsBowled: 189,
      runsConceded: 250,
      wickets: 12,
      bestWickets: 4,
      bestRuns: 21,
    });
    expect([oversOf(s.ballsBowled), economy(s), bowlingAverage(s), best(s)]).toEqual([
      '31.3',
      '7.94',
      '20.83',
      '4/21',
    ]);
  });
  it('a dash, never NaN or Infinity, when a divisor is zero', () => {
    const s = line({ matches: 3, batInnings: 2, notOuts: 2, runs: 30 });
    for (const v of [
      battingAverage(s),
      strikeRate(line({})),
      economy(s),
      bowlingAverage(s),
      best(s),
      highest(line({})),
    ])
      expect(v).toBe(DASH);
    expect(mvpPoints(line({ mvpTenths: 685 }))).toBe('68.5');
  });
  it('each role shows its parts: batters and keepers bat, bowlers bowl, all-rounders both', () => {
    expect([showsBatting('BAT'), showsBowling('BAT')]).toEqual([true, false]);
    expect([showsBatting('WK'), showsBowling('WK')]).toEqual([true, false]);
    expect([showsBatting('PACE'), showsBowling('SPIN')]).toEqual([false, true]);
    expect([showsBatting('AR'), showsBowling('AR')]).toEqual([true, true]);
  });
});
