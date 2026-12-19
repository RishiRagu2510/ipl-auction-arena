// The season rollover (README "What happens at the end of a season"; ROADMAP P2-01; docs/adr/0029).
// The creator starts the next season: its kind from seasonKind, its purse from seasonPurse and a
// frozen copy of the league's rules; contracts carry over untouched, and retention opens.
// Until matches exist (Phase 4), the creator may end a season in the league stage without matches
// (owner decision, 18 December 2026); that step goes away when the tournament is built.
import { AUCTION_DEFAULTS, seasonKind, seasonPurse } from '@arena/rules';
import { drawSeasonTables } from './draw';
import { type LeagueDb, LeagueError } from './leagues';
import type { SqlClient } from './sql';

interface LeagueRow {
  owner_id: string;
  mega_every: number;
  mini_max_retentions: number;
  rtm_in_mini: boolean;
  retention_minutes: number;
  retention_default: string;
  bid_timer_seconds: number;
  lot_gap_seconds: number;
  accelerated_round: boolean;
  purse_base: number;
  purse_growth: number;
  group_meetings: number;
}

/** Locks the league row (one rollover at a time) and checks the creator. */
async function lockForCreator(tx: SqlClient, creatorId: string, leagueId: string) {
  const { rows } = await tx.query<LeagueRow>(
    `SELECT owner_id, mega_every, mini_max_retentions, rtm_in_mini, retention_minutes, retention_default,
            bid_timer_seconds, lot_gap_seconds, accelerated_round, purse_base, purse_growth, group_meetings
       FROM league.leagues WHERE id = $1 FOR UPDATE`,
    [leagueId],
  );
  const league = rows[0];
  if (!league) throw new LeagueError('NOT_FOUND');
  if (league.owner_id !== creatorId) throw new LeagueError('NOT_CREATOR');
  const season = (
    await tx.query<{ id: string; season_no: number; status: string }>(
      'SELECT id, season_no, status FROM league.seasons WHERE league_id = $1 ORDER BY season_no DESC LIMIT 1',
      [leagueId],
    )
  ).rows[0];
  if (!season) throw new LeagueError('NOT_FOUND');
  return { league, season };
}

/**
 * Ends the current season in the league stage without matches (only until Phase 4 builds the
 * tournament): COMPLETE then ARCHIVED at once, with no champion. Returns the season number.
 */
export function endSeasonWithoutMatches(
  db: LeagueDb,
  creatorId: string,
  leagueId: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    const { season } = await lockForCreator(tx, creatorId, leagueId);
    // During the league stage or the playoffs (P4-04): unplayed matches are dropped.
    if (season.status !== 'LEAGUE_STAGE' && season.status !== 'PLAYOFFS')
      throw new LeagueError('SEASON_NOT_OVER');
    await tx.query(
      `UPDATE league.seasons SET status = 'ARCHIVED', completed_at = now(),
              ruleset = ruleset || '{"endedWithoutMatches": true}'::jsonb
        WHERE id = $1`,
      [season.id],
    );
    return season.season_no;
  });
}

export interface NewSeason {
  seasonId: string;
  seasonNo: number;
  kind: 'MEGA' | 'MINI';
  purse: number;
  phase: 'RETENTION';
  /** When the retention window closes (epoch ms). */
  retentionDeadline: number;
  maxRetentions: number;
}

/**
 * Creates the next season once the current one is archived. Contracts are not touched: squads
 * carry over until retention closes (P2-02). `extra` joins the frozen ruleset (such as the
 * ratings version, from the catalog).
 */
export function startNextSeason(
  db: LeagueDb,
  creatorId: string,
  leagueId: string,
  extra: Record<string, unknown> = {},
): Promise<NewSeason> {
  return db.transaction(async (tx) => {
    const { league: l, season } = await lockForCreator(tx, creatorId, leagueId);
    if (season.status !== 'ARCHIVED') throw new LeagueError('SEASON_NOT_OVER');
    const seasonNo = season.season_no + 1;
    const kind = seasonKind(seasonNo, l.mega_every);
    const purse = seasonPurse(seasonNo, l.purse_base, l.purse_growth);
    const ruleset = {
      kind,
      purse,
      megaEvery: l.mega_every,
      miniMaxRetentions: l.mini_max_retentions,
      rtmInMini: l.rtm_in_mini,
      retentionMinutes: l.retention_minutes,
      retentionDefault: l.retention_default,
      bidTimerSeconds: l.bid_timer_seconds,
      lotGapSeconds: l.lot_gap_seconds,
      acceleratedRound: l.accelerated_round,
      purseBase: l.purse_base,
      purseGrowth: l.purse_growth,
      groupMeetings: l.group_meetings,
      minSquad: AUCTION_DEFAULTS.minSquad,
      maxSquad: AUCTION_DEFAULTS.maxSquad,
      maxOverseas: AUCTION_DEFAULTS.maxOverseas,
      minBasePrice: AUCTION_DEFAULTS.minBasePrice,
      ...extra,
    };
    const { rows } = await tx.query<{ id: string; retention_deadline: Date }>(
      `INSERT INTO league.seasons (league_id, season_no, kind, status, purse, ruleset, retention_deadline)
       VALUES ($1, $2, $3, 'RETENTION', $4, $5, now() + make_interval(mins => $6))
       RETURNING id, retention_deadline`,
      [leagueId, seasonNo, kind, purse, JSON.stringify(ruleset), l.retention_minutes],
    );
    const row = rows[0] as { id: string; retention_deadline: Date };
    // Table A and Table B for the new season (P4-01).
    await drawSeasonTables(tx, row.id, leagueId, seasonNo);
    // The retention window opens with the season (P2-02).
    return {
      seasonId: row.id,
      seasonNo,
      kind,
      purse,
      phase: 'RETENTION',
      retentionDeadline: row.retention_deadline.getTime(),
      maxRetentions: kind === 'MINI' ? l.mini_max_retentions : 6,
    };
  });
}
