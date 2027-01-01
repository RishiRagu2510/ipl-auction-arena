// The field the batter hits into (docs/adr/0102): who stands where, seen from the bat, and what that does to a
// hit. Whole degrees and metres only. 0 is straight back past the bowler, 90 to the right (the off side), -90 to
// the left, 180 behind him.
export type Dismissal = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT';
export interface Fielder {
  name: string;
  aim: number;
  /** From the bat, metres. */
  far: number;
}
/** Nearer than this: saving one. */
const INNER = 35;
export const FIELDERS: readonly Fielder[] = [
  { name: 'Point', aim: 71, far: 23 },
  { name: 'Extra cover', aim: 37, far: 32 },
  { name: 'Midwicket', aim: -59, far: 24 },
  { name: 'Mid-on', aim: -31, far: 33 },
  { name: 'Sweeper', aim: 65, far: 53 },
  { name: 'Deep midwicket', aim: -63, far: 55 },
  { name: 'Long-on', aim: -27, far: 62 },
  { name: 'Third man', aim: 132, far: 36 },
  { name: 'Fine leg', aim: -128, far: 39 },
];

/** Degrees between two directions, 0 to 180. */
export const apart = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
export const isDeep = (f: Fielder): boolean => f.far >= INNER;

/** Two hits running to the same part of the ground: the nearest deep man is sent there. */
export function fieldFor(aims: readonly number[]): readonly Fielder[] {
  const [a, b] = [aims.at(-1), aims.at(-2)];
  if (a === undefined || b === undefined || apart(a, b) > 30) return FIELDERS;
  const deep = FIELDERS.filter(isDeep);
  const man = deep.reduce((x, y) => (apart(y.aim, a) < apart(x.aim, a) ? y : x));
  return FIELDERS.map((f) =>
    f === man ? { name: 'Moved to you', aim: a, far: Math.abs(a) > 90 ? 42 : 52 } : f,
  );
}

const nearest = (field: readonly Fielder[], aim: number, deep: boolean): number =>
  field.reduce((g, f) => (isDeep(f) === deep ? Math.min(g, apart(f.aim, aim)) : g), 180);

/** The rope is a circle of 62 metres round the middle of the pitch, 8.56 metres in front of the bat. */
const [ROPE_M, AHEAD] = [62, 8.56];
/** Metres across (off side) and up the pitch, from the bat. */
const spotOf = (f: Pick<Fielder, 'aim' | 'far'>) => {
  const a = (f.aim * Math.PI) / 180;
  return [Math.sin(a) * f.far, Math.cos(a) * f.far] as const;
};
export const FIELD_LIMITS = { men: 9, deep: 5, legBehind: 2 } as const;
/** Kept inside the rope and off the pitch. */
export function placedAt(across: number, up: number): { aim: number; far: number } {
  let [x, y] = [across, up - AHEAD];
  const out = Math.hypot(x, y) / (ROPE_M - 3);
  if (out > 1) [x, y] = [x / out, y / out];
  y += AHEAD;
  if (Math.abs(x) < 3.5 && y > -4 && y < 23) x = x < 0 ? -3.5 : 3.5;
  const near = Math.hypot(x, y) / 7;
  if (near < 1) [x, y] = near ? [x / near, y / near] : [7, 0];
  return { aim: Math.round((Math.atan2(x, y) * 180) / Math.PI), far: Math.round(Math.hypot(x, y)) };
}
/** What is wrong with a field the player has set; null: nothing. */
export function fieldProblem(men: readonly Pick<Fielder, 'aim' | 'far'>[]): string | null {
  if (men.length !== FIELD_LIMITS.men) return 'Nine men, besides the bowler and the keeper.';
  for (const f of men) {
    if (!Number.isInteger(f.aim) || !Number.isInteger(f.far) || Math.abs(f.aim) > 180)
      return 'Whole numbers only.';
    const [x, y] = spotOf(f);
    if (f.far < 6 || Math.hypot(x, y - AHEAD) > ROPE_M - 1) return 'Everybody inside the rope.';
  }
  if (men.filter((f) => f.far >= INNER).length > FIELD_LIMITS.deep)
    return `Only ${FIELD_LIMITS.deep} may be deep.`;
  if (men.filter((f) => f.aim < -92 && f.aim > -172).length > FIELD_LIMITS.legBehind)
    return `Only ${FIELD_LIMITS.legBehind} behind square on the leg side.`;
  return null;
}
/** What a place in the field is called. */
export function placeName(aim: number, far: number): string {
  const [a, off, deep] = [Math.abs(aim), aim >= 0, far >= INNER];
  if (off) {
    if (a > 158) return deep ? 'Fine third man' : 'Slip';
    if (a > 122)
      return deep ? 'Third man' : far < 20 ? (a > 145 ? 'Slip' : 'Gully') : 'Short third man';
    if (a > 100) return deep ? 'Deep backward point' : far < 14 ? 'Gully' : 'Backward point';
    if (a > 78) return deep ? 'Deep point' : far < 12 ? 'Silly point' : 'Point';
    if (a > 52) return deep ? 'Sweeper' : 'Cover';
    if (a > 32) return deep ? 'Deep extra cover' : 'Extra cover';
    return deep ? 'Long-off' : 'Mid-off';
  }
  if (a > 158) return deep ? 'Fine leg' : 'Leg slip';
  if (a > 118) return deep ? 'Fine leg' : 'Short fine leg';
  if (a > 98) return deep ? 'Deep backward square' : 'Backward square leg';
  if (a > 76) return deep ? 'Deep square leg' : far < 12 ? 'Short leg' : 'Square leg';
  if (a > 38) return deep ? 'Deep midwicket' : 'Midwicket';
  return deep ? 'Long-on' : 'Mid-on';
}
export const named = (men: readonly Pick<Fielder, 'aim' | 'far'>[]): Fielder[] =>
  men.map(({ aim, far }) => ({ name: placeName(aim, far), aim, far }));
/** Ready-made fields for the bowling side. */
export const FIELD_PLANS = {
  BALANCED: FIELDERS,
  /** Catchers behind the bat for a new batter; the deep is open. */
  ATTACK: named([
    { aim: 162, far: 13 },
    { aim: 150, far: 13 },
    { aim: 122, far: 12 },
    { aim: 71, far: 22 },
    { aim: 30, far: 28 },
    { aim: -28, far: 28 },
    { aim: -62, far: 22 },
    { aim: -130, far: 42 },
    { aim: 60, far: 52 },
  ]),
  /** Five on the rope. */
  DEFEND: named([
    { aim: 20, far: 64 },
    { aim: -22, far: 64 },
    { aim: 68, far: 55 },
    { aim: -68, far: 55 },
    { aim: -118, far: 48 },
    { aim: 126, far: 27 },
    { aim: 88, far: 26 },
    { aim: 42, far: 28 },
    { aim: -45, far: 27 },
  ]),
} as const satisfies Record<string, readonly Fielder[]>;

type Outcome = { runs: number; out: Dismissal | null };
/** What the fielders make of a hit in that direction. */
export function fielded(
  o: Outcome,
  aim: number,
  how: { timing: 'PERFECT' | 'GOOD' | 'POOR'; low: boolean; straightened: boolean },
  field: readonly Fielder[],
): Outcome {
  const [inner, deep] = [nearest(field, aim, false), nearest(field, aim, true)];
  if (o.out === 'CAUGHT')
    // Up in the air, but nobody is there.
    return how.low || inner <= (how.timing === 'GOOD' ? 10 : 16) || deep <= 12
      ? o
      : how.timing === 'GOOD'
        ? { runs: 2, out: null }
        : deep > 26
          ? { runs: 2, out: null }
          : o;
  if (o.runs === 6)
    // Straight is the long way, for a ball that was not straight.
    return how.straightened ? { ...o, runs: 4 } : o;
  if (how.low) {
    if (o.runs === 4 && (inner <= 6 || deep <= 8)) return { ...o, runs: inner <= 6 ? 1 : 2 };
    if (how.timing !== 'POOR' && inner > 14 && deep > 16)
      return { ...o, runs: o.runs === 2 ? 4 : o.runs === 1 ? 2 : o.runs === 0 ? 1 : o.runs };
  } else if (o.runs === 4 && deep <= 7) return { ...o, runs: 1 };
  // Nobody out there at all: it runs away for four.
  else if (o.runs > 0 && o.runs < 4 && deep > 26 && inner > 12) return { ...o, runs: 4 };
  return o;
}

/** Off the edge, behind the bat: a catch if a slip or a gully is there; else past them, to third man or the rope. */
export function edged(aim: number, field: readonly Fielder[]): Outcome {
  if (field.some((f) => f.far < 22 && apart(f.aim, aim) <= 9)) return { runs: 0, out: 'CAUGHT' };
  return { runs: nearest(field, aim, true) <= 24 ? 1 : 4, out: null };
}
