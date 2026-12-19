// League settings (README "League settings"; ROADMAP P3-01; docs/adr/0037). Owner decisions,
// 19 Dec 2026: the creator may change every setting at any time; a season keeps the rules frozen
// when it was created (or, for season 1, when its auction started), so a change applies from the
// next season on. The contract checks each value's range; the database checks them again.
import type { LeagueSettings } from '@arena/contracts';
import { LeagueError } from './leagues';
import type { SqlClient } from './sql';

const COLUMN = {
  megaEvery: 'mega_every',
  bidTimerSeconds: 'bid_timer_seconds',
  lotGapSeconds: 'lot_gap_seconds',
  acceleratedRound: 'accelerated_round',
  miniMaxRetentions: 'mini_max_retentions',
  rtmInMini: 'rtm_in_mini',
  retentionMinutes: 'retention_minutes',
  retentionDefault: 'retention_default',
  purseBase: 'purse_base',
  purseGrowth: 'purse_growth',
  groupMeetings: 'group_meetings',
} as const satisfies Record<keyof LeagueSettings, string>;
const KEYS = Object.keys(COLUMN) as (keyof LeagueSettings)[];

export async function leagueSettings(
  db: SqlClient,
  leagueId: string,
): Promise<LeagueSettings | null> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT ${KEYS.map((k) => `${COLUMN[k]} AS "${k}"`).join(', ')} FROM league.leagues WHERE id = $1`,
    [leagueId],
  );
  return (rows[0] as LeagueSettings | undefined) ?? null;
}

/** The creator changes some settings; returns them all. */
export async function updateLeagueSettings(
  db: SqlClient,
  userId: string,
  leagueId: string,
  patch: { [K in keyof LeagueSettings]?: LeagueSettings[K] | undefined },
): Promise<LeagueSettings> {
  const owner = (
    await db.query<{ owner_id: string }>('SELECT owner_id FROM league.leagues WHERE id = $1', [
      leagueId,
    ])
  ).rows[0];
  if (!owner) throw new LeagueError('NOT_FOUND');
  if (owner.owner_id !== userId) throw new LeagueError('NOT_CREATOR');
  const keys = KEYS.filter((k) => patch[k] !== undefined);
  if (keys.length)
    await db.query(
      `UPDATE league.leagues SET ${keys.map((k, i) => `${COLUMN[k]} = $${i + 2}`).join(', ')} WHERE id = $1`,
      [leagueId, ...keys.map((k) => patch[k])],
    );
  return (await leagueSettings(db, leagueId)) as LeagueSettings;
}
