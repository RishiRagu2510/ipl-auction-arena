// How ratings shift a fair ball's outcome weights (docs/adr/0008). Ratings run 0 to 99 and 50 is
// league average. The edge is the batter's bat rating minus the bowler's bowl rating. Each factor
// is a whole number of parts per thousand per rating point of edge, so all maths is integer.

export interface RatingModel {
  /** Change to the weight of 4s and 6s, per mille per point of edge. */
  boundary: number;
  /** Change to the weight of a wicket, per mille per point of edge (more edge, fewer wickets). */
  wicket: number;
  /** Change to the weight of a dot ball, per mille per point of edge (more edge, fewer dots). */
  dot: number;
}

/** Every factor 0: every player plays at league average whatever the ratings. */
export const NEUTRAL_MODEL: RatingModel = Object.freeze({ boundary: 0, wicket: 0, dot: 0 });

/**
 * The approved model (owner, 17 Dec 2026; docs/adr/0010): fitted with the role starting values to
 * the real 2023-2026 evidence. Kept equal to data/out/role-ratings-v1.json by a test.
 */
export const APPROVED_MODEL: RatingModel = Object.freeze({ boundary: 27, wicket: 10, dot: 0 });

const MIN_FACTOR = 100; // a weight never falls below 10% of its base

const scale = (weight: number, perMille: number): number =>
  Math.floor((weight * Math.max(MIN_FACTOR, 1000 + perMille)) / 1000);

/** The weight of `key` for a batter and bowler with these ratings. */
export function adjustedWeight(
  key: string,
  weight: number,
  batRating: number,
  bowlRating: number,
  m: RatingModel,
): number {
  const edge = batRating - bowlRating;
  let w = weight;
  if (key === 'bat_4' || key === 'bat_6') w = scale(weight, m.boundary * edge);
  else if (key === 'wicket') w = scale(weight, -m.wicket * edge);
  else if (key === 'bat_0') w = scale(weight, -m.dot * edge);
  return weight > 0 ? Math.max(1, w) : 0;
}
