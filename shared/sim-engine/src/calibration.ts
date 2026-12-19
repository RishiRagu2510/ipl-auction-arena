// The simulator's calibration table (README "Ratings after each season"; ROADMAP P5-04;
// docs/adr/0052): for every rating 0 to 99, what the engine gives on a fair ball against a
// league-average (50) opponent, averaged over the phases by their overs. The rating update turns a
// player's output, relative to the league average, into the rating that would give it here.
import { APPROVED_MODEL, adjustedWeight, type RatingModel } from './model';
import { type BaseRates, phaseTables } from './rates';

/** Wicket kinds credited to the bowler (a run out is not his). */
const BOWLER_KINDS = new Set([
  'bowled',
  'caught',
  'caught and bowled',
  'lbw',
  'stumped',
  'hit wicket',
]);

export interface CalibrationRow {
  rating: number;
  /** Batting at this rating against a 50 bowler: runs off the bat and chance of a dismissal per fair ball. */
  batRuns: number;
  batOut: number;
  /** Bowling at this rating against a 50 batter: runs off the bat and chance of a credited wicket per fair ball. */
  bowlRuns: number;
  bowlWicket: number;
}

export function calibrationTable(
  rates: BaseRates,
  model: RatingModel = APPROVED_MODEL,
): CalibrationRow[] {
  const tables = phaseTables(rates);
  const phases = rates.phases.map((p) => ({
    table: tables[p.name],
    overs: p.last_over - p.first_over + 1,
  }));
  const totalOvers = phases.reduce((s, p) => s + p.overs, 0);
  const perBall = (bat: number, bowl: number) => {
    let runs = 0;
    let out = 0;
    let credited = 0;
    for (const { table: t, overs } of phases) {
      let total = 0;
      let r = 0;
      let w = 0;
      for (const o of t.legalOutcomes) {
        const x = adjustedWeight(o.value, o.weight, bat, bowl, model);
        total += x;
        if (o.value === 'wicket') w += x;
        else if (o.value.startsWith('bat_')) r += x * Number(o.value.slice(4));
      }
      const kinds = t.dismissals.reduce((s, d) => s + d.weight, 0);
      const share =
        t.dismissals.filter((d) => BOWLER_KINDS.has(d.value)).reduce((s, d) => s + d.weight, 0) /
        kinds;
      runs += (overs * r) / total;
      out += (overs * w) / total;
      credited += (overs * w * share) / total;
    }
    return { runs: runs / totalOvers, out: out / totalOvers, credited: credited / totalOvers };
  };
  return Array.from({ length: 100 }, (_, rating) => {
    const bat = perBall(rating, 50);
    const bowl = perBall(50, rating);
    return {
      rating,
      batRuns: bat.runs,
      batOut: bat.out,
      bowlRuns: bowl.runs,
      bowlWicket: bowl.credited,
    };
  });
}
