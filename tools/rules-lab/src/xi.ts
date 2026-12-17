// v0 bot captain's XI (until P4-03): 4 batters, a keeper, 2 all-rounders, 2 pace, 2 spin when the
// squad has them, at most 4 overseas, then the best of the rest; at least 5 bowlers.
import { roleRating } from '@arena/rules';
import type { TeamSheet } from '@arena/sim-engine';
import type { Contract } from './auction';
import type { LabPlayer } from './data';

const SHAPE: Array<[LabPlayer['role'], number]> = [
  ['BAT', 4],
  ['WK', 1],
  ['AR', 2],
  ['PACE', 2],
  ['SPIN', 2],
];
const ORDER: LabPlayer['role'][] = ['BAT', 'WK', 'AR', 'SPIN', 'PACE'];
const MAX_OVERSEAS = 4;
const isBowler = (p: LabPlayer) => p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN';

export function pickXI(squad: readonly Contract[], franchiseId: number): TeamSheet {
  const ranked = squad
    .map((c) => c.player)
    .sort((a, b) => roleRating(b) - roleRating(a) || a.playerId - b.playerId);
  const xi: LabPlayer[] = [];
  let overseas = 0;
  const take = (p: LabPlayer) => {
    if (xi.includes(p) || xi.length === 11 || (p.isOverseas && overseas === MAX_OVERSEAS))
      return false;
    xi.push(p);
    if (p.isOverseas) overseas++;
    return true;
  };
  for (const [role, n] of SHAPE) {
    let got = 0;
    for (const p of ranked) if (got < n && p.role === role && take(p)) got++;
  }
  // Make sure 5 can bowl, then fill with the best remaining players.
  for (const p of ranked) if (xi.filter(isBowler).length < 5 && isBowler(p)) take(p);
  for (const p of ranked) take(p);
  if (xi.length !== 11) throw new RangeError(`franchise ${franchiseId} cannot field an XI`);
  xi.sort(
    (a, b) =>
      ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || b.bat - a.bat || a.playerId - b.playerId,
  );
  const bowlers = xi.filter(isBowler);
  for (const p of [...xi].sort((a, b) => b.bowl - a.bowl))
    if (bowlers.length < 5 && !bowlers.includes(p)) bowlers.push(p);
  return {
    franchiseId,
    battingOrder: xi.map((p) => ({ playerId: p.playerId, bat: p.bat, bowl: p.bowl })),
    bowlers: bowlers.map((p) => p.playerId),
  };
}
