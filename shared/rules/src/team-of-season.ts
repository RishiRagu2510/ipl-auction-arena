// The team of the season (docs/adr/0075): the best XI of a league's season by MVP points, in a
// balanced side: a keeper, 4 batters, 2 all-rounders and 4 bowlers, at most 4 overseas. The best
// total of all such sides, not a first-come choice. Whole numbers only.
import type { Role } from './bots';
import { mvpTenths, type PlayerTotals } from './caps';
import { MAX_OVERSEAS_IN_XI, XI_SIZE } from './lineup';

const SLOTS: { roles: Role[]; size: number }[] = [
  { roles: ['BAT'], size: 4 },
  { roles: ['WK'], size: 1 },
  { roles: ['AR'], size: 2 },
  { roles: ['PACE', 'SPIN'], size: 4 },
];

export type SeasonPlayer = PlayerTotals & { role: Role; isOverseas: boolean };

const better = (a: SeasonPlayer, b: SeasonPlayer) =>
  mvpTenths(b) - mvpTenths(a) ||
  b.runs - a.runs ||
  b.wickets - a.wickets ||
  a.playerId - b.playerId;

export function teamOfSeason(all: readonly SeasonPlayer[]): SeasonPlayer[] {
  const ranked = [...all].sort(better);
  const total = (l: readonly SeasonPlayer[]) => l.reduce((t, p) => t + mvpTenths(p), 0);
  // The best side for each number of overseas players used so far.
  let best: (SeasonPlayer[] | undefined)[] = [[]];
  for (const { roles, size } of SLOTS) {
    const of = ranked.filter((p) => roles.includes(p.role));
    const abroad = of.filter((p) => p.isOverseas);
    const local = of.filter((p) => !p.isOverseas);
    const next: (SeasonPlayer[] | undefined)[] = [];
    best.forEach((side, used) => {
      if (!side) return;
      for (let o = 0; o <= Math.min(size, abroad.length, MAX_OVERSEAS_IN_XI - used); o++) {
        // Short of players of this kind: fewer of them, and the gap is filled below.
        const pick = [...abroad.slice(0, o), ...local.slice(0, size - o)].sort(better);
        const now = [...side, ...pick];
        const had = next[used + o];
        if (
          !had ||
          now.length > had.length ||
          (now.length === had.length && total(now) > total(had))
        )
          next[used + o] = now;
      }
    });
    best = next;
  }
  const sides = best.filter((s): s is SeasonPlayer[] => s !== undefined);
  const xi = sides.sort((a, b) => b.length - a.length || total(b) - total(a))[0] ?? [];
  for (const p of ranked) {
    if (xi.length >= XI_SIZE) break;
    if (xi.includes(p)) continue;
    if (p.isOverseas && xi.filter((x) => x.isOverseas).length >= MAX_OVERSEAS_IN_XI) continue;
    xi.push(p);
  }
  return xi;
}
