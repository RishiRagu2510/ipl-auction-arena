// Match predictions (docs/adr/0074): members pick the winner of a match before it starts. Picks
// lock when the match starts and stay hidden until then; the server decides both. Points only:
// nothing here touches a match, the table or the statistics.
import type { MatchSummary, Predictions } from '@arena/contracts';
import { displayNames } from '@arena/identity';
import { memberFranchise, type SeasonInfo, seasonInfo } from '@arena/league';
import { predictionTable } from '@arena/rules';
import {
  allFixtures,
  type MatchFixture,
  resultSummaries,
  type Stage,
  savePrediction,
  seasonPredictions,
  stageOf,
  tournamentOf,
} from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { tournamentFor } from './memo';

/**
 * Whether a match has not started: a later matchday, or today's before the ready check ends. Once
 * false it stays false, so a pick that has been shown can never be copied.
 */
export function canPredict(
  season: SeasonInfo['status'],
  stage: Pick<Stage, 'status' | 'matchday' | 'step' | 'deadline' | 'remainingMs'> | null,
  f: Pick<MatchFixture, 'matchday' | 'status'>,
  now: number,
): boolean {
  if (season !== 'LEAGUE_STAGE' && season !== 'PLAYOFFS') return false;
  if (f.status !== 'SCHEDULED') return false;
  if (!stage) return true; // the matches have not been started yet
  if (stage.status === 'DONE') return false;
  if (f.matchday !== stage.matchday) return f.matchday > stage.matchday;
  if (stage.step === 'LINEUPS') return true;
  if (stage.step !== 'READY') return false;
  return stage.status === 'PAUSED' ? (stage.remainingMs ?? 0) > 0 : (stage.deadline ?? 0) > now;
}

export async function submitPrediction(
  db: Db,
  seasonId: string,
  userId: string,
  matchNo: number,
  pick: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    // The same lock as the matches: a pick is either in before they start or refused.
    const tournamentId = await tournamentOf(tx, seasonId, true);
    const info = await seasonInfo(tx, seasonId);
    if (!info) throw new HttpError('NOT_FOUND');
    const franchise = await memberFranchise(tx, info.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    if (!tournamentId) throw new HttpError('PREDICTIONS_CLOSED');
    const f = (await allFixtures(tx, tournamentId)).find((x) => x.matchNo === matchNo);
    if (!f) throw new HttpError('NOT_FOUND');
    if (pick !== f.home && pick !== f.away) throw new HttpError('VALIDATION_FAILED');
    if (!canPredict(info.status, await stageOf(tx, tournamentId), f, Date.now()))
      throw new HttpError('PREDICTIONS_CLOSED');
    // Nobody gains by losing his own match.
    if ((f.home === franchise || f.away === franchise) && pick !== franchise)
      throw new HttpError('PREDICT_OWN_TEAM');
    await savePrediction(tx, tournamentId, { userId, matchNo, pick });
  });
}

export async function predictionsView(
  db: Db,
  seasonId: string,
  userId: string,
): Promise<Predictions> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const [franchise, tournamentId] = await Promise.all([
    memberFranchise(db, info.leagueId, userId),
    tournamentFor(db, seasonId),
  ]);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  if (!tournamentId) return { seasonNo: info.seasonNo, open: [], closed: [], table: [] };
  // What is closed is decided first, and the picks read after it.
  const stage = await stageOf(db, tournamentId);
  const now = Date.now();
  const [fixtures, results, picks] = await Promise.all([
    allFixtures(db, tournamentId),
    resultSummaries<MatchSummary>(db, tournamentId),
    seasonPredictions(db, tournamentId),
  ]);
  const names = await displayNames(db, [...new Set(picks.map((p) => p.userId))]);
  const nameOf = (id: string) => names.get(id) ?? 'Owner';
  const mine = new Map(picks.filter((p) => p.userId === userId).map((p) => [p.matchNo, p.pick]));
  const winners = new Map(results.map((r) => [r.matchNo, r.winner]));
  const facts = (f: MatchFixture) => ({
    matchNo: f.matchNo,
    matchday: f.matchday,
    stage: f.stage,
    home: f.home,
    away: f.away,
    mine: mine.get(f.matchNo) ?? null,
  });
  const isOpen = (f: MatchFixture) => canPredict(info.status, stage, f, now);
  return {
    seasonNo: info.seasonNo,
    open: fixtures.filter(isOpen).map((f) => ({
      ...facts(f),
      onlyTeam: f.home === franchise || f.away === franchise ? franchise : null,
    })),
    closed: fixtures
      .filter((f) => !isOpen(f))
      .map((f) => ({
        ...facts(f),
        winner: winners.get(f.matchNo) ?? null,
        picks: picks
          .filter((p) => p.matchNo === f.matchNo)
          .map((p) => ({ ownerName: nameOf(p.userId), pick: p.pick, isMe: p.userId === userId })),
      }))
      .filter((m) => m.picks.length > 0),
    table: predictionTable(
      picks,
      results.map((r) => ({ matchNo: r.matchNo, stage: r.stage, winner: r.winner })),
    ).map(({ userId: id, ...r }) => ({ ...r, ownerName: nameOf(id), isMe: id === userId })),
  };
}
