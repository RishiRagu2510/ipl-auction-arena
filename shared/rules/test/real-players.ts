// Loads the real player records (data/input/players.csv, built from the official IPL 2027
// auction list). Tests use only these records, shuffled and combined (owner decision).
import { readFileSync } from 'node:fs';

export interface RealPlayer {
  playerId: number;
  name: string;
  isOverseas: boolean;
  isCapped: boolean;
  role: string;
  basePrice: number;
}

const file = new URL('../../../data/input/players.csv', import.meta.url);

function load(): RealPlayer[] {
  const [header, ...lines] = readFileSync(file, 'utf8').trimEnd().split('\n');
  const columns = (header ?? '').split(',');
  const at = (name: string) => {
    const i = columns.indexOf(name);
    if (i < 0) throw new Error(`players.csv has no ${name} column`);
    return i;
  };
  const [id, name, overseas, capped, role, price] = [
    at('player_id'),
    at('player_name'),
    at('is_overseas'),
    at('is_capped'),
    at('role'),
    at('base_price_lakh'),
  ];
  return lines.map((line) => {
    const cells = line.split(',');
    const cell = (i: number) => cells[i] ?? '';
    return {
      playerId: Number(cell(id)),
      name: cell(name),
      isOverseas: cell(overseas) === 'Y',
      isCapped: cell(capped) === 'Y',
      role: cell(role),
      basePrice: Number(cell(price)),
    };
  });
}

export const REAL_PLAYERS: readonly RealPlayer[] = Object.freeze(load());

export const byName = (name: string): RealPlayer => {
  const p = REAL_PLAYERS.find((x) => x.name === name);
  if (!p) throw new Error(`no real player named ${name}`);
  return p;
};
