// Each player's line in a match (P4-04; README "Which balls count"): batting and bowling figures
// from the 20-over innings only. Super Over balls are never counted. The caps and, in phase 5,
// the Arena record and the rating update read these lines.
import type { MatchResult } from './match';

export interface PlayerLine {
  playerId: number;
  franchiseId: number;
  batted: boolean;
  runs: number;
  /** Balls faced (fair balls and no balls). */
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  /** Fair balls bowled. */
  ballsBowled: number;
  /** Runs conceded (off the bat, wides and no balls). */
  runsConceded: number;
  wickets: number;
  /** Dot balls bowled: fair balls with nothing off the bat (byes and leg byes are not his). */
  dots: number;
  /** Maidens (P5-01): complete overs (6 fair balls) in which he conceded nothing. */
  maidens: number;
}

export function matchLines(m: MatchResult): PlayerLine[] {
  const lines = new Map<number, PlayerLine>();
  const lineOf = (playerId: number, franchiseId: number) => {
    let l = lines.get(playerId);
    if (!l) {
      l = {
        playerId,
        franchiseId,
        batted: false,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        ballsBowled: 0,
        runsConceded: 0,
        wickets: 0,
        dots: 0,
        maidens: 0,
      };
      lines.set(playerId, l);
    }
    return l;
  };
  if (m.result.kind === 'NO_RESULT') return [];
  for (const [i, inn] of m.innings.entries()) {
    const fielding = (m.innings[1 - i] as typeof inn).franchiseId;
    for (const b of inn.batting) {
      const l = lineOf(b.playerId, inn.franchiseId);
      l.batted = true;
      l.runs += b.runs;
      l.balls += b.balls;
      l.fours += b.fours;
      l.sixes += b.sixes;
      l.out ||= Boolean(b.out);
    }
    for (const w of inn.bowling) {
      const l = lineOf(w.playerId, fielding);
      l.ballsBowled += w.legalBalls;
      l.runsConceded += w.runs;
      l.wickets += w.wickets;
    }
  }
  for (const e of m.events)
    if (e.kind === 'LEGAL' && e.batRuns === 0) {
      const l = lines.get(e.bowler);
      if (l) l.dots++;
    }
  // Maidens: a full over with nothing conceded (off the bat, wides, no balls; byes do not count).
  const overs = new Map<string, { bowler: number; fair: number; conceded: number }>();
  for (const e of m.events) {
    const k = `${e.innings}:${e.over}`;
    const o = overs.get(k) ?? { bowler: e.bowler, fair: 0, conceded: 0 };
    if (e.kind === 'LEGAL') o.fair++;
    o.conceded += e.batRuns + e.extras.wides + e.extras.noballs;
    overs.set(k, o);
  }
  for (const o of overs.values())
    if (o.fair === 6 && o.conceded === 0) {
      const l = lines.get(o.bowler);
      if (l) l.maidens++;
    }
  return [...lines.values()].sort((a, b) => a.playerId - b.playerId);
}
