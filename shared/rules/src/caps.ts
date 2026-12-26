// The Orange Cap (most runs) and the Purple Cap (most wickets), over the league stage and the
// playoffs, Super Overs excluded (README; ROADMAP P4-04; docs/adr/0044). Owner decisions (19
// December 2026): equal runs go to the higher strike rate (fewer balls faced), equal wickets to
// the better economy (fewer runs conceded per ball); still level, the cap is shared.
// P4-06 (owner decisions, 19 December 2026): Most Sixes, equal sixes to fewer balls faced, then
// shared; MVP on the IPL's weights (3.5 a wicket, 3.5 a six, 2.5 a four, 1 a dot ball bowled;
// catches are not counted, as the simulator names no fielders), ties shared.

export interface PlayerTotals {
  playerId: number;
  franchiseId: number;
  innings: number;
  runs: number;
  /** Balls faced. */
  balls: number;
  fours: number;
  sixes: number;
  /** Fair balls bowled. */
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
  /** Dot balls bowled. */
  dots: number;
}

export interface CapRace {
  /** The best first, at most `top`. */
  leaders: PlayerTotals[];
  /** Who holds the cap (more than one when shared); empty while nobody has a run or a wicket. */
  holders: number[];
}

/** Orange: runs, then fewer balls faced (the higher strike rate); then shared. */
const orangeOrder = (a: PlayerTotals, b: PlayerTotals) => b.runs - a.runs || a.balls - b.balls;
/** Purple: wickets, then the lower economy (runs per ball, compared exactly); then shared. */
const purpleOrder = (a: PlayerTotals, b: PlayerTotals) =>
  b.wickets - a.wickets || a.runsConceded * b.ballsBowled - b.runsConceded * a.ballsBowled;

function race(
  all: readonly PlayerTotals[],
  order: (a: PlayerTotals, b: PlayerTotals) => number,
  counts: (p: PlayerTotals) => boolean,
  top: number,
): CapRace {
  const ranked = all.filter(counts).sort((a, b) => order(a, b) || a.playerId - b.playerId);
  const best = ranked[0];
  return {
    leaders: ranked.slice(0, top),
    holders: best ? ranked.filter((p) => order(p, best) === 0).map((p) => p.playerId) : [],
  };
}

export const orangeCap = (all: readonly PlayerTotals[], top = 5): CapRace =>
  race(all, orangeOrder, (p) => p.runs > 0, top);

export const purpleCap = (all: readonly PlayerTotals[], top = 5): CapRace =>
  race(all, purpleOrder, (p) => p.wickets > 0, top);

/** Most Sixes: sixes, then fewer balls faced; then shared. */
export const mostSixes = (all: readonly PlayerTotals[], top = 5): CapRace =>
  race(
    all,
    (a, b) => b.sixes - a.sixes || a.balls - b.balls,
    (p) => p.sixes > 0,
    top,
  );

/** MVP points in tenths (whole numbers only): 35 a wicket, 35 a six, 25 a four, 10 a dot ball. */
export const mvpTenths = (
  p: Partial<PlayerTotals> & Pick<PlayerTotals, 'wickets' | 'sixes' | 'fours' | 'dots'>,
): number => 35 * p.wickets + 35 * p.sixes + 25 * p.fours + 10 * p.dots;

/** MVP: the most points; ties shared. */
export const mvp = (all: readonly PlayerTotals[], top = 5): CapRace =>
  race(
    all,
    (a, b) => mvpTenths(b) - mvpTenths(a),
    (p) => mvpTenths(p) > 0,
    top,
  );

/**
 * Player of the match (docs/adr/0070): the most MVP points in the match; equal points to the
 * winning side, then more runs, then more wickets. Null when nobody has a point.
 */
export function playerOfMatch<
  T extends Pick<
    PlayerTotals,
    'playerId' | 'franchiseId' | 'runs' | 'fours' | 'sixes' | 'wickets' | 'dots'
  >,
>(lines: readonly T[], winner: number | null): T | null {
  const won = (p: T) => Number(p.franchiseId === winner);
  const [best] = [...lines].sort(
    (a, b) =>
      mvpTenths(b) - mvpTenths(a) ||
      won(b) - won(a) ||
      b.runs - a.runs ||
      b.wickets - a.wickets ||
      a.playerId - b.playerId,
  );
  return best && mvpTenths(best) > 0 ? best : null;
}
