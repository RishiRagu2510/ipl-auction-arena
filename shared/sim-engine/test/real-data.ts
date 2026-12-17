// Real inputs for the simulator tests: the league-wide base rates (data/out/base-rates.json, from
// Cricsheet 2023-2026) and real players (data/input/players.csv).
import { readFileSync } from 'node:fs';
import type { BaseRates, Player, TeamSheet } from '../src/index';

export const RATES: BaseRates = JSON.parse(
  readFileSync(new URL('../../../data/out/base-rates.json', import.meta.url), 'utf8'),
);

interface Row {
  playerId: number;
  role: string;
  isOverseas: boolean;
}
const [header, ...lines] = readFileSync(
  new URL('../../../data/input/players.csv', import.meta.url),
  'utf8',
)
  .trimEnd()
  .split('\n');
const cols = (header ?? '').split(',');
export const REAL_PLAYERS: readonly Row[] = lines.map((l) => {
  const c = l.split(',');
  const get = (n: string) => c[cols.indexOf(n)] ?? '';
  return {
    playerId: Number(get('player_id')),
    role: get('role'),
    isOverseas: get('is_overseas') === 'Y',
  };
});

/**
 * Two XIs of real players: batters, a keeper and all-rounders first, then bowlers, at most 4
 * overseas. Ratings are all 50 (league average) because the role starting values are not
 * approved yet (P0-06).
 */
export function realTeams(offset = 0): [TeamSheet, TeamSheet] {
  const pick = (role: string, n: number, skip: number) =>
    REAL_PLAYERS.filter((p) => p.role === role && !p.isOverseas).slice(skip, skip + n);
  const sheet = (franchiseId: number, k: number): TeamSheet => {
    const s = offset + k;
    const xi = [
      ...pick('BAT', 4, s * 4),
      ...pick('WK', 1, s),
      ...pick('AR', 2, s * 2),
      ...pick('PACE', 2, s * 2),
      ...pick('SPIN', 2, s * 2),
    ];
    const players: Player[] = xi.map((p) => ({ playerId: p.playerId, bat: 50, bowl: 50 }));
    const bowlers = xi
      .filter((p) => ['AR', 'PACE', 'SPIN'].includes(p.role))
      .map((p) => p.playerId);
    return { franchiseId, battingOrder: players, bowlers };
  };
  return [sheet(1, 0), sheet(6, 1)];
}
