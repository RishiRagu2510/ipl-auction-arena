// Real sides for engine tests: players from players.csv at the approved role values
// (data/out/role-ratings-v1.json), drawn by seed.
import { readFileSync } from 'node:fs';
import { type Player, seededRandom, type TeamSheet } from '../src/index';
import { REAL_PLAYERS } from './real-data';

export type Role = 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
export const ROLES: Record<Role, { bat: number; bowl: number }> = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
export const asPlayer = (p: (typeof REAL_PLAYERS)[number]): Player & { role: Role } => ({
  playerId: p.playerId,
  isOverseas: p.isOverseas,
  role: p.role as Role,
  ...ROLES[p.role as Role],
});
export const bowls = (p: { role: Role }) =>
  p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN';

/** Two sides of real players drawn by seed: XI (4 BAT, WK, 2 AR, 2 SPIN, 2 PACE) and 5 substitutes. */
export function sides(
  seed: number,
  overseasInXI = 4,
  impact: TeamSheet['impact'] = 'AUTO',
): [TeamSheet, TeamSheet] {
  const pool = seededRandom(seed).shuffle(REAL_PLAYERS.map(asPlayer));
  const used = new Set<number>();
  const side = (franchiseId: number): TeamSheet => {
    let overseas = 0;
    const take = (role: Role, limit: boolean) => {
      const p = pool.find(
        (x) =>
          x.role === role &&
          !used.has(x.playerId) &&
          (!limit || !x.isOverseas || overseas < overseasInXI),
      );
      if (!p) throw new Error(`no ${role}`);
      used.add(p.playerId);
      if (limit && p.isOverseas) overseas++;
      return p;
    };
    const xi = (
      [
        ['BAT', 4],
        ['WK', 1],
        ['AR', 2],
        ['SPIN', 2],
        ['PACE', 2],
      ] as Array<[Role, number]>
    ).flatMap(([r, n]) => Array.from({ length: n }, () => take(r, true)));
    const subs = (['BAT', 'AR', 'PACE', 'SPIN', 'WK'] as Role[]).map((r) => take(r, false));
    return {
      franchiseId,
      battingOrder: xi,
      bowlers: [...xi, ...subs].filter(bowls).map((p) => p.playerId),
      substitutes: subs,
      impact,
    };
  };
  return [side(1), side(2)];
}
