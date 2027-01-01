// Points table, net run rate and playoffs (README "Tournament"; IPL playing conditions).
// Net run rate is kept as an exact fraction, so no floating point decides a place.
import { seededRandom } from './random';

/** One innings of the main match (Super Overs are excluded). */
export interface Innings {
  runs: number;
  /** Fair (legal) balls faced. */
  balls: number;
  wickets: number;
}

export type MatchResult =
  | { home: number; away: number; noResult: true }
  | {
      home: number;
      away: number;
      homeBatting: Innings;
      awayBatting: Innings;
      winner: number;
      /** Overs a side, if not 20. */
      overs?: number;
    };

export interface StandingRow {
  franchiseId: number;
  played: number;
  won: number;
  lost: number;
  noResult: number;
  points: number;
  /** Net run rate inputs: an all-out side counts as facing all of its overs. */
  runsFor: number;
  ballsFor: number;
  runsAgainst: number;
  ballsAgainst: number;
  /** For the 4th tie-break: wickets taken per fair ball bowled, in matches with a result. */
  wicketsTaken: number;
  fairBallsBowled: number;
}

const POINTS_WIN = 2;
const POINTS_NO_RESULT = 1;
const FULL_INNINGS_BALLS = 120;
const ALL_OUT = 10;

const isWhole = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;

function checkInnings(i: Innings, full: number): void {
  if (
    !Number.isInteger(i.runs) ||
    i.runs < 0 ||
    !isWhole(i.balls, full) ||
    !isWhole(i.wickets, ALL_OUT)
  ) {
    throw new RangeError(`impossible innings ${JSON.stringify(i)}`);
  }
}

/** All out counts as the whole innings: 20 overs, or those of a shorter match (docs/adr/0110). */
const nrrBalls = (i: Innings, full: number) => (i.wickets === ALL_OUT ? full : i.balls);

const emptyRow = (franchiseId: number): StandingRow => ({
  franchiseId,
  played: 0,
  won: 0,
  lost: 0,
  noResult: 0,
  points: 0,
  runsFor: 0,
  ballsFor: 0,
  runsAgainst: 0,
  ballsAgainst: 0,
  wicketsTaken: 0,
  fairBallsBowled: 0,
});

interface Fraction {
  num: bigint;
  den: bigint;
}

/** Net run rate per ball as an exact fraction (multiply by 6 for runs per over). */
export function netRunRate(row: StandingRow): Fraction {
  const [rf, bf, ra, ba] = [row.runsFor, row.ballsFor, row.runsAgainst, row.ballsAgainst].map(
    BigInt,
  ) as [bigint, bigint, bigint, bigint];
  if (bf === 0n && ba === 0n) return { num: 0n, den: 1n };
  if (bf === 0n) return { num: -ra, den: ba };
  if (ba === 0n) return { num: rf, den: bf };
  return { num: rf * ba - ra * bf, den: bf * ba };
}

const compareFractions = (x: Fraction, y: Fraction): number => {
  const d = x.num * y.den - y.num * x.den;
  return d > 0n ? 1 : d < 0n ? -1 : 0;
};

/** Net run rate in runs per over, rounded half away from zero to 3 decimals, as published. */
export function formatNrr(row: StandingRow): string {
  const { num, den } = netRunRate(row);
  const scaled = num * 6000n;
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  let q = abs / den;
  if ((abs % den) * 2n >= den) q += 1n;
  const whole = q / 1000n;
  const frac = (q % 1000n).toString().padStart(3, '0');
  return `${negative && q !== 0n ? '-' : ''}${whole}.${frac}`;
}

/**
 * Orders two rows (negative: `a` ranks higher): points, then wins, then net run rate, then
 * wickets taken per fair ball bowled. 0 means only a draw of lots can separate them.
 */
export function compareRows(a: StandingRow, b: StandingRow): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.won !== b.won) return b.won - a.won;
  const nrr = compareFractions(netRunRate(b), netRunRate(a));
  if (nrr !== 0) return nrr;
  const wpb = (r: StandingRow): Fraction =>
    r.fairBallsBowled === 0
      ? { num: 0n, den: 1n }
      : { num: BigInt(r.wicketsTaken), den: BigInt(r.fairBallsBowled) };
  return compareFractions(wpb(b), wpb(a));
}

/** A seeded draw of lots: each franchise's place in a shuffle of the ids in ascending order. */
function drawOfLots(ids: readonly number[], seed: number): Map<number, number> {
  const order = seededRandom(seed).shuffle([...ids].sort((x, y) => x - y));
  return new Map(order.map((id, i) => [id, i]));
}

/** The table for `teams` after `results`, in table order. */
export function standings(
  teams: readonly number[],
  results: readonly MatchResult[],
  seed: number,
): StandingRow[] {
  const rows = new Map(teams.map((id) => [id, emptyRow(id)]));
  const row = (id: number) => {
    const r = rows.get(id);
    if (!r) throw new RangeError(`franchise ${id} is not in this table`);
    return r;
  };
  for (const m of results) {
    const [home, away] = [row(m.home), row(m.away)];
    home.played++;
    away.played++;
    if ('noResult' in m) {
      for (const r of [home, away]) {
        r.noResult++;
        r.points += POINTS_NO_RESULT;
      }
      continue;
    }
    const full = m.overs === undefined ? FULL_INNINGS_BALLS : m.overs * 6;
    checkInnings(m.homeBatting, full);
    checkInnings(m.awayBatting, full);
    if (m.winner !== m.home && m.winner !== m.away)
      throw new RangeError(`winner ${m.winner} did not play`);
    const diff = m.homeBatting.runs - m.awayBatting.runs;
    if ((diff > 0 && m.winner !== m.home) || (diff < 0 && m.winner !== m.away)) {
      throw new RangeError('the winner scored fewer runs'); // equal runs: the Super Over decided it
    }
    for (const [us, ours, theirs] of [
      [home, m.homeBatting, m.awayBatting],
      [away, m.awayBatting, m.homeBatting],
    ] as const) {
      us.runsFor += ours.runs;
      us.ballsFor += nrrBalls(ours, full);
      us.runsAgainst += theirs.runs;
      us.ballsAgainst += nrrBalls(theirs, full);
      us.wicketsTaken += theirs.wickets;
      us.fairBallsBowled += theirs.balls;
      if (us.franchiseId === m.winner) {
        us.won++;
        us.points += POINTS_WIN;
      } else {
        us.lost++;
      }
    }
  }
  const lots = drawOfLots(teams, seed);
  return [...rows.values()].sort(
    (a, b) => compareRows(a, b) || (lots.get(a.franchiseId) ?? 0) - (lots.get(b.franchiseId) ?? 0),
  );
}

export type PlayoffSeeds = [number, number, number, number];

/**
 * Table winners are seeds 1 and 2, runners-up 3 and 4; each pair is ordered by the table order
 * across the two tables, with a seeded draw of lots as the last step.
 */
export function playoffSeeds(
  tableA: readonly StandingRow[],
  tableB: readonly StandingRow[],
  seed: number,
): PlayoffSeeds {
  const [a1, a2] = tableA;
  const [b1, b2] = tableB;
  if (!a1 || !a2 || !b1 || !b2) throw new RangeError('each table needs at least 2 teams');
  const lots = drawOfLots(
    [a1, a2, b1, b2].map((r) => r.franchiseId),
    seed,
  );
  const order = (x: StandingRow, y: StandingRow): [number, number] => {
    const c = compareRows(x, y) || (lots.get(x.franchiseId) ?? 0) - (lots.get(y.franchiseId) ?? 0);
    return c <= 0 ? [x.franchiseId, y.franchiseId] : [y.franchiseId, x.franchiseId];
  };
  return [...order(a1, b1), ...order(a2, b2)] as PlayoffSeeds;
}

export interface PlayoffWinners {
  qualifier1?: number;
  eliminator?: number;
  qualifier2?: number;
}
export type PlayoffStage =
  | { qualifier1?: [number, number]; eliminator?: [number, number] }
  | { qualifier2: [number, number] }
  | { final: [number, number] };

/** The next playoff matches: Qualifier 1 (#1 v #2) and Eliminator (#3 v #4), then Qualifier 2 (loser of Q1 v winner of the Eliminator), then the Final. */
export function nextPlayoffs([s1, s2, s3, s4]: PlayoffSeeds, won: PlayoffWinners): PlayoffStage {
  const check = (winner: number | undefined, pair: [number, number], name: string) => {
    if (winner !== undefined && !pair.includes(winner))
      throw new RangeError(`${name} winner ${winner} did not play`);
  };
  check(won.qualifier1, [s1, s2], 'Qualifier 1');
  check(won.eliminator, [s3, s4], 'Eliminator');
  if (won.qualifier1 === undefined || won.eliminator === undefined) {
    return {
      ...(won.qualifier1 === undefined ? { qualifier1: [s1, s2] as [number, number] } : {}),
      ...(won.eliminator === undefined ? { eliminator: [s3, s4] as [number, number] } : {}),
    };
  }
  const q1Loser = won.qualifier1 === s1 ? s2 : s1;
  const q2: [number, number] = [q1Loser, won.eliminator];
  check(won.qualifier2, q2, 'Qualifier 2');
  if (won.qualifier2 === undefined) return { qualifier2: q2 };
  return { final: [won.qualifier1, won.qualifier2] };
}
