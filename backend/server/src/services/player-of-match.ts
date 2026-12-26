// The player of a match (docs/adr/0070), from its card: the scorecard and the hand cricket card.
import type { PlayerOfMatch } from '@arena/contracts';
import { playerOfMatch } from '@arena/rules';
import { type MatchResult, matchLines } from '@arena/sim-engine';

export function bestPlayer(m: MatchResult, nameOf: (id: number) => string): PlayerOfMatch | null {
  const winner = 'winner' in m.result ? m.result.winner : null;
  const p = playerOfMatch(matchLines(m), winner);
  if (!p) return null;
  const { playerId, franchiseId, batted, runs, balls, out, ballsBowled, runsConceded, wickets } = p;
  return {
    playerId,
    name: nameOf(playerId),
    franchiseId,
    batted,
    runs,
    balls,
    out,
    ballsBowled,
    runsConceded,
    wickets,
  };
}
