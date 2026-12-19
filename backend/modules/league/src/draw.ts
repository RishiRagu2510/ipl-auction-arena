// The Table A / Table B draw (README "Table A and Table B"; ROADMAP P4-01; docs/adr/0041). Made
// when a season is created, from a fresh seed stored in the season's rules (drawSeed), so it can be
// checked later. The previous season's champion and runner-up, once there are any, go into
// different tables. Stored in league.season_groups; the tournament module makes the fixtures.
import { randomInt } from 'node:crypto';
import { drawTables, type Tables } from '@arena/rules';
import type { SqlClient } from './sql';

const FRANCHISES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Draws and stores a season's tables (inside the transaction that creates the season). */
export async function drawSeasonTables(
  db: SqlClient,
  seasonId: string,
  leagueId: string,
  seasonNo: number,
  seed: number = randomInt(0, 2 ** 32),
): Promise<{ tables: Tables; seed: number }> {
  const prev = (
    await db.query<{ award: string; franchise_id: number | null }>(
      `SELECT a.award, a.franchise_id FROM league.season_awards a
         JOIN league.seasons s ON s.id = a.season_id
        WHERE s.league_id = $1 AND s.season_no = $2 AND a.award IN ('CHAMPION', 'RUNNER_UP')`,
      [leagueId, seasonNo - 1],
    )
  ).rows;
  const champion = prev.find((a) => a.award === 'CHAMPION')?.franchise_id ?? undefined;
  const runnerUp = prev.find((a) => a.award === 'RUNNER_UP')?.franchise_id ?? undefined;
  const tables = drawTables(
    FRANCHISES,
    seed,
    champion !== undefined && runnerUp !== undefined ? { champion, runnerUp } : {},
  );
  await db.query(
    `INSERT INTO league.season_groups (season_id, franchise_id, grp)
     SELECT $1, f, g FROM unnest($2::smallint[], $3::char[]) AS x(f, g)`,
    [
      seasonId,
      [...tables.A, ...tables.B],
      [...tables.A.map(() => 'A'), ...tables.B.map(() => 'B')],
    ],
  );
  await db.query(`UPDATE league.seasons SET ruleset = ruleset || $2::jsonb WHERE id = $1`, [
    seasonId,
    JSON.stringify({ drawSeed: seed }),
  ]);
  return { tables, seed };
}

/** A season's tables in draw order (the order the fixtures follow), or null before the draw. */
export async function seasonTables(db: SqlClient, seasonId: string): Promise<Tables | null> {
  const s = (
    await db.query<{ league_id: string; season_no: number; seed: string | null }>(
      `SELECT league_id, season_no, ruleset->>'drawSeed' AS seed FROM league.seasons WHERE id = $1`,
      [seasonId],
    )
  ).rows[0];
  if (!s?.seed) return null;
  const rows = (
    await db.query<{ franchise_id: number; grp: 'A' | 'B' }>(
      'SELECT franchise_id, grp FROM league.season_groups WHERE season_id = $1',
      [seasonId],
    )
  ).rows;
  if (rows.length !== 10) return null;
  // The stored groups are the truth; the seed gives back the draw order within each table.
  const prev = (
    await db.query<{ award: string; franchise_id: number | null }>(
      `SELECT a.award, a.franchise_id FROM league.season_awards a
         JOIN league.seasons p ON p.id = a.season_id
        WHERE p.league_id = $1 AND p.season_no = $2 AND a.award IN ('CHAMPION', 'RUNNER_UP')`,
      [s.league_id, s.season_no - 1],
    )
  ).rows;
  const champion = prev.find((a) => a.award === 'CHAMPION')?.franchise_id ?? undefined;
  const runnerUp = prev.find((a) => a.award === 'RUNNER_UP')?.franchise_id ?? undefined;
  const t = drawTables(
    FRANCHISES,
    Number(s.seed),
    champion !== undefined && runnerUp !== undefined ? { champion, runnerUp } : {},
  );
  const stored = (g: 'A' | 'B') =>
    new Set(rows.filter((r) => r.grp === g).map((r) => r.franchise_id));
  if (!t.A.every((f) => stored('A').has(f)) || !t.B.every((f) => stored('B').has(f)))
    throw new Error(`season ${seasonId}: stored tables do not match the draw seed`);
  return t;
}
