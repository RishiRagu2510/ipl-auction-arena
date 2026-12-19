// The rating update at the season rollover (README "Ratings after each season"; owner decision D3,
// 17 December 2026, as changed after the P5-04 simulation on 19 December 2026; ROADMAP P5-04 and
// P5-05; docs/adr/0052). A player's rating in a league is his role's starting value plus a league
// adjustment. After each season his batting and bowling, each compared with the players who share
// his starting value (their average standing for that value), give an implied rating through the
// simulator's calibration table. 20% of the old adjustment is given back, then the adjustment
// moves toward the implied rating by a weight that grows with the balls, at most 5 points a season
// and never beyond 15 from the start. Deterministic: the same season gives the same update on
// every run, in any order.
import type { PlayerStats } from './stats';

export interface RatingRules {
  /** The weight is balls / (balls + K). */
  kBat: number;
  kBowl: number;
  /** Below these, no change. */
  minBallsFaced: number;
  minBallsBowled: number;
  /** At most this many points a season. */
  maxStep: number;
  /** The adjustment stays within ± this. */
  maxAdjustment: number;
  /** Percentage of the old adjustment given back each season before the step. */
  pullPct: number;
  /**
   * What a player is compared with: the players who share his starting value, their average
   * standing for that value (ROLE, approved), or the whole league's average standing for 50
   * (LEAGUE, the first design, kept to reproduce the P5-04 report).
   */
  baseline: 'LEAGUE' | 'ROLE';
}

/** Approved by the owner on 19 December 2026 after the P5-04 simulation (docs/adr/0052). */
export const RATING_RULES: RatingRules = Object.freeze({
  kBat: 300,
  kBowl: 240,
  minBallsFaced: 30,
  minBallsBowled: 24,
  maxStep: 5,
  maxAdjustment: 15,
  pullPct: 20,
  baseline: 'ROLE',
});

/** One row of the simulator's calibration table (@arena/sim-engine calibrationTable). */
export interface CalibrationRow {
  rating: number;
  batRuns: number;
  batOut: number;
  bowlRuns: number;
  bowlWicket: number;
}

export interface SeasonAverages {
  runsPerBall: number;
  outsPerBall: number;
  concededPerBall: number;
  wicketsPerBall: number;
}

/** The league's averages for a season: every player's figures together. */
export function seasonAverages(stats: readonly PlayerStats[]): SeasonAverages {
  let faced = 0;
  let runs = 0;
  let outs = 0;
  let bowled = 0;
  let conceded = 0;
  let wickets = 0;
  for (const s of stats) {
    faced += s.ballsFaced;
    runs += s.runs;
    outs += s.batInnings - s.notOuts;
    bowled += s.ballsBowled;
    conceded += s.runsConceded;
    wickets += s.wickets;
  }
  return {
    runsPerBall: faced ? runs / faced : 0,
    outsPerBall: faced ? outs / faced : 0,
    concededPerBall: bowled ? conceded / bowled : 0,
    wicketsPerBall: bowled ? wickets / bowled : 0,
  };
}

const ratio = (x: number) => Math.min(20, Math.max(0.05, x));

/**
 * The rating whose output, relative to a 50's, is closest to his relative to the league (log
 * scale, runs and dismissals counted alike). No dismissal or wicket is never infinite: one
 * league-average one is added. Ties go to the lower rating.
 */
function nearest(
  table: readonly CalibrationRow[],
  runsRatio: number,
  outRatio: number,
  runsOf: (r: CalibrationRow) => number,
  outOf: (r: CalibrationRow) => number,
  ref: number,
): number {
  const mid = table[ref];
  if (table.length !== 100 || !mid)
    throw new RangeError('the calibration table needs ratings 0 to 99');
  const lr = Math.log(ratio(runsRatio));
  const lo = Math.log(ratio(outRatio));
  let best = 0;
  let bestErr = Number.POSITIVE_INFINITY;
  for (const row of table) {
    const err =
      (lr - Math.log(runsOf(row) / runsOf(mid))) ** 2 +
      (lo - Math.log(outOf(row) / outOf(mid))) ** 2;
    if (err < bestErr) {
      bestErr = err;
      best = row.rating;
    }
  }
  return best;
}

export function impliedBatting(
  table: readonly CalibrationRow[],
  s: PlayerStats,
  avg: SeasonAverages,
  /** The rating the average stands for: 50 for the league, the starting value for ROLE. */
  ref = 50,
): number {
  const outs = s.batInnings - s.notOuts;
  const outRate = (outs + 1) / (s.ballsFaced + 1 / avg.outsPerBall);
  return nearest(
    table,
    s.runs / s.ballsFaced / avg.runsPerBall,
    outRate / avg.outsPerBall,
    (r) => r.batRuns,
    (r) => r.batOut,
    ref,
  );
}

export function impliedBowling(
  table: readonly CalibrationRow[],
  s: PlayerStats,
  avg: SeasonAverages,
  ref = 50,
): number {
  const wicketRate = (s.wickets + 1) / (s.ballsBowled + 1 / avg.wicketsPerBall);
  return nearest(
    table,
    s.runsConceded / s.ballsBowled / avg.concededPerBall,
    wicketRate / avg.wicketsPerBall,
    (r) => r.bowlRuns,
    (r) => r.bowlWicket,
    ref,
  );
}

export interface RatingInput {
  playerId: number;
  /** His role's starting value. */
  start: { bat: number; bowl: number };
  /** His league adjustment before this season's update. */
  adjustment: { bat: number; bowl: number };
  /** His figures this season; null if he did not play. */
  stats: PlayerStats | null;
}

export interface RatingChange {
  playerId: number;
  /** The new league adjustments. */
  bat: number;
  bowl: number;
  /** The implied ratings used, or null when too few balls. */
  impliedBat: number | null;
  impliedBowl: number | null;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Rounds half away from zero, so a gain and a loss of the same size move alike. */
const roundSym = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

function step(
  start: number,
  old: number,
  implied: number,
  balls: number,
  k: number,
  rules: RatingRules,
): number {
  const kept = old - Math.trunc((old * rules.pullPct) / 100);
  const weight = balls / (balls + k);
  const move = clamp(roundSym(weight * (implied - start - kept)), -rules.maxStep, rules.maxStep);
  const lo = Math.max(-rules.maxAdjustment, -start);
  const hi = Math.min(rules.maxAdjustment, 99 - start);
  return clamp(kept + move, lo, hi);
}

export function updateRatings(
  players: readonly RatingInput[],
  table: readonly CalibrationRow[],
  averages: SeasonAverages,
  rules: RatingRules = RATING_RULES,
): RatingChange[] {
  // ROLE: the players who share a starting value are each other's baseline, and their average
  // this season stands for that starting value, so the scale stays anchored to the approved values.
  const groups = new Map<string, SeasonAverages>();
  if (rules.baseline === 'ROLE')
    for (const key of new Set(players.map((p) => `${p.start.bat}/${p.start.bowl}`)))
      groups.set(
        key,
        seasonAverages(
          players.flatMap((p) =>
            `${p.start.bat}/${p.start.bowl}` === key && p.stats ? [p.stats] : [],
          ),
        ),
      );
  return [...players]
    .sort((a, b) => a.playerId - b.playerId)
    .map((p) => {
      const s = p.stats;
      const g = groups.get(`${p.start.bat}/${p.start.bowl}`);
      const avg = g ?? averages;
      const bats = s !== null && s.ballsFaced >= rules.minBallsFaced && avg.runsPerBall > 0;
      const bowls = s !== null && s.ballsBowled >= rules.minBallsBowled && avg.concededPerBall > 0;
      const impliedBat = bats ? impliedBatting(table, s, avg, g ? p.start.bat : 50) : null;
      const impliedBowl = bowls ? impliedBowling(table, s, avg, g ? p.start.bowl : 50) : null;
      return {
        playerId: p.playerId,
        bat:
          impliedBat === null
            ? p.adjustment.bat
            : step(
                p.start.bat,
                p.adjustment.bat,
                impliedBat,
                s?.ballsFaced ?? 0,
                rules.kBat,
                rules,
              ),
        bowl:
          impliedBowl === null
            ? p.adjustment.bowl
            : step(
                p.start.bowl,
                p.adjustment.bowl,
                impliedBowl,
                s?.ballsBowled ?? 0,
                rules.kBowl,
                rules,
              ),
        impliedBat,
        impliedBowl,
      };
    });
}
