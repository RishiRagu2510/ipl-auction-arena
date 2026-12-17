// The rating model. Its real strengths are set with the role starting ratings (P0-06, owner
// approval); these tests pass their own strengths to show the mechanics.
import { describe, expect, it } from 'vitest';
import {
  adjustedWeight,
  NEUTRAL_MODEL,
  type RatingModel,
  simulateMatch,
  type TeamSheet,
} from '../src/index';
import { RATES, realTeams } from './real-data';

const TEST_MODEL: RatingModel = { boundary: 10, wicket: 10, dot: 5 };

describe('adjustedWeight', () => {
  it('leaves every weight alone with the neutral model or an even contest', () => {
    for (const key of ['bat_0', 'bat_1', 'bat_4', 'bat_6', 'wicket', 'byes_1']) {
      expect(adjustedWeight(key, 1000, 90, 10, NEUTRAL_MODEL)).toBe(1000);
      expect(adjustedWeight(key, 1000, 50, 50, TEST_MODEL)).toBe(1000);
    }
  });

  it('a better batter hits more boundaries, gets out less and plays fewer dots', () => {
    expect(adjustedWeight('bat_4', 1000, 60, 50, TEST_MODEL)).toBe(1100);
    expect(adjustedWeight('wicket', 1000, 60, 50, TEST_MODEL)).toBe(900);
    expect(adjustedWeight('bat_0', 1000, 60, 50, TEST_MODEL)).toBe(950);
    expect(adjustedWeight('bat_1', 1000, 60, 50, TEST_MODEL)).toBe(1000);
  });

  it('never drops a possible outcome below 10% of its base, or to zero', () => {
    expect(adjustedWeight('wicket', 1000, 99, 0, TEST_MODEL)).toBe(100);
    expect(adjustedWeight('wicket', 3, 99, 0, TEST_MODEL)).toBe(1);
    expect(adjustedWeight('wicket', 0, 0, 99, TEST_MODEL)).toBe(0);
  });
});

describe('ratings change results', () => {
  const [home, away] = realTeams();
  const rated = (t: TeamSheet, bat: number, bowl: number): TeamSheet => ({
    ...t,
    battingOrder: t.battingOrder.map((p) => ({ ...p, bat, bowl })),
  });
  const avgFirstInnings = (h: TeamSheet, a: TeamSheet) => {
    let total = 0;
    let n = 0;
    for (let seed = 0; seed < 600; seed++) {
      const m = simulateMatch({ seed, home: h, away: a, rates: RATES, model: TEST_MODEL });
      for (const inn of m.innings)
        if (inn.franchiseId === h.franchiseId) {
          total += inn.runs;
          n++;
        }
    }
    return total / n;
  };

  it('strong batters against weak bowlers score more than an even contest', () => {
    const even = avgFirstInnings(home, away);
    const strong = avgFirstInnings(rated(home, 75, 50), rated(away, 50, 25));
    expect(strong).toBeGreaterThan(even + 20);
  });

  it('the stronger side wins more often', () => {
    let wins = 0;
    for (let seed = 0; seed < 600; seed++) {
      const m = simulateMatch({
        seed,
        home: rated(home, 65, 65),
        away: rated(away, 35, 35),
        rates: RATES,
        model: TEST_MODEL,
      });
      if (
        m.result.kind === 'WIN'
          ? m.result.winner === home.franchiseId
          : m.result.superOverWinner === home.franchiseId
      )
        wins++;
    }
    expect(wins / 600).toBeGreaterThan(0.75);
  });
});
