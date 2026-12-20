// Matchdays under load (ROADMAP P7-01; docs/adr/0055): many leagues play a whole season at once,
// lineups, ready checks and simulated matches, with their owners in the room chatting and reading
// the table and history. Squads are real players from players.csv (as in the server tests), each
// league with two human owners and eight bots. An optional drill runs during the season (a kill
// or a restart). Pass: every season completes and is archived with all its matches, results and
// stats stored once; every member saw every room event exactly once; no server error; API reply
// times are reported (p95 under 500 ms is the check; owner decision, 20 December 2026).
import { readFileSync } from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import pg from 'pg';
import { type League, makeLeagues } from '../accounts';
import { MatchdayOwner, newStats } from '../matchday-owner';
import { summary } from '../measure';
import type { Stack } from '../stack';
import { closeAll, enterAll, report, sleep } from './common';

const players = readFileSync(new URL('../../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return { id: Number(c[0]), base: Number(c[12]), overseas: c[3] === 'Y' };
  });
const SQUADS = (() => {
  const overseas = players.filter((p) => p.overseas);
  const home = players.filter((p) => !p.overseas);
  return Array.from({ length: 10 }, (_, f) => [
    ...overseas.slice(f * 6, f * 6 + 6),
    ...home.slice(f * 13, f * 13 + 13),
  ]);
})();

/** Gives every league its squads and moves its season 1 to the league stage. */
export async function readyForMatches(databaseUrl: string, leagues: League[]) {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    for (const l of leagues) {
      await db.query('BEGIN');
      for (let f = 1; f <= 10; f++) {
        const squad = SQUADS[f - 1] ?? [];
        await db.query(
          `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source)
           SELECT $1, $2, x.id, 1, x.price, 'AUCTION' FROM unnest($3::bigint[], $4::int[]) AS x(id, price)`,
          [l.leagueId, f, squad.map((p) => p.id), squad.map((p) => p.base)],
        );
      }
      await db.query(`UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE league_id = $1`, [
        l.leagueId,
      ]);
      await db.query('COMMIT');
    }
  } finally {
    await db.end();
  }
}

/** What PostgreSQL kept for each league's season 1. */
export async function verifySeasons(databaseUrl: string, leagues: League[]) {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const problems: string[] = [];
    let archived = 0;
    let matches = 0;
    for (const l of leagues) {
      const s = (
        await db.query<{ id: string; status: string }>(
          'SELECT id, status FROM league.seasons WHERE league_id = $1 AND season_no = 1',
          [l.leagueId],
        )
      ).rows[0];
      if (!s) {
        problems.push(`${l.leagueId}: no season`);
        continue;
      }
      if (s.status === 'ARCHIVED') archived++;
      else problems.push(`${l.leagueId}: season ${s.status}`);
      const n = await db.query<{ results: string; distinct_no: string }>(
        `SELECT count(*) AS results, count(DISTINCT r.match_no) AS distinct_no
           FROM tournament.results r JOIN tournament.tournaments t ON t.id = r.tournament_id
          WHERE t.season_id = $1`,
        [s.id],
      );
      const results = Number(n.rows[0]?.results);
      matches += results;
      // 20 league matches and 4 playoff matches, each stored once.
      if (results !== 24 || Number(n.rows[0]?.distinct_no) !== 24)
        problems.push(`${l.leagueId}: ${results} results`);
      const stats = await db.query<{ apps: string }>(
        'SELECT coalesce(sum(matches), 0) AS apps FROM league.league_player_season_stats WHERE season_id = $1',
        [s.id],
      );
      // Every match: two XIs (22), plus any Impact substitutes who came on.
      if (Number(stats.rows[0]?.apps) < 24 * 22)
        problems.push(`${l.leagueId}: ${stats.rows[0]?.apps} appearances`);
      const archive = await db.query('SELECT 1 FROM league.season_archives WHERE season_id = $1', [
        s.id,
      ]);
      if (s.status === 'ARCHIVED' && archive.rows.length !== 1)
        problems.push(`${l.leagueId}: no archive file`);
    }
    return { archived, matches, problems };
  } finally {
    await db.end();
  }
}

export async function seasonsDone(databaseUrl: string, leagues: League[]): Promise<number> {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const r = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM league.seasons WHERE league_id = ANY($1::uuid[]) AND season_no = 1 AND status = 'ARCHIVED'`,
      [leagues.map((l) => l.leagueId)],
    );
    return Number(r.rows[0]?.n);
  } catch {
    return -1; // PostgreSQL may be restarting (drills)
  } finally {
    await db.end().catch(() => {});
  }
}

export interface MatchdayRun {
  leagues: League[];
  start(): Promise<void>;
  waitDone(timeoutMs: number): Promise<boolean>;
  /**
   * outage: when a drill's failure lasted (ms since the epoch); a request in flight then may fail
   * and is reported, but only failures outside it fail the check.
   */
  finish(outage?: {
    from: number;
    to: number;
  }): Promise<Record<string, unknown> & { checks: Record<string, boolean> }>;
}

/** Sets up `count` leagues for matchdays; start() begins every season. */
export async function prepareMatchdays(
  stack: Stack,
  count: number,
  run: string,
): Promise<MatchdayRun> {
  const leagues = await makeLeagues(stack.http.url, stack.codes, `${run}m`, count, 2);
  await readyForMatches(stack.env.DATABASE_URL as string, leagues);
  return matchdayRun(stack, leagues, true);
}

/** The owners come back to leagues whose seasons are already running (P7-02 restore drill). */
export function resumeMatchdays(stack: Stack, leagues: League[]): Promise<MatchdayRun> {
  return matchdayRun(stack, leagues, false);
}

async function matchdayRun(
  stack: Stack,
  leagues: League[],
  startSeasons: boolean,
): Promise<MatchdayRun> {
  const runs = await enterAll(stack, leagues, 2);
  const stats = newStats();
  const owners: MatchdayOwner[] = [];
  const lag = monitorEventLoopDelay({ resolution: 10 });
  // The HTTP process's own responsiveness: /healthz touches no database, so a slow one means the
  // process's event loop is busy, not that PostgreSQL is.
  const health: number[] = [];
  let probing = false;
  const probe = async () => {
    probing = true;
    while (probing) {
      const t = Date.now();
      await fetch(`${stack.http.url}/healthz`).catch(() => {});
      health.push(Date.now() - t);
      await sleep(250);
    }
  };
  let finished = false;
  const playing: Promise<void>[] = [];
  return {
    leagues,
    async start() {
      stack.cpu();
      lag.enable();
      void probe();
      for (const [i, l] of leagues.entries()) {
        for (const [k, m] of l.members.entries()) {
          const o = new MatchdayOwner(
            stack.http.url,
            m.cookie,
            l.leagueId,
            runs[i]?.clients[k] as never,
            stats,
          );
          owners.push(o);
          const seasonId = await o.seasonId();
          if (!seasonId) throw new Error('no season');
          if (k === 0 && startSeasons) {
            const res = await fetch(`${stack.http.url}/api/seasons/${seasonId}/matches/start`, {
              method: 'POST',
              headers: { cookie: m.cookie, origin: stack.http.url },
            });
            if (res.status !== 204)
              throw new Error(`start failed: ${res.status} ${await res.text()}`);
          }
          playing.push(o.play(seasonId, () => finished));
        }
      }
    },
    async waitDone(timeoutMs) {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if ((await seasonsDone(stack.env.DATABASE_URL as string, leagues)) === leagues.length)
          return true;
        await sleep(3000);
      }
      return false;
    },
    async finish(outage) {
      finished = true;
      const serverCpuPct = stack.cpu();
      lag.disable();
      probing = false;
      for (const o of owners) o.stop();
      await Promise.all(playing);
      closeAll(runs);
      const r = report(runs);
      const seasons = await verifySeasons(stack.env.DATABASE_URL as string, leagues);
      const api = Object.fromEntries([...stats.ms].map(([k, v]) => [k, summary(v)]));
      const all = [...stats.ms.values()].flat();
      // A request caught in flight by the failure itself (up to 2 s after it ends) is allowed.
      const outside = stats.failures.filter(
        (f) => !outage || f.at < outage.from || f.at > outage.to + 2_000,
      );
      const s = summary(all);
      return {
        leagues: leagues.length,
        members: r.clients,
        serverCpuPct,
        httpHealthzMs: summary(health),
        runnerDelayMs: {
          p50: lag.percentile(50) / 1e6,
          p99: lag.percentile(99) / 1e6,
          max: lag.max / 1e6,
        },
        apiMs: api,
        apiAllMs: s,
        refused: Object.fromEntries(stats.refused),
        failures: stats.failures.slice(0, 20).map((f) => f.what),
        failureCount: stats.failures.length,
        failuresOutsideOutage: outside.length,
        lineups: owners.reduce((n, o) => n + o.lineups, 0),
        readies: owners.reduce((n, o) => n + o.readies, 0),
        chats: owners.reduce((n, o) => n + o.chats, 0),
        eventGaps: r.eventGaps,
        eventRepeats: r.eventRepeats,
        errors: r.errors,
        reconnects: r.reconnects,
        seasons,
        checks: {
          'every season archived with 24 matches, stats and its file':
            seasons.problems.length === 0,
          'owners submitted lineups and pressed ready':
            owners.some((o) => o.lineups > 0) && owners.some((o) => o.readies > 0),
          'no missed events': r.eventGaps === 0,
          'no repeated events': r.eventRepeats === 0,
          'no server errors': outside.length === 0,
          // Owner decision (20 December 2026): p95 under 500 ms at 100 leagues on the build machine.
          'API p95 under 500 ms': (s.p95 ?? Infinity) < 500,
        },
      };
    },
  };
}

export async function matchdays(
  stack: Stack,
  o: { leagues: number; run: string; drill?: (elapsedMs: number) => Promise<void> },
) {
  const m = await prepareMatchdays(stack, o.leagues, o.run);
  await m.start();
  const started = Date.now();
  const drill = o.drill?.(0) ?? Promise.resolve();
  const done = await m.waitDone(20 * 60_000);
  await drill;
  const result = await m.finish();
  return {
    scenario: 'matchdays',
    seconds: Math.round((Date.now() - started) / 1000),
    ...result,
    checks: { ...result.checks, 'finished in time': done },
  };
}
