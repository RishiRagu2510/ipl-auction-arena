// The Arena record as the lot screen shows it (README "What the lot screen shows"; P5-02): worked
// out from whole-number counts, with a dash whenever the divisor is zero (never NaN or Infinity).
import type { Role, StatLine } from '@arena/contracts';

export const DASH = '–';
const ratio = (a: number, b: number, digits: number) => (b > 0 ? (a / b).toFixed(digits) : DASH);

/** Batting average: runs per dismissal. */
export const battingAverage = (s: StatLine) => ratio(s.runs, s.batInnings - s.notOuts, 2);
/** Strike rate: runs per 100 balls. */
export const strikeRate = (s: StatLine) => ratio(100 * s.runs, s.ballsFaced, 2);
/** Economy: runs conceded per over. */
export const economy = (s: StatLine) => ratio(6 * s.runsConceded, s.ballsBowled, 2);
/** Bowling average: runs per wicket. */
export const bowlingAverage = (s: StatLine) => ratio(s.runsConceded, s.wickets, 2);
/** Overs as cricket writes them: 15.3 is 15 overs and 3 balls. */
export const oversOf = (balls: number) =>
  `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ''}`;
export const highest = (s: StatLine) =>
  s.batInnings > 0 ? `${s.highestScore}${s.highestNotOut ? '*' : ''}` : DASH;
export const best = (s: StatLine) => (s.bowlInnings > 0 ? `${s.bestWickets}/${s.bestRuns}` : DASH);
export const mvpPoints = (s: StatLine) => (s.mvpTenths / 10).toFixed(1);

/** A player shows the parts that apply to his role (README): all-rounders both. */
export const showsBatting = (role: Role) => role !== 'PACE' && role !== 'SPIN';
export const showsBowling = (role: Role) => role === 'PACE' || role === 'SPIN' || role === 'AR';

/** The figures for one line, as label and value pairs. */
export function battingFigures(s: StatLine): Array<[string, string]> {
  return [
    ['Matches', String(s.matches)],
    ['Runs', String(s.runs)],
    ['Average', battingAverage(s)],
    ['Strike rate', strikeRate(s)],
    ['Highest', highest(s)],
    ['4s', String(s.fours)],
    ['6s', String(s.sixes)],
    ['50s', String(s.fifties)],
    ['100s', String(s.hundreds)],
  ];
}
export function bowlingFigures(s: StatLine): Array<[string, string]> {
  return [
    ['Matches', String(s.matches)],
    ['Overs', oversOf(s.ballsBowled)],
    ['Wickets', String(s.wickets)],
    ['Economy', economy(s)],
    ['Average', bowlingAverage(s)],
    ['Best', best(s)],
    ['4w', String(s.fourWickets)],
    ['5w', String(s.fiveWickets)],
    ['Maidens', String(s.maidens)],
  ];
}
