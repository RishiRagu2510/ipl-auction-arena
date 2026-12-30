// History screens for matches (README "History"; ROADMAP P4-08; docs/adr/0048): a played match's
// scorecard and ball-by-ball, read from the database while the season runs and from its archive
// file once archived (P4-06); and the league's trophy cabinet. Members only. Only this league's
// own matches: never real IPL statistics.
import { playersById } from '@arena/catalog';
import type { MatchSummary, Scorecard, TrophyCabinet } from '@arena/contracts';
import { leagueSeasons, memberFranchise, seasonAwards, seasonInfo } from '@arena/league';
import type { BallEvent, MatchResult } from '@arena/sim-engine';
import {
  allFixtures,
  matchCard,
  matchdayLineups,
  resultSummaries,
  tournamentOf,
} from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { ObjectStore } from '../storage/object-store';
import { readSeasonArchive } from './archive';
import { bestPlayer } from './player-of-match';

/** A ball as the scorecard shows it: runs off the bat, W, or the extra ("1wd", "4nb", "2lb"). */
export function ballText(e: BallEvent): string {
  if (e.wicket) return 'W';
  if (e.extras.wides) return `${e.extras.wides}wd`;
  if (e.extras.noballs) return `${e.batRuns ? e.batRuns : ''}nb`;
  if (e.extras.byes) return `${e.extras.byes}b`;
  if (e.extras.legbyes) return `${e.extras.legbyes}lb`;
  return String(e.batRuns);
}

const BOWLER_KINDS = new Set([
  'bowled',
  'caught',
  'caught and bowled',
  'lbw',
  'stumped',
  'hit wicket',
]);

/**
 * How a batter was out: "b X", "c & b X", "caught b X", "lbw b X"; a run out (or retired,
 * obstructing) names no bowler. The simulator names no fielders, so a catch shows no catcher.
 */
export function howOut(kind: string, bowler: string): string {
  if (!BOWLER_KINDS.has(kind)) return kind;
  if (kind === 'bowled') return `b ${bowler}`;
  if (kind === 'caught and bowled') return `c & b ${bowler}`;
  return `${kind} b ${bowler}`;
}

const runsOf = (e: BallEvent) =>
  e.batRuns + e.extras.wides + e.extras.noballs + e.extras.byes + e.extras.legbyes;

async function member(db: Db, seasonId: string, userId: string) {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  if ((await memberFranchise(db, info.leagueId, userId)) === null)
    throw new HttpError('NOT_A_MEMBER');
  return info;
}

/** Members: one played match's full scorecard and ball-by-ball. */
export async function scorecard(
  db: Db,
  store: ObjectStore | undefined,
  seasonId: string,
  matchNo: number,
  userId: string,
): Promise<Scorecard> {
  const info = await member(db, seasonId, userId);
  const tournamentId = await tournamentOf(db, seasonId);
  if (!tournamentId) throw new HttpError('NOT_FOUND');
  const f = (await allFixtures(db, tournamentId)).find((x) => x.matchNo === matchNo);
  const summary = (await resultSummaries<MatchSummary>(db, tournamentId)).find(
    (m) => m.matchNo === matchNo,
  );
  if (!f || !summary) throw new HttpError('NOT_FOUND');
  // The ball-by-ball: in the database until the season's archive file takes it (P4-06).
  let card = (await matchCard<MatchResult>(db, tournamentId, matchNo))?.card ?? null;
  if (!card && store) {
    const file = await readSeasonArchive(db, store, seasonId);
    card =
      (file?.matches.find((m) => m.matchNo === matchNo)?.card as MatchResult | undefined) ?? null;
  }
  if (!card) throw new HttpError('NOT_FOUND');
  const lineups = await matchdayLineups(db, tournamentId, f.matchday);
  const ids = new Set<number>();
  for (const inn of card.innings) {
    for (const l of inn.batting) ids.add(l.playerId);
    for (const b of inn.bowling) ids.add(b.playerId);
  }
  for (const l of lineups.values())
    for (const id of [...l.battingOrder, ...l.substitutes]) ids.add(id);
  const info2 = await playersById(db, [...ids]);
  const named = (id: number) => ({ playerId: id, name: info2.get(id)?.name ?? `Player ${id}` });
  const nameOf = (id: number) => named(id).name;
  const best = bestPlayer(card, nameOf);
  // Stars' bonuses in the 20 overs a side (docs/adr/0085).
  const bonuses = card.events.flatMap(({ innings, over, ...e }) => [
    ...(e.danger ? [{ player: named(e.bowler), kind: 'DANGER' as const, innings, over }] : []),
    ...(e.dropped ? [{ player: named(e.batter), kind: 'DROPPED' as const, innings, over }] : []),
  ]);
  return {
    seasonNo: info.seasonNo,
    matchNo,
    matchday: f.matchday,
    stage: f.stage,
    table: f.table,
    home: f.home,
    away: f.away,
    toss: card.toss,
    summary,
    ...(best ? { playerOfMatch: best } : {}),
    captains: [f.home, f.away].map((franchiseId) => {
      const l = lineups.get(franchiseId);
      return {
        franchiseId,
        captain: l ? named(l.captainId) : null,
        keeper: l ? named(l.keeperId) : null,
      };
    }),
    innings: card.innings.map((inn, i) => {
      const events = card.events.filter((e) => e.innings === i + 1);
      const l = lineups.get(inn.franchiseId);
      const swap = card.impact.find((s) => s.franchiseId === inn.franchiseId);
      const xi = l
        ? [...l.battingOrder.filter((id) => id !== swap?.out), ...(swap ? [swap.in] : [])]
        : [];
      const overs = [...new Set(events.map((e) => e.over))];
      return {
        franchiseId: inn.franchiseId,
        runs: inn.runs,
        wickets: inn.wickets,
        balls: inn.legalBalls,
        extras: inn.extras,
        batting: inn.batting.map((b) => ({
          ...named(b.playerId),
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          out: b.out ? howOut(b.out.kind, nameOf(b.out.bowler)) : null,
        })),
        didNotBat: xi.filter((id) => !inn.batting.some((b) => b.playerId === id)).map(named),
        bowling: inn.bowling.map((b) => ({
          ...named(b.playerId),
          balls: b.legalBalls,
          runs: b.runs,
          wickets: b.wickets,
          wides: b.wides,
          noballs: b.noballs,
        })),
        fallOfWickets: inn.fallOfWickets.map((w) => ({
          wicket: w.wicket,
          runs: w.runs,
          balls: w.legalBalls,
          player: named(w.playerOut),
        })),
        overs: overs.map((over) => {
          const balls = events.filter((e) => e.over === over);
          return {
            over,
            bowler: named(balls[0]?.bowler ?? 0),
            balls: balls.map(ballText),
            runs: balls.reduce((t, e) => t + runsOf(e), 0),
          };
        }),
      };
    }),
    impact: card.impact.map((s) => ({
      franchiseId: s.franchiseId,
      in: named(s.in),
      out: named(s.out),
      innings: s.innings,
      over: s.over,
      ...(s.ball === undefined ? {} : { afterWicket: true }),
    })),
    ...(bonuses.length ? { bonuses } : {}),
    superOvers: card.superOvers.map((so) => ({
      innings: so.innings.map((inn, i) => ({
        franchiseId: inn.franchiseId,
        runs: inn.runs,
        wickets: inn.wickets,
        balls: so.events.filter((e) => e.innings === i + 1).map(ballText),
      })),
    })),
  };
}

/** Members: every archived season's awards, and titles by franchise (the trophy cabinet). */
export async function trophyCabinet(
  db: Db,
  leagueId: string,
  userId: string,
): Promise<TrophyCabinet> {
  if ((await memberFranchise(db, leagueId, userId)) === null) throw new HttpError('NOT_A_MEMBER');
  const seasons = [];
  for (const s of [...(await leagueSeasons(db, leagueId))].reverse()) {
    if (s.phase !== 'ARCHIVED') continue;
    const awards = await seasonAwards(db, s.seasonId);
    seasons.push({ seasonNo: s.seasonNo, awards });
  }
  const names = await playersById(
    db,
    seasons.flatMap((s) => s.awards.flatMap((a) => (a.playerId === null ? [] : [a.playerId]))),
  );
  const count = new Map<number, { champion: number; runnerUp: number }>();
  for (const s of seasons)
    for (const a of s.awards) {
      if (a.award !== 'CHAMPION' && a.award !== 'RUNNER_UP') continue;
      const c = count.get(a.franchiseId) ?? { champion: 0, runnerUp: 0 };
      if (a.award === 'CHAMPION') c.champion++;
      else c.runnerUp++;
      count.set(a.franchiseId, c);
    }
  return {
    seasons: seasons.map((s) => ({
      seasonNo: s.seasonNo,
      awards: s.awards.map((a) => ({
        ...a,
        name: a.playerId === null ? null : (names.get(a.playerId)?.name ?? `Player ${a.playerId}`),
      })),
    })),
    titles: [...count.entries()]
      .map(([franchiseId, c]) => ({ franchiseId, ...c }))
      .sort(
        (a, b) =>
          b.champion - a.champion || b.runnerUp - a.runnerUp || a.franchiseId - b.franchiseId,
      ),
  };
}
