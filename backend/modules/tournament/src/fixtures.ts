// A season's league-stage fixtures (README "Tournament"; ROADMAP P4-01; docs/adr/0041), from the
// Table A/B draw (league module) with tournamentFixtures (@arena/rules). Made once per season.
import { type Fixture, type Tables, tournamentFixtures } from '@arena/rules';
import type { SqlClient } from './sql';

export interface StoredFixture extends Fixture {
  matchNo: number;
  status: 'SCHEDULED' | 'PLAYED' | 'NO_RESULT';
}

/** Creates the season's tournament and fixtures if they do not exist yet; safe to repeat. */
export async function createFixtures(
  db: SqlClient,
  seasonId: string,
  tables: Tables,
  meetings: 1 | 2,
): Promise<void> {
  const t = (
    await db.query<{ id: string }>(
      `INSERT INTO tournament.tournaments (season_id, group_meetings) VALUES ($1, $2)
       ON CONFLICT (season_id) DO NOTHING RETURNING id`,
      [seasonId, meetings],
    )
  ).rows[0];
  if (!t) return; // made already
  const fixtures = tournamentFixtures(tables, meetings);
  await db.query(
    `INSERT INTO tournament.fixtures (tournament_id, match_no, matchday, round, tbl, home, away)
     SELECT $1, x.n, x.d, x.r, x.t, x.h, x.a
       FROM unnest($2::smallint[], $3::smallint[], $4::smallint[], $5::char[], $6::smallint[], $7::smallint[])
         AS x(n, d, r, t, h, a)`,
    [
      t.id,
      fixtures.map((_, i) => i + 1),
      fixtures.map((f) => f.matchday),
      fixtures.map((f) => f.round),
      fixtures.map((f) => f.table),
      fixtures.map((f) => f.home),
      fixtures.map((f) => f.away),
    ],
  );
}

/** The season's league-stage fixtures in order, or null if none were made (playoffs: allFixtures). */
export async function seasonFixtures(
  db: SqlClient,
  seasonId: string,
): Promise<{ meetings: 1 | 2; fixtures: StoredFixture[] } | null> {
  const t = (
    await db.query<{ id: string; group_meetings: 1 | 2 }>(
      'SELECT id, group_meetings FROM tournament.tournaments WHERE season_id = $1',
      [seasonId],
    )
  ).rows[0];
  if (!t) return null;
  const { rows } = await db.query<{
    match_no: number;
    matchday: number;
    round: number;
    tbl: 'A' | 'B';
    home: number;
    away: number;
    status: StoredFixture['status'];
  }>(
    `SELECT match_no, matchday, round, tbl, home, away, status FROM tournament.fixtures
      WHERE tournament_id = $1 AND stage = 'LEAGUE' ORDER BY match_no`,
    [t.id],
  );
  return {
    meetings: t.group_meetings,
    fixtures: rows.map((r) => ({
      matchNo: r.match_no,
      matchday: r.matchday,
      round: r.round,
      table: r.tbl,
      home: r.home,
      away: r.away,
      status: r.status,
    })),
  };
}
