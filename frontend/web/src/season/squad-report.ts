// The squad after the auction, in facts only (docs/adr/0077): how many of each role against the league's
// average, what is missing, the dearest buy and the best one. Prices are whole lakh.
import type { Role, SquadsResponse } from '@arena/contracts';

type Player = SquadsResponse['franchises'][number]['players'][number];
export const REPORT_ROLES: readonly Role[] = ['BAT', 'WK', 'AR', 'PACE', 'SPIN'];

export interface SquadReport {
  size: number;
  overseas: number;
  spent: number;
  /** 1: nobody spent more. */
  spentRank: number;
  roles: { role: Role; count: number; averageTenths: number }[];
  gaps: string[];
  dearest: Player | null;
  /** Bought for the most below what others with his role and base price went for. */
  bargain: { player: Player; average: number; others: number } | null;
}

const total = (players: readonly Player[]) => players.reduce((s, p) => s + p.price, 0);
/** Bought against other teams: not kept at a set price, nor filled in at the end. */
const bought = (p: Player) => p.source !== 'FILL' && p.source !== 'RETAINED';

export function squadReport(
  franchises: SquadsResponse['franchises'],
  mine: number,
  basePrice: ReadonlyMap<number, number>,
): SquadReport | null {
  const me = franchises.find((f) => f.franchiseId === mine);
  if (!me?.players.length) return null;
  const mineAre = (roles: Role[]) => me.players.filter((p) => roles.includes(p.role)).length;
  const spent = total(me.players);
  const keepers = mineAre(['WK']);
  const bowlers = mineAre(['PACE', 'SPIN', 'AR']);
  const batters = mineAre(['BAT', 'WK', 'AR']);
  const domestic = me.players.filter((p) => !p.isOverseas).length;
  const gaps = [
    ...(keepers === 0 ? ['No keeper'] : keepers === 1 ? ['Only 1 keeper'] : []),
    ...(mineAre(['SPIN']) === 0 ? ['No specialist spinner'] : []),
    ...(mineAre(['PACE']) === 0 ? ['No specialist fast bowler'] : []),
    ...(bowlers < 6 ? [`Only ${bowlers} who bowl by role`] : []),
    ...(batters < 7 ? [`Only ${batters} who bat by role`] : []),
    ...(domestic < 9 ? [`Only ${domestic} Indian players for at least 7 places`] : []),
  ];
  const market = franchises.flatMap((f) => f.players).filter(bought);
  const bargains = me.players.filter(bought).flatMap((player) => {
    const base = basePrice.get(player.playerId);
    if (base === undefined) return [];
    const others = market.filter(
      (p) =>
        p.playerId !== player.playerId &&
        p.role === player.role &&
        basePrice.get(p.playerId) === base,
    );
    // Too few to call it a price.
    if (others.length < 3) return [];
    const average = Math.round(total(others) / others.length);
    return average > player.price ? [{ player, average, others: others.length }] : [];
  });
  bargains.sort(
    (a, b) =>
      b.average - b.player.price - (a.average - a.player.price) ||
      a.player.playerId - b.player.playerId,
  );
  return {
    size: me.players.length,
    overseas: me.players.length - domestic,
    spent,
    spentRank: 1 + franchises.filter((f) => total(f.players) > spent).length,
    roles: REPORT_ROLES.map((role) => ({
      role,
      count: mineAre([role]),
      averageTenths: Math.round(
        (franchises.flatMap((f) => f.players).filter((p) => p.role === role).length * 10) /
          franchises.length,
      ),
    })),
    gaps,
    dearest:
      [...me.players].sort((a, b) => b.price - a.price || a.playerId - b.playerId)[0] ?? null,
    bargain: bargains[0] ?? null,
  };
}
