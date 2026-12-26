// The Arena record (README "Player stats shown while bidding"; ROADMAP P5-01; docs/adr/0049): a
// player's figures in this league's matches, season by season, Super Overs excluded. Owner
// decision (19 December 2026): no fielding figures, as the simulator names no fielders. Whole
// numbers only; averages, strike rates and economy are worked out where they are shown.
import { mvpTenths } from './caps';

/** One player's line in one match, as the engine gives it (20-over innings only). */
export interface MatchLine {
  playerId: number;
  franchiseId: number;
  batted: boolean;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
  dots: number;
  maidens: number;
}

export interface PlayerStats {
  playerId: number;
  franchiseId: number;
  matches: number;
  batInnings: number;
  notOuts: number;
  runs: number;
  ballsFaced: number;
  highestScore: number;
  /** Was the highest score not out? */
  highestNotOut: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  bowlInnings: number;
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
  maidens: number;
  /** Best bowling in a match: most wickets, then fewest runs; 0/0 until he has bowled. */
  bestWickets: number;
  bestRuns: number;
  fourWickets: number;
  fiveWickets: number;
  /** MVP points in tenths (P4-06 weights). */
  mvpTenths: number;
}

export const emptyStats = (playerId: number, franchiseId: number): PlayerStats => ({
  playerId,
  franchiseId,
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
});

/**
 * One match: a player who appeared (in the XI, or the Impact substitute who came on) has played a
 * match whether or not he batted or bowled; his line, if any, gives the rest.
 */
export function matchStats(
  playerId: number,
  franchiseId: number,
  line: MatchLine | undefined,
): PlayerStats {
  const s = { ...emptyStats(playerId, franchiseId), matches: 1 };
  if (!line) return s;
  if (line.batted) {
    s.batInnings = 1;
    s.notOuts = line.out ? 0 : 1;
    s.runs = line.runs;
    s.ballsFaced = line.balls;
    s.highestScore = line.runs;
    s.highestNotOut = !line.out;
    s.fours = line.fours;
    s.sixes = line.sixes;
    s.fifties = line.runs >= 50 && line.runs < 100 ? 1 : 0;
    s.hundreds = line.runs >= 100 ? 1 : 0;
  }
  if (line.ballsBowled > 0) {
    s.bowlInnings = 1;
    s.ballsBowled = line.ballsBowled;
    s.runsConceded = line.runsConceded;
    s.wickets = line.wickets;
    s.maidens = line.maidens;
    s.bestWickets = line.wickets;
    s.bestRuns = line.runsConceded;
    s.fourWickets = line.wickets === 4 ? 1 : 0;
    s.fiveWickets = line.wickets >= 5 ? 1 : 0;
  }
  s.mvpTenths = mvpTenths({
    playerId,
    franchiseId,
    innings: s.batInnings,
    runs: s.runs,
    balls: s.ballsFaced,
    fours: s.fours,
    sixes: s.sixes,
    ballsBowled: s.ballsBowled,
    runsConceded: s.runsConceded,
    wickets: s.wickets,
    dots: line.dots,
  });
  return s;
}

/** Is a/b better bowling than c/d? More wickets, then fewer runs. */
const betterFigures = (w1: number, r1: number, w2: number, r2: number) =>
  w1 > w2 || (w1 === w2 && r1 < r2);

/**
 * Two records added (two matches, two seasons, a season and a career). Counts add; the highest
 * score and best bowling are the better of the two. The franchise is the later one's.
 */
export function addStats(a: PlayerStats, b: PlayerStats): PlayerStats {
  const hs =
    b.highestScore > a.highestScore || (b.highestScore === a.highestScore && b.highestNotOut);
  const best =
    a.bowlInnings === 0 ||
    (b.bowlInnings > 0 && betterFigures(b.bestWickets, b.bestRuns, a.bestWickets, a.bestRuns));
  return {
    playerId: a.playerId,
    franchiseId: b.franchiseId,
    matches: a.matches + b.matches,
    batInnings: a.batInnings + b.batInnings,
    notOuts: a.notOuts + b.notOuts,
    runs: a.runs + b.runs,
    ballsFaced: a.ballsFaced + b.ballsFaced,
    highestScore: hs ? b.highestScore : a.highestScore,
    highestNotOut: hs ? b.highestNotOut : a.highestNotOut,
    fours: a.fours + b.fours,
    sixes: a.sixes + b.sixes,
    fifties: a.fifties + b.fifties,
    hundreds: a.hundreds + b.hundreds,
    bowlInnings: a.bowlInnings + b.bowlInnings,
    ballsBowled: a.ballsBowled + b.ballsBowled,
    runsConceded: a.runsConceded + b.runsConceded,
    wickets: a.wickets + b.wickets,
    maidens: a.maidens + b.maidens,
    bestWickets: best ? b.bestWickets : a.bestWickets,
    bestRuns: best ? b.bestRuns : a.bestRuns,
    fourWickets: a.fourWickets + b.fourWickets,
    fiveWickets: a.fiveWickets + b.fiveWickets,
    mvpTenths: a.mvpTenths + b.mvpTenths,
  };
}

/** A career: every season's record added, oldest first (the franchise is the latest). */
export function careerStats(seasons: readonly PlayerStats[]): PlayerStats | null {
  const [first, ...rest] = seasons;
  return first ? rest.reduce(addStats, first) : null;
}

/** One side's record against another (docs/adr/0072); matches latest first. A no result counts as neither. */
export function headToHead(
  matches: readonly { home: number; away: number; winner: number | null }[],
  me: number,
  rival: number,
): { played: number; won: number; lost: number; form: boolean[] } {
  const ours = matches.filter(
    (m) => (m.home === me && m.away === rival) || (m.home === rival && m.away === me),
  );
  const decided = ours.filter((m) => m.winner !== null).map((m) => m.winner === me);
  const won = decided.filter(Boolean).length;
  return { played: ours.length, won, lost: decided.length - won, form: decided.slice(0, 5) };
}
