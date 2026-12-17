// Loads the real inputs: players.csv, teams.csv, base rates and the approved role ratings.
import { readFileSync } from 'node:fs';
import type { BotPlayer, Role, RoleRatings } from '@arena/rules';
import type { BaseRates } from '@arena/sim-engine';

export interface LabPlayer extends BotPlayer {
  name: string;
  auctionSet: number;
}

export interface LabData {
  players: LabPlayer[];
  teams: Array<{ franchiseId: number; code: string; name: string }>;
  rates: BaseRates;
  roles: RoleRatings;
}

function rows(csv: string): Array<Record<string, string>> {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const cols = (header ?? '').split(',');
  return lines.map((l) => {
    const c = l.split(',');
    return Object.fromEntries(cols.map((k, i) => [k, c[i] ?? '']));
  });
}

export function loadData(dataDir: URL = new URL('../../../data/', import.meta.url)): LabData {
  const read = (p: string) => readFileSync(new URL(p, dataDir), 'utf8');
  const roles: RoleRatings = JSON.parse(read('out/role-ratings-v1.json')).roles;
  const players = rows(read('input/players.csv')).map((r): LabPlayer => {
    const role = r.role as Role;
    return {
      playerId: Number(r.player_id),
      name: r.player_name ?? '',
      role,
      isOverseas: r.is_overseas === 'Y',
      isCapped: r.is_capped === 'Y',
      basePrice: Number(r.base_price_lakh),
      auctionSet: Number(r.auction_set),
      ...roles[role],
    };
  });
  const teams = rows(read('input/teams.csv')).map((r) => ({
    franchiseId: Number(r.franchise_id),
    code: r.short_code ?? '',
    name: r.team_name ?? '',
  }));
  return { players, teams, rates: JSON.parse(read('out/base-rates.json')), roles };
}
