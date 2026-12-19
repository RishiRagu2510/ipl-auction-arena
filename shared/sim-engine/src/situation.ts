// Game situation (ROADMAP P4-02; docs/adr/0042): how the state of an innings moves a batting
// side's intent, and how intent moves a fair ball's weights. All integer maths.
//   - Protect: with wickets down and many balls left, batters take fewer risks (fewer boundaries,
//     fewer wickets, more dots). This is what keeps the tail from being bowled out with overs left.
//   - Accelerate: late in an innings with wickets in hand, they take more.
//   - Chase: the further the required rate is above par, the more risk; below par, less.
// The base rates are the average over every situation, so these shift the spread of results
// (how often a side is all out, how chases go) while the calibration keeps the averages.

export interface SituationModel {
  /** Wickets down from which a side starts protecting. */
  protectFrom: number;
  /** Intent (per mille) taken off per wicket beyond protectFrom, at a full 120 balls left. */
  protect: number;
  /** Wickets in hand above which a side accelerates late. */
  accelerateFrom: number;
  /** Intent added per wicket in hand above accelerateFrom, in the last 36 balls. */
  accelerate: number;
  /** Intent per run per over that the required rate is above par (second innings). */
  chase: number;
  /** Par required rate, in tenths of a run per over (95 = 9.5). */
  par: number;
  /** How 1000 of intent moves weights: boundaries, wickets and dots, in per mille. */
  boundary: number;
  wicket: number;
  dot: number;
}

/** No game situation: every ball is played at the base rates (the v0 engine). */
export const NO_SITUATION: SituationModel = Object.freeze({
  protectFrom: 10,
  protect: 0,
  accelerateFrom: 10,
  accelerate: 0,
  chase: 0,
  par: 95,
  boundary: 0,
  wicket: 0,
  dot: 0,
});

/**
 * The calibrated settings (docs/adr/0042; approved by the owner, P4-02). Against the real 2023-2026
 * totals over 5,000 held-out matches of 2027-pool XIs with Impact substitutes: first innings 187.0
 * runs and 6.32 wickets (real 189.7 and 6.32), all out 8.0% (real 7.7%); second innings all out
 * 13.4% (real 15.1%). Without them (v0): 13.8% and 11.3%.
 */
export const GAME_SITUATION: SituationModel = Object.freeze({
  protectFrom: 4,
  protect: 500,
  accelerateFrom: 3,
  accelerate: 120,
  chase: 40,
  par: 95,
  boundary: 800,
  wicket: 1000,
  dot: 500,
});

export interface InningsState {
  /** Wickets down. */
  wickets: number;
  /** Fair balls bowled. */
  legal: number;
  /** Fair balls in the innings (120, or 6 in a Super Over). */
  length: number;
  /** Runs still needed (second innings), or null. */
  need: number | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The batting side's intent in per mille: negative protects, positive attacks. */
export function intent(s: InningsState, m: SituationModel): number {
  const left = s.length - s.legal;
  let i = 0;
  // Protect: scaled by how much of a full innings is left.
  i -= Math.floor((m.protect * Math.max(0, s.wickets - m.protectFrom) * left) / 120);
  // Accelerate: over the last 36 balls, with wickets in hand.
  const late = clamp(s.legal - (s.length - 36), 0, 36);
  i += Math.floor((m.accelerate * Math.max(0, 10 - s.wickets - m.accelerateFrom) * late) / 36);
  // Chase: required rate against par.
  if (s.need !== null && left > 0) {
    const rrr10 = Math.floor((s.need * 60) / left);
    i += Math.floor((m.chase * clamp(rrr10 - m.par, -60, 120)) / 10);
  }
  return clamp(i, -900, 900);
}

const scale = (w: number, perMille: number) =>
  Math.floor((w * Math.max(100, 1000 + perMille)) / 1000);

/** A fair ball's weight under this intent. */
export function situationWeight(key: string, w: number, i: number, m: SituationModel): number {
  if (w === 0 || i === 0) return w;
  let out = w;
  if (key === 'bat_4' || key === 'bat_6') out = scale(w, Math.floor((i * m.boundary) / 1000));
  else if (key === 'wicket') out = scale(w, Math.floor((i * m.wicket) / 1000));
  else if (key === 'bat_0') out = scale(w, -Math.floor((i * m.dot) / 1000));
  return Math.max(1, out);
}
