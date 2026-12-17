// Table draw and fixtures (README "Tournament"): Table A and Table B of 5 teams; each team plays
// the other 4 in its table once (or twice with group_meetings 2), over 5 rounds with one team
// resting per round, 2 home and 2 away.
import { seededRandom } from './random';

export type TableName = 'A' | 'B';
export interface Tables {
  A: number[];
  B: number[];
}
export interface Fixture {
  /** Matchday across both tables, from 1. Round r of each table is played on matchday r. */
  matchday: number;
  /** Round within the table, from 1. */
  round: number;
  table: TableName;
  home: number;
  away: number;
}

const TEAMS = 10;
const TABLE_SIZE = 5;

/**
 * Splits the 10 franchises into two tables of 5 by a seeded draw. The previous champion and
 * runner-up, when given, are placed in different tables.
 */
export function drawTables(
  franchiseIds: readonly number[],
  seed: number,
  previous: { champion?: number; runnerUp?: number } = {},
): Tables {
  if (franchiseIds.length !== TEAMS || new Set(franchiseIds).size !== TEAMS) {
    throw new RangeError(`the draw needs ${TEAMS} different franchises`);
  }
  const rng = seededRandom(seed);
  const { champion, runnerUp } = previous;
  const A: number[] = [];
  const B: number[] = [];
  let rest = [...franchiseIds].sort((x, y) => x - y);
  if (champion !== undefined && runnerUp !== undefined) {
    if (champion === runnerUp || !rest.includes(champion) || !rest.includes(runnerUp)) {
      throw new RangeError('champion and runner-up must be two different franchises of the league');
    }
    const [first, second] = rng.nextInt(2) === 0 ? [A, B] : [B, A];
    first.push(champion);
    second.push(runnerUp);
    rest = rest.filter((id) => id !== champion && id !== runnerUp);
  }
  for (const id of rng.shuffle(rest)) (A.length < TABLE_SIZE ? A : B).push(id);
  return { A: rng.shuffle(A), B: rng.shuffle(B) };
}

/**
 * The fixtures of one table, in the order of `teams` (the draw's order). Round r (from 0) rests
 * team r and pairs the teams whose positions add up to 2r (mod 5); the team at position i hosts
 * positions i+1 and i+2 (mod 5), so every team has 2 home and 2 away matches. The second meeting
 * (group_meetings 2) repeats the rounds with home and away swapped.
 */
export function tableFixtures(
  teams: readonly number[],
  table: TableName,
  meetings: 1 | 2 = 1,
): Fixture[] {
  if (teams.length !== TABLE_SIZE || new Set(teams).size !== TABLE_SIZE) {
    throw new RangeError(`a table needs ${TABLE_SIZE} different franchises`);
  }
  const at = (i: number) => teams[((i % TABLE_SIZE) + TABLE_SIZE) % TABLE_SIZE] as number;
  const fixtures: Fixture[] = [];
  for (let leg = 0; leg < meetings; leg++) {
    for (let r = 0; r < TABLE_SIZE; r++) {
      for (const [i, j] of [
        [r + 1, r + 4],
        [r + 2, r + 3],
      ] as const) {
        const iHosts = (((j - i) % TABLE_SIZE) + TABLE_SIZE) % TABLE_SIZE <= 2;
        const [home, away] = iHosts !== (leg === 1) ? [at(i), at(j)] : [at(j), at(i)];
        const round = leg * TABLE_SIZE + r + 1;
        fixtures.push({ matchday: round, round, table, home, away });
      }
    }
  }
  return fixtures;
}

/** Both tables' fixtures, ordered by matchday then table. */
export function tournamentFixtures(tables: Tables, meetings: 1 | 2 = 1): Fixture[] {
  return [
    ...tableFixtures(tables.A, 'A', meetings),
    ...tableFixtures(tables.B, 'B', meetings),
  ].sort((x, y) => x.matchday - y.matchday || x.table.localeCompare(y.table));
}
