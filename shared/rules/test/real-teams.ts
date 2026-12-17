// The real franchises (data/input/teams.csv, from the owner's official IPL 2027 team list).
import { readFileSync } from 'node:fs';

const file = new URL('../../../data/input/teams.csv', import.meta.url);
const [header, ...lines] = readFileSync(file, 'utf8').trimEnd().split('\n');
const idAt = (header ?? '').split(',').indexOf('franchise_id');
const codeAt = (header ?? '').split(',').indexOf('short_code');

export const REAL_TEAMS: ReadonlyArray<{ franchiseId: number; code: string }> = Object.freeze(
  lines.map((l) => {
    const c = l.split(',');
    return { franchiseId: Number(c[idAt]), code: c[codeAt] ?? '' };
  }),
);
export const TEAM_IDS: readonly number[] = REAL_TEAMS.map((t) => t.franchiseId);
export const idOf = (code: string): number => {
  const t = REAL_TEAMS.find((x) => x.code === code);
  if (!t) throw new Error(`no team ${code}`);
  return t.franchiseId;
};
