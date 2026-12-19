// The Orange Cap (most runs) and the Purple Cap (most wickets), over the league stage and the
// playoffs, Super Overs excluded (README; ROADMAP P4-04; docs/adr/0044). Owner decisions (19
// December 2026): equal runs go to the higher strike rate (fewer balls faced), equal wickets to
// the better economy (fewer runs conceded per ball); still level, the cap is shared.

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
