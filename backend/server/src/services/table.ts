// The points tables, the playoff bracket and the caps (README "Tournament"; ROADMAP P4-04;
// docs/adr/0044). Everything is worked out from the stored results with the rules package, so the
// table, net run rate and caps always agree with the engine's own scorecards.
import { createHash } from 'node:crypto';
import { playersById } from '@arena/catalog';
import type { MatchSummary, SeasonTable, TableRow } from '@arena/contracts';
import { memberFranchise, seasonAwards, seasonInfo, seasonPlaces } from '@arena/league';
import {
  formatNrr,
  mostSixes,
  mvp,
  mvpTenths,
  orangeCap,
  type PlayerTotals,
  purpleCap,
  type StandingRow,
  standings,
  type MatchResult as TableResult,
} from '@arena/rules';
import {
  allFixtures,
  type MatchFixture,
  playerTotals,
  resultSummaries,
  stageOf,
} from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { tournamentFor } from './memo';

/** A 32-bit seed from a label (the season's draws of lots, its playoff seeding, its matches). */
export const hashSeed = (label: string) =>
  Number.parseInt(createHash('sha256').update(label).digest('hex').slice(0, 8), 16);

const tableResult = (m: MatchSummary): TableResult =>
  m.winner === null
    ? { home: m.home, away: m.away, noResult: true }
    : {
        home: m.home,
        away: m.away,
        homeBatting: m.homeScore,
        awayBatting: m.awayScore,
        winner: m.winner,
        ...(m.overs === undefined ? {} : { overs: m.overs }),
      };

/** Table A and Table B from the league-stage results so far, in table order. */
export function leagueTables(
  seasonId: string,
  fixtures: readonly MatchFixture[],
  results: readonly MatchSummary[],
): { A: StandingRow[]; B: StandingRow[] } {
  const of = (t: 'A' | 'B') => {
    const teams = [
      ...new Set(
        fixtures
          .filter((f) => f.stage === 'LEAGUE' && f.table === t)
          .flatMap((f) => [f.home, f.away]),
      ),
    ].sort((a, b) => a - b);
    const played = results.filter((m) => m.stage === 'LEAGUE' && m.table === t).map(tableResult);
    return standings(teams, played, hashSeed(`${seasonId}:lots:${t}`));
  };
  return { A: of('A'), B: of('B') };
}

/** Members: the season's tables, playoff bracket, champion and the Orange and Purple Cap races. */
export async function seasonTable(db: Db, seasonId: string, userId: string): Promise<SeasonTable> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  // Independent reads together (P7-01 follow-up; docs/adr/0055).
  const [member, tournamentId] = await Promise.all([
    memberFranchise(db, info.leagueId, userId),
    tournamentFor(db, seasonId),
  ]);
  if (member === null) throw new HttpError('NOT_A_MEMBER');
  const [fixtures, results, stage] = tournamentId
    ? await Promise.all([
        allFixtures(db, tournamentId),
        resultSummaries<MatchSummary>(db, tournamentId),
        stageOf(db, tournamentId),
      ])
    : [[], [], null];
  const league = fixtures.filter((f) => f.stage === 'LEAGUE');
  const leagueDone = league.length > 0 && league.every((f) => f.status !== 'SCHEDULED');
  const rows = (r: StandingRow[]): TableRow[] =>
    r.map((x, i) => ({
      position: i + 1,
      franchiseId: x.franchiseId,
      played: x.played,
      won: x.won,
      lost: x.lost,
      noResult: x.noResult,
      points: x.points,
      nrr: formatNrr(x),
      qualified: leagueDone && i < 2,
    }));
  const tables = league.length ? leagueTables(seasonId, fixtures, results) : null;
  const playoffs = fixtures
    .filter((f) => f.stage !== 'LEAGUE')
    .map((f) => ({
      stage: f.stage as 'Q1' | 'ELIM' | 'Q2' | 'FINAL',
      matchNo: f.matchNo,
      home: f.home,
      away: f.away,
      winner: results.find((m) => m.matchNo === f.matchNo)?.winner ?? null,
    }));
  const final = playoffs.find((p) => p.stage === 'FINAL');
  const places = await seasonPlaces(db, seasonId);
  const champion = places.champion ?? final?.winner ?? null;
  const runnerUp =
    places.runnerUp ??
    (final?.winner ? (final.winner === final.home ? final.away : final.home) : null);
  // The caps: every ball of the league stage and the playoffs, never a Super Over.
  const totals: PlayerTotals[] = tournamentId ? await playerTotals(db, tournamentId) : [];
  const orange = orangeCap(totals);
  const purple = purpleCap(totals);
  const sixes = mostSixes(totals);
  const most = mvp(totals);
  const awards = await seasonAwards(db, seasonId);
  const names = await playersById(db, [
    ...new Set([
      ...[orange, purple, sixes, most].flatMap((r) => r.leaders.map((p) => p.playerId)),
      ...awards.flatMap((a) => (a.playerId === null ? [] : [a.playerId])),
    ]),
  ]);
  const entry = (holders: number[]) => (p: PlayerTotals) => ({
    playerId: p.playerId,
    name: names.get(p.playerId)?.name ?? `Player ${p.playerId}`,
    franchiseId: p.franchiseId,
    innings: p.innings,
    runs: p.runs,
    balls: p.balls,
    fours: p.fours,
    sixes: p.sixes,
    ballsBowled: p.ballsBowled,
    runsConceded: p.runsConceded,
    wickets: p.wickets,
    dots: p.dots,
    mvpTenths: mvpTenths(p),
    holder: holders.includes(p.playerId),
  });
  return {
    seasonNo: info.seasonNo,
    tables: tables ? { A: rows(tables.A), B: rows(tables.B) } : null,
    leagueDone,
    seeds: stage?.seeds ?? null,
    playoffs,
    champion,
    runnerUp,
    orangeCap: orange.leaders.map(entry(orange.holders)),
    purpleCap: purple.leaders.map(entry(purple.holders)),
    mostSixes: sixes.leaders.map(entry(sixes.holders)),
    mvp: most.leaders.map(entry(most.holders)),
    awards: awards.map((a) => ({
      award: a.award,
      franchiseId: a.franchiseId,
      playerId: a.playerId,
      name: a.playerId === null ? null : (names.get(a.playerId)?.name ?? `Player ${a.playerId}`),
      value: a.value,
    })),
  };
}
