// The league stage's tables and fixtures (ROADMAP P4-01; docs/adr/0041). The league module draws
// Table A and Table B when it creates a season; this makes the fixtures from that draw. Safe to
// repeat, and run again on reading, so a season never lacks them.
import { seasonTables } from '@arena/league';
import { createFixtures, seasonFixtures } from '@arena/tournament';
import type { Db } from '../db/client';

export async function ensureSeasonFixtures(db: Db, seasonId: string) {
  const tables = await seasonTables(db, seasonId);
  if (!tables) return null;
  const meetings = (
    await db.query<{ m: number | null }>(
      `SELECT (ruleset->>'groupMeetings')::int AS m FROM league.seasons WHERE id = $1`,
      [seasonId],
    )
  ).rows[0]?.m;
  await createFixtures(db, seasonId, tables, meetings === 2 ? 2 : 1);
  const f = await seasonFixtures(db, seasonId);
  return f ? { tables, ...f } : null;
}
