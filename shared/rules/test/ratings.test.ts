// The rating update at the season rollover (README "Ratings after each season"; ROADMAP P5-04 and
// P5-05; docs/adr/0052). The calibration table is the engine's, from the real base rates
// (test/fixtures/calibration.json, kept equal to the engine by a sim-engine test). Player ids are
// real (data/input/players.csv); the season figures are the cases each rule is about.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type CalibrationRow,
  emptyStats,
  impliedBatting,
  impliedBowling,
  type PlayerStats,
  RATING_RULES,
  type RatingInput,
  seasonAverages,
  updateRatings,
} from '../src/index';

const TABLE: CalibrationRow[] = JSON.parse(
  readFileSync(new URL('./fixtures/calibration.json', import.meta.url), 'utf8'),
);
const BAT = { bat: 53, bowl: 13 };
const PACE = { bat: 34, bowl: 55 };

const batting = (playerId: number, balls: number, runs: number, outs: number): PlayerStats => ({
  ...emptyStats(playerId, 1),
  matches: 14,
  batInnings: 14,
  notOuts: 14 - outs,
  ballsFaced: balls,
  runs,
});
const bowling = (
  playerId: number,
  balls: number,
  conceded: number,
  wickets: number,
): PlayerStats => ({
  ...emptyStats(playerId, 1),
  matches: 14,
  bowlInnings: 14,
  ballsBowled: balls,
  runsConceded: conceded,
  wickets,
});
/** A league whose average is exactly what a 50 batter gets against 50 bowlers. */
const mid = TABLE[50] as CalibrationRow;
const AVG = {
  runsPerBall: mid.batRuns,
  outsPerBall: mid.batOut,
  concededPerBall: mid.bowlRuns,
  wicketsPerBall: mid.bowlWicket,
};

describe('the implied rating', () => {
  it('a league-average season implies 50; better implies higher, worse lower', () => {
    const avg = impliedBatting(
      TABLE,
      batting(1, 1000, Math.round(1000 * mid.batRuns), Math.round(1000 * mid.batOut)),
      AVG,
    );
    expect(Math.abs(avg - 50)).toBeLessThanOrEqual(1);
    expect(impliedBatting(TABLE, batting(1, 300, 600, 8), AVG)).toBeGreaterThan(60);
    expect(impliedBatting(TABLE, batting(1, 300, 300, 30), AVG)).toBeLessThan(40);
    expect(impliedBowling(TABLE, bowling(2, 300, 300, 25), AVG)).toBeGreaterThan(60);
    expect(impliedBowling(TABLE, bowling(2, 300, 600, 5), AVG)).toBeLessThan(40);
  });
  it('a season without a dismissal or wicket counts as one league-average one, never infinite', () => {
    const r = impliedBatting(TABLE, batting(1, 40, 60, 0), AVG);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThanOrEqual(99);
    const w = impliedBowling(TABLE, bowling(2, 30, 45, 0), AVG);
    expect(w).toBeGreaterThanOrEqual(0);
  });
});

describe('the league averages', () => {
  it('are the season totals: runs per ball faced, dismissals per ball, conceded and wickets per ball bowled', () => {
    const a = seasonAverages([
      batting(1, 100, 150, 5),
      batting(3, 300, 390, 15),
      bowling(2, 240, 300, 12),
    ]);
    expect(a.runsPerBall).toBe(540 / 400);
    expect(a.outsPerBall).toBe(20 / 400);
    expect(a.concededPerBall).toBe(300 / 240);
    expect(a.wicketsPerBall).toBe(12 / 240);
  });
});

// The step's mechanics, shown against one fixed league average (the first design's baseline, no
// pull), so each case is about one rule.
const FIRST = { ...RATING_RULES, baseline: 'LEAGUE' as const, pullPct: 0 };
describe('the update', () => {
  const input = (
    playerId: number,
    start: { bat: number; bowl: number },
    stats: PlayerStats | null,
    adjustment = { bat: 0, bowl: 0 },
  ): RatingInput => ({ playerId, start, adjustment, stats });

  it('moves at most 5 points a season and stays within 15 of the start', () => {
    // Mayank Agarwal (1), a batter: a huge season moves him 5; already +13, only to +15.
    const [a] = updateRatings([input(1, BAT, batting(1, 2000, 5000, 5))], TABLE, AVG, FIRST);
    expect(a).toMatchObject({ playerId: 1, bat: 5, bowl: 0 });
    const [b] = updateRatings(
      [input(1, BAT, batting(1, 2000, 5000, 5), { bat: 13, bowl: 0 })],
      TABLE,
      AVG,
      FIRST,
    );
    expect(b?.bat).toBe(15);
    const [c] = updateRatings(
      [input(1, BAT, batting(1, 2000, 800, 200), { bat: -13, bowl: 0 })],
      TABLE,
      AVG,
      FIRST,
    );
    expect(c?.bat).toBe(-15);
  });
  it('weighs by balls / (balls + K): a small sample barely counts', () => {
    // Karun Nair (3): the same good scoring rate over 60 and over 600 balls.
    const [few] = updateRatings([input(3, BAT, batting(3, 60, 100, 2))], TABLE, AVG, FIRST);
    const [many] = updateRatings([input(3, BAT, batting(3, 600, 1000, 20))], TABLE, AVG, FIRST);
    const implied = few?.impliedBat ?? 0;
    expect(implied).toBeGreaterThan(53);
    expect(few?.bat).toBe(Math.round((60 / 360) * (implied - 53)));
    expect(few?.bat).toBeLessThan(many?.bat ?? 0);
  });
  it('leaves a player alone under 30 balls faced or 24 bowled, and with no matches', () => {
    const [a, b, c] = updateRatings(
      [
        input(1, BAT, batting(1, 29, 90, 0)),
        input(2, PACE, bowling(2, 23, 0, 5)),
        input(4, BAT, null, { bat: 3, bowl: -2 }),
      ],
      TABLE,
      AVG,
      FIRST,
    );
    expect(a).toMatchObject({ bat: 0, bowl: 0, impliedBat: null, impliedBowl: null });
    expect(b).toMatchObject({ bat: 0, bowl: 0 });
    expect(c).toMatchObject({ bat: 3, bowl: -2 });
  });
  it('updates bat from batting and bowl from bowling only', () => {
    // Devon Conway (2) only bowled here: his bat adjustment stays.
    const [a] = updateRatings(
      [input(2, PACE, bowling(2, 288, 230, 20), { bat: 4, bowl: 0 })],
      TABLE,
      AVG,
      FIRST,
    );
    expect(a?.bat).toBe(4);
    expect(a?.bowl).toBeGreaterThan(0);
  });
  it('a player playing exactly to his rating does not move', () => {
    const r = TABLE[53] as CalibrationRow;
    const [a] = updateRatings(
      [input(1, BAT, batting(1, 1000, Math.round(1000 * r.batRuns), Math.round(1000 * r.batOut)))],
      TABLE,
      AVG,
      FIRST,
    );
    expect(a?.bat).toBe(0);
  });
  it('keeps the rating between 0 and 99', () => {
    const [a] = updateRatings(
      [input(1, { bat: 97, bowl: 2 }, batting(1, 3000, 9000, 3))],
      TABLE,
      AVG,
      FIRST,
    );
    expect(97 + (a?.bat ?? 0)).toBeLessThanOrEqual(99);
  });
  it('is the same on every run and in every order', () => {
    const list = [input(1, BAT, batting(1, 200, 300, 9)), input(2, PACE, bowling(2, 240, 310, 11))];
    const one = updateRatings(list, TABLE, AVG, FIRST);
    expect(updateRatings([...list].reverse(), TABLE, AVG, FIRST)).toEqual(one);
    expect(one.map((x) => x.playerId)).toEqual([1, 2]);
  });
  it('has the approved limits (owner, 19 December 2026)', () => {
    expect(RATING_RULES).toEqual({
      kBat: 300,
      kBowl: 240,
      minBallsFaced: 30,
      minBallsBowled: 24,
      maxStep: 5,
      maxAdjustment: 15,
      pullPct: 20,
      baseline: 'ROLE',
    });
  });
});

describe('the approved baseline and pull (P5-04)', () => {
  const input = (
    playerId: number,
    start: { bat: number; bowl: number },
    stats: PlayerStats | null,
    adjustment = { bat: 0, bowl: 0 },
  ): RatingInput => ({ playerId, start, adjustment, stats });
  const ROLE = { ...RATING_RULES, pullPct: 0 };
  it('ROLE: players of a group who all play alike do not move, however the league plays', () => {
    const same = [1, 3, 4].map((id) => input(id, BAT, batting(id, 300, 450, 15)));
    // The league average here is far below them: under LEAGUE they would all rise.
    const low = { ...AVG, runsPerBall: 1.0 };
    expect(updateRatings(same, TABLE, low, FIRST).every((c) => c.bat > 0)).toBe(true);
    expect(updateRatings(same, TABLE, low, ROLE).map((c) => c.bat)).toEqual([0, 0, 0]);
  });
  it('ROLE: above the group moves up, below moves down, about equally', () => {
    const [a, b] = updateRatings(
      [input(1, PACE, bowling(1, 288, 300, 16)), input(2, PACE, bowling(2, 288, 420, 8))],
      TABLE,
      AVG,
      ROLE,
    );
    expect(a?.bowl).toBeGreaterThan(0);
    expect(b?.bowl).toBeLessThan(0);
    expect(Math.abs((a?.bowl ?? 0) + (b?.bowl ?? 0))).toBeLessThanOrEqual(1);
  });
  it('pull: a share of the old adjustment is given back before the step', () => {
    // Shimron Hetmyer (4), +10, plays a little below 63 over a short season: with a 20% pull he
    // starts the step from +8, so he ends lower than without it.
    const r = TABLE[60] as CalibrationRow;
    const season = batting(4, 120, Math.round(120 * r.batRuns), Math.round(120 * r.batOut));
    const one = (rules: typeof FIRST) =>
      updateRatings([input(4, BAT, season, { bat: 10, bowl: 0 })], TABLE, AVG, rules)[0];
    const plain = one(FIRST);
    const pulled = one({ ...FIRST, pullPct: 20 });
    const implied = plain?.impliedBat ?? 0;
    expect(plain?.bat).toBe(10 + Math.round((120 / 420) * (implied - 53 - 10)));
    expect(pulled?.bat).toBe(8 + Math.round((120 / 420) * (implied - 53 - 8)));
    expect(pulled?.bat ?? 0).toBeLessThan(plain?.bat ?? 0);
  });
  it('with the approved rules, a player who plays like his group drifts back toward his start', () => {
    // Mayank Agarwal (1) at +10 and Karun Nair (3) at 0 score exactly alike: both read as the
    // start (53); Mayank gives back 20% and steps down, Karun stays.
    const same = batting(1, 400, 600, 20);
    const [a, b] = updateRatings(
      [input(1, BAT, same, { bat: 10, bowl: 0 }), input(3, BAT, { ...same, playerId: 3 })],
      TABLE,
      AVG,
    );
    expect(a?.impliedBat).toBe(53);
    expect(a?.bat).toBe(8 + Math.round((400 / 700) * (53 - 53 - 8)));
    expect(b?.bat).toBe(0);
  });
});
