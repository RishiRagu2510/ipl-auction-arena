// Before a match (docs/adr/0077): my players' latest figures, a lineup to start from, and whom I meet.
// Worked out from stored results; nothing here is stored or changes a result. Members only; this
// league's own matches only.
import { playersById } from '@arena/catalog';
import type { MatchSummary, Scouting } from '@arena/contracts';
import { leagueSeasons, memberFranchise, seasonInfo } from '@arena/league';
import {
  aiLineup,
  canFieldXi,
  headToHead,
  inForm,
  orangeCap,
  purpleCap,
  starsOf,
} from '@arena/rules';
import {
  allFixtures,
  matchesBetween,
  playerTotals,
  resultSummaries,
  stageOf,
} from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { latestFigures, squads } from './matches';
import { tournamentFor } from './memo';

const LATEST = 3;

export async function scouting(db: Db, seasonId: string, userId: string): Promise<Scouting> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const [me, tournamentId] = await Promise.all([
    memberFranchise(db, info.leagueId, userId),
    tournamentFor(db, seasonId),
  ]);
  if (me === null) throw new HttpError('NOT_A_MEMBER');
  const none: Scouting = {
    seasonNo: info.seasonNo,
    form: [],
    stars: [],
    suggested: null,
    opponent: null,
  };
  const stage = tournamentId ? await stageOf(db, tournamentId) : null;
  if (!tournamentId || !stage) return none;
  const [teams, fixtures, seasons] = await Promise.all([
    squads(db, info.leagueId, stage.ratingsVersion),
    allFixtures(db, tournamentId),
    leagueSeasons(db, info.leagueId),
  ]);
  const squad = teams.get(me) ?? [];
  const seasonIds = seasons.map((s) => s.seasonId);
  const latest = await latestFigures(
    db,
    info.leagueId,
    squad.map((p) => p.playerId),
  );
  const mine = fixtures.find(
    (f) => f.matchday === stage.matchday && (f.home === me || f.away === me),
  );
  const them = mine ? (mine.home === me ? mine.away : mine.home) : null;
  return {
    ...none,
    form: squad.flatMap(({ playerId }) => {
      const matches = latest.get(playerId) ?? [];
      return matches.length ? [{ playerId, matches, inForm: inForm(matches) }] : [];
    }),
    stars: starsOf(squad, latest),
    suggested: canFieldXi(squad) ? aiLineup(squad) : null,
    opponent: them === null ? null : await opponent(db, tournamentId, seasonIds, me, them),
  };
}

async function opponent(
  db: Db,
  tournamentId: string,
  seasonIds: readonly string[],
  me: number,
  them: number,
): Promise<NonNullable<Scouting['opponent']>> {
  const [totals, results, met] = await Promise.all([
    playerTotals(db, tournamentId),
    resultSummaries<MatchSummary>(db, tournamentId),
    matchesBetween(db, seasonIds, me, them),
  ]);
  const theirs = totals.filter((t) => t.franchiseId === them);
  const batter = orangeCap(theirs, 1).leaders[0];
  const bowler = purpleCap(theirs, 1).leaders[0];
  const people = await playersById(
    db,
    [batter, bowler].flatMap((p) => (p ? [p.playerId] : [])),
  );
  const top = (p: typeof batter, value: number) =>
    p
      ? {
          playerId: p.playerId,
          name: people.get(p.playerId)?.name ?? `Player ${p.playerId}`,
          value,
          innings: p.innings,
        }
      : null;
  const { played, won, lost } = headToHead(met, me, them);
  return {
    franchiseId: them,
    batter: top(batter, batter?.runs ?? 0),
    bowler: top(bowler, bowler?.wickets ?? 0),
    results: results
      .filter((r) => r.home === them || r.away === them)
      .slice(-LATEST)
      .reverse()
      .map((r) => ({
        opponent: r.home === them ? r.away : r.home,
        won: r.winner === null ? null : r.winner === them,
      })),
    record: { played, won, lost },
  };
}
