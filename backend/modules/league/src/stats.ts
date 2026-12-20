// The Arena record in the database (ROADMAP P5-01; docs/adr/0049): one row per player per season,
// added to after every match and fixed once the season is archived (README "Frozen per season").
import { addStats, careerStats, type PlayerStats } from '@arena/rules';
import type { SqlClient } from './sql';

type Row = {
  player_id: string;
  franchise_id: number;
  matches: number;
  bat_innings: number;
  not_outs: number;
  runs: number;
  balls_faced: number;
  highest_score: number;
  highest_not_out: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  bowl_innings: number;
  balls_bowled: number;
  runs_conceded: number;
  wickets: number;
  maidens: number;
  best_wickets: number;
  best_runs: number;
  four_wickets: number;
  five_wickets: number;
  mvp_points: number;
};
const COLUMNS =
  'player_id, franchise_id, matches, bat_innings, not_outs, runs, balls_faced, highest_score, highest_not_out, fours, sixes, fifties, hundreds, bowl_innings, balls_bowled, runs_conceded, wickets, maidens, best_wickets, best_runs, four_wickets, five_wickets, mvp_points';

const statsOf = (r: Row): PlayerStats => ({
  playerId: Number(r.player_id),
  franchiseId: r.franchise_id,
  matches: r.matches,
  batInnings: r.bat_innings,
  notOuts: r.not_outs,
  runs: r.runs,
  ballsFaced: r.balls_faced,
  highestScore: r.highest_score,
  highestNotOut: r.highest_not_out,
  fours: r.fours,
  sixes: r.sixes,
  fifties: r.fifties,
  hundreds: r.hundreds,
  bowlInnings: r.bowl_innings,
  ballsBowled: r.balls_bowled,
  runsConceded: r.runs_conceded,
  wickets: r.wickets,
  maidens: r.maidens,
  bestWickets: r.best_wickets,
  bestRuns: r.best_runs,
  fourWickets: r.four_wickets,
  fiveWickets: r.five_wickets,
  mvpTenths: r.mvp_points,
});

/**
 * Adds one match's figures to the season's rows (inside the transaction that stores the match).
 * Refused once the season is complete or archived: a past season's record never changes.
 */
export async function addMatchStats(
  db: SqlClient,
  leagueId: string,
  seasonId: string,
  stats: PlayerStats[],
): Promise<void> {
  const status = (
    await db.query<{ status: string }>(
      'SELECT status FROM league.seasons WHERE id = $1 AND league_id = $2',
      [seasonId, leagueId],
    )
  ).rows[0]?.status;
  if (status !== 'LEAGUE_STAGE' && status !== 'PLAYOFFS')
    throw new Error(`season ${seasonId} is ${status ?? 'missing'}: its stats are fixed`);
  if (!stats.length) return;
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM league.league_player_season_stats
      WHERE season_id = $1 AND player_id = ANY($2::bigint[]) FOR UPDATE`,
    [seasonId, stats.map((s) => s.playerId)],
  );
  const had = new Map(rows.map((r) => [Number(r.player_id), statsOf(r)]));
  const all = stats.map((add) => {
    const before = had.get(add.playerId);
    return before ? addStats(before, add) : add;
  });
  // One statement for the whole match (about 23 players).
  const col = <K extends keyof PlayerStats>(k: K) => all.map((x) => x[k]);
  await db.query(
    `INSERT INTO league.league_player_season_stats (league_id, season_id, ${COLUMNS})
     SELECT $1, $2, x.*
       FROM unnest($3::bigint[], $4::smallint[], $5::smallint[], $6::smallint[], $7::smallint[],
                   $8::int[], $9::int[], $10::smallint[], $11::boolean[], $12::smallint[], $13::smallint[],
                   $14::smallint[], $15::smallint[], $16::smallint[], $17::int[], $18::int[], $19::smallint[],
                   $20::smallint[], $21::smallint[], $22::smallint[], $23::smallint[], $24::smallint[], $25::int[]) AS x
     ON CONFLICT (season_id, player_id) DO UPDATE SET
       franchise_id = EXCLUDED.franchise_id, matches = EXCLUDED.matches, bat_innings = EXCLUDED.bat_innings,
       not_outs = EXCLUDED.not_outs, runs = EXCLUDED.runs, balls_faced = EXCLUDED.balls_faced,
       highest_score = EXCLUDED.highest_score, highest_not_out = EXCLUDED.highest_not_out,
       fours = EXCLUDED.fours, sixes = EXCLUDED.sixes, fifties = EXCLUDED.fifties, hundreds = EXCLUDED.hundreds,
       bowl_innings = EXCLUDED.bowl_innings, balls_bowled = EXCLUDED.balls_bowled,
       runs_conceded = EXCLUDED.runs_conceded, wickets = EXCLUDED.wickets, maidens = EXCLUDED.maidens,
       best_wickets = EXCLUDED.best_wickets, best_runs = EXCLUDED.best_runs,
       four_wickets = EXCLUDED.four_wickets, five_wickets = EXCLUDED.five_wickets, mvp_points = EXCLUDED.mvp_points`,
    [
      leagueId,
      seasonId,
      col('playerId'),
      col('franchiseId'),
      col('matches'),
      col('batInnings'),
      col('notOuts'),
      col('runs'),
      col('ballsFaced'),
      col('highestScore'),
      col('highestNotOut'),
      col('fours'),
      col('sixes'),
      col('fifties'),
      col('hundreds'),
      col('bowlInnings'),
      col('ballsBowled'),
      col('runsConceded'),
      col('wickets'),
      col('maidens'),
      col('bestWickets'),
      col('bestRuns'),
      col('fourWickets'),
      col('fiveWickets'),
      col('mvpTenths'),
    ],
  );
}

/** A season's records, by player. */
export async function seasonStats(db: SqlClient, seasonId: string): Promise<PlayerStats[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM league.league_player_season_stats WHERE season_id = $1 ORDER BY player_id`,
    [seasonId],
  );
  return rows.map(statsOf);
}

/** A player's record in this league, season by season (oldest first). */
export async function playerSeasons(
  db: SqlClient,
  leagueId: string,
  playerId: number,
): Promise<Array<{ seasonNo: number; seasonId: string; stats: PlayerStats }>> {
  const { rows } = await db.query<Row & { season_no: number; season_id: string }>(
    `SELECT s.season_no, st.season_id, ${COLUMNS.split(', ')
      .map((c) => `st.${c}`)
      .join(', ')}
       FROM league.league_player_season_stats st JOIN league.seasons s ON s.id = st.season_id
      WHERE st.league_id = $1 AND st.player_id = $2 ORDER BY s.season_no`,
    [leagueId, playerId],
  );
  return rows.map((r) => ({ seasonNo: r.season_no, seasonId: r.season_id, stats: statsOf(r) }));
}

/** A record as shown: the figures without the ids. */
export type StatLineOf = Omit<PlayerStats, 'playerId' | 'franchiseId'>;
const lineOf = (s: PlayerStats): StatLineOf => {
  const { playerId: _p, franchiseId: _f, ...rest } = s;
  return rest;
};

/**
 * The Arena record of these players (P5-02): their figures in this league's archived seasons only
 * (an archived season never changes, so every owner sees the same numbers). Players with no
 * Arena match are left out.
 */
export async function arenaRecords(
  db: SqlClient,
  leagueId: string,
  playerIds: number[],
): Promise<
  Map<
    number,
    { career: StatLineOf; seasons: Array<StatLineOf & { seasonNo: number; franchiseId: number }> }
  >
> {
  const { rows } = await db.query<Row & { season_no: number }>(
    `SELECT s.season_no, ${COLUMNS.split(', ')
      .map((c) => `st.${c}`)
      .join(', ')}
       FROM league.league_player_season_stats st JOIN league.seasons s ON s.id = st.season_id
      WHERE st.league_id = $1 AND st.player_id = ANY($2::bigint[]) AND s.status = 'ARCHIVED'
      ORDER BY st.player_id, s.season_no`,
    [leagueId, playerIds],
  );
  const by = new Map<number, Array<{ seasonNo: number; stats: PlayerStats }>>();
  for (const r of rows) {
    const list = by.get(Number(r.player_id)) ?? [];
    list.push({ seasonNo: r.season_no, stats: statsOf(r) });
    by.set(Number(r.player_id), list);
  }
  const out = new Map<
    number,
    { career: StatLineOf; seasons: Array<StatLineOf & { seasonNo: number; franchiseId: number }> }
  >();
  for (const [id, list] of by) {
    const career = careerStats(list.map((x) => x.stats)) as PlayerStats;
    out.set(id, {
      career: lineOf(career),
      seasons: list.map((x) => ({
        seasonNo: x.seasonNo,
        franchiseId: x.stats.franchiseId,
        ...lineOf(x.stats),
      })),
    });
  }
  return out;
}

/** A season's state as a career page shows it: finished (archived) or still being played. */
export type CareerSeason = StatLineOf & {
  seasonNo: number;
  franchiseId: number;
  finished: boolean;
};

/**
 * A player's career in this league (P5-03; docs/adr/0051): every season he played, the season
 * being played included (owner decision: shown and marked, so it changes after each match).
 * Null when he has no Arena match.
 */
export async function playerCareer(
  db: SqlClient,
  leagueId: string,
  playerId: number,
): Promise<{ career: StatLineOf; seasons: CareerSeason[] } | null> {
  const { rows } = await db.query<Row & { season_no: number; status: string }>(
    `SELECT s.season_no, s.status, ${COLUMNS.split(', ')
      .map((c) => `st.${c}`)
      .join(', ')}
       FROM league.league_player_season_stats st JOIN league.seasons s ON s.id = st.season_id
      WHERE st.league_id = $1 AND st.player_id = $2 ORDER BY s.season_no`,
    [leagueId, playerId],
  );
  if (rows.length === 0) return null;
  const all = rows.map(statsOf);
  return {
    career: lineOf(careerStats(all) as PlayerStats),
    seasons: rows.map((r, i) => ({
      seasonNo: r.season_no,
      franchiseId: r.franchise_id,
      finished: r.status === 'ARCHIVED',
      ...lineOf(all[i] as PlayerStats),
    })),
  };
}

/** One player's contracts in this league, oldest first (to_season null: still with the team). */
export async function playerContracts(
  db: SqlClient,
  leagueId: string,
  playerId: number,
): Promise<
  Array<{
    franchiseId: number;
    fromSeason: number;
    toSeason: number | null;
    price: number;
    source: 'AUCTION' | 'ACCELERATED' | 'RETAINED' | 'RTM' | 'FILL' | 'TRADE';
  }>
> {
  const { rows } = await db.query<{
    franchise_id: number;
    from_season: number;
    to_season: number | null;
    price: number;
    source: 'AUCTION' | 'ACCELERATED' | 'RETAINED' | 'RTM' | 'FILL' | 'TRADE';
  }>(
    `SELECT franchise_id, from_season, to_season, price, source FROM league.contracts
      WHERE league_id = $1 AND player_id = $2 ORDER BY from_season, id`,
    [leagueId, playerId],
  );
  return rows.map((r) => ({
    franchiseId: r.franchise_id,
    fromSeason: r.from_season,
    toSeason: r.to_season,
    price: r.price,
    source: r.source,
  }));
}

/**
 * Every player who has played in this league, with the totals the players list sorts by (P5-03):
 * all seasons, the one being played included; his latest team.
 */
export async function leagueCareers(
  db: SqlClient,
  leagueId: string,
): Promise<
  Array<{
    playerId: number;
    franchiseId: number;
    seasons: number;
    matches: number;
    runs: number;
    wickets: number;
    sixes: number;
    mvpTenths: number;
  }>
> {
  const { rows } = await db.query<{
    player_id: string;
    franchise_id: number;
    seasons: number;
    matches: number;
    runs: number;
    wickets: number;
    sixes: number;
    mvp: number;
  }>(
    `SELECT st.player_id,
            (array_agg(st.franchise_id ORDER BY s.season_no DESC))[1] AS franchise_id,
            count(*)::int AS seasons, sum(st.matches)::int AS matches, sum(st.runs)::int AS runs,
            sum(st.wickets)::int AS wickets, sum(st.sixes)::int AS sixes,
            sum(st.mvp_points)::int AS mvp
       FROM league.league_player_season_stats st JOIN league.seasons s ON s.id = st.season_id
      WHERE st.league_id = $1
      GROUP BY st.player_id ORDER BY st.player_id`,
    [leagueId],
  );
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    franchiseId: r.franchise_id,
    seasons: r.seasons,
    matches: r.matches,
    runs: r.runs,
    wickets: r.wickets,
    sixes: r.sixes,
    mvpTenths: r.mvp,
  }));
}
