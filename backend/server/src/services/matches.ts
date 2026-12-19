// The league stage, matchday by matchday (README "Live sessions", "Playing XI"; ROADMAP P4-03;
// docs/adr/0043). Owner decisions (19 December 2026):
//   - the creator starts the matches once; each matchday then runs on its own: lineups (3 minutes)
//     -> ready check (45 seconds) -> the matchday's matches are simulated -> the next matchday. The
//     creator may pause and continue;
//   - the ready check is a presence check: an owner not ready when it ends is covered by the AI
//     for that match (P4-05 later uses it to choose tactical play);
//   - a missed lineup is the owner's last submitted lineup of the season if still valid, else the AI's;
//   - captain and keeper are labels; any XI player may keep.
// P4-04 (owner decisions, 19 December 2026): the league stage is followed by 3 playoff matchdays
// (Qualifier 1 and the Eliminator, Qualifier 2, the Final) run the same way; after the Final the
// season is COMPLETE and a job archives it at once with the champion and runner-up.
// A step ends at its deadline (a job, plus a once-a-minute sweep so nothing can stall it), or as
// soon as every human owner playing that matchday has submitted or is ready. A matchday with no
// human owner playing goes straight to its matches, so the season never waits for nobody.
import { baseRates, playersById, ratingsVersion, roleRatings } from '@arena/catalog';
import type { ErrorCode, Lineup, MatchesView, MatchSummary } from '@arena/contracts';
import {
  archiveSeason,
  completeSeasons,
  currentSquads,
  humanOwners,
  memberFranchise,
  moveSeason,
  type SeasonInfo,
  seasonInfo,
} from '@arena/league';
import {
  aiLineup,
  type LineupPlayer,
  lineupBowlers,
  lineupErrors,
  nextPlayoffs,
  type PlayoffSeeds,
  playoffSeeds,
} from '@arena/rules';
import {
  type BaseRates,
  ENGINE_VERSION,
  type MatchResult,
  matchLines,
  scorecardProblems,
  simulateMatch,
  type TeamSheet,
} from '@arena/sim-engine';
import {
  addPlayoffFixture,
  allFixtures,
  dueStages,
  type FixtureStage,
  lastOwnerLineup,
  type MatchFixture,
  markReady,
  matchdayLineups,
  readyFranchises,
  resultSummaries,
  type Stage,
  type StoredLineup,
  saveLineup,
  savePlayerLines,
  saveResult,
  setSeeds,
  setStage,
  stageOf,
  startStage,
  tournamentOf,
} from '@arena/tournament';
import type { PgBoss } from 'pg-boss';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { enqueue } from '../jobs/queues';
import type { RoomEvents } from '../ws/room-events';
import { hashSeed, leagueTables } from './table';
import { ensureSeasonFixtures } from './tournament';

/** README "Live sessions": lineups 3 minutes, ready check 45 seconds. */
export const LINEUP_MS = 180_000;
export const READY_MS = 45_000;

export interface MatchesDeps {
  db: Db;
  events: RoomEvents;
  boss: PgBoss;
  /** Development and browser tests only: shorter steps (DEV_LINEUP_MS, DEV_READY_MS). */
  timing?: { lineupMs?: number; readyMs?: number } | undefined;
}

type Player = LineupPlayer & { name: string };
interface StepPayload {
  seasonNo: number;
  status: 'RUNNING' | 'PAUSED' | 'DONE';
  matchday: number;
  step: 'LINEUPS' | 'READY' | null;
  deadline: number | null;
}
type Event =
  | { type: 'matches.step'; payload: StepPayload }
  | {
      type: 'season.phase';
      payload: { seasonNo: number; phase: 'PLAYOFFS' | 'COMPLETE' | 'ARCHIVED' };
    }
  | { type: 'matches.played'; payload: { seasonNo: number; matchday: number } };

/** A match's seed: fixed by the season and match number, different for every match. */
export const matchSeed = (seasonId: string, matchNo: number) =>
  hashSeed(`${seasonId}:match:${matchNo}`);

/** The 3 playoff matchdays after the league stage (owner decision, 19 December 2026). */
export const PLAYOFF_MATCHDAYS = 3;

/** Every franchise's squad with its ratings (league ratings come in phase 5: role values now). */
async function squads(db: Db, leagueId: string, version: string): Promise<Map<number, Player[]>> {
  const contracts = await currentSquads(db, leagueId);
  const info = await playersById(
    db,
    [...contracts.values()].flat().map((p) => p.playerId),
  );
  const roles = await roleRatings(db, version);
  if (!roles) throw new Error(`role ratings ${version} missing`);
  const out = new Map<number, Player[]>();
  for (const [f, players] of contracts)
    out.set(
      f,
      players.flatMap((p) => {
        const x = info.get(p.playerId);
        return x
          ? [
              {
                playerId: p.playerId,
                name: x.name,
                role: x.role,
                isOverseas: x.isOverseas,
                ...roles[x.role],
                lastPrice: p.lastPrice,
              },
            ]
          : [];
      }),
    );
  return out;
}

const leagueDays = (fixtures: MatchFixture[]) =>
  Math.max(0, ...fixtures.filter((f) => f.stage === 'LEAGUE').map((f) => f.matchday));

const fixturesOn = (fixtures: MatchFixture[], matchday: number) =>
  fixtures.filter((f) => f.matchday === matchday);

/** Human owners with a match on this matchday. */
const playingHumans = (today: MatchFixture[], humans: Map<number, string>) =>
  new Set(today.flatMap((f) => [f.home, f.away]).filter((id) => humans.has(id)));

const asLineup = (l: StoredLineup): Lineup => ({
  battingOrder: l.battingOrder,
  substitutes: l.substitutes,
  captainId: l.captainId,
  keeperId: l.keeperId,
});

interface Locked {
  info: SeasonInfo;
  tournamentId: string;
  stage: Stage;
  fixtures: MatchFixture[];
  /** The league stage's last matchday; the playoffs follow on the next 3. */
  leagueMatchdays: number;
  humans: Map<number, string>;
}

/** Locks the season's tournament and reads where its league stage is (null if not started). */
async function lockStage(tx: Db, seasonId: string): Promise<Locked | null> {
  const info = await seasonInfo(tx, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const tournamentId = await tournamentOf(tx, seasonId, true);
  if (!tournamentId) return null;
  const stage = await stageOf(tx, tournamentId);
  if (!stage) return null;
  const fixtures = await allFixtures(tx, tournamentId);
  return {
    info,
    tournamentId,
    stage,
    fixtures,
    leagueMatchdays: leagueDays(fixtures),
    humans: await humanOwners(tx, info.leagueId),
  };
}

const stepEvent = (
  s: Locked,
  stage: Pick<Stage, 'status' | 'matchday' | 'step' | 'deadline'>,
): Event => ({
  type: 'matches.step',
  payload: {
    seasonNo: s.info.seasonNo,
    status: stage.status,
    matchday: stage.matchday,
    step: stage.step,
    deadline: stage.deadline,
  },
});

async function publish(d: MatchesDeps, leagueId: string, events: Event[]) {
  for (const e of events)
    if (e.type === 'matches.step') await d.events.publish(leagueId, e.type, e.payload);
    else if (e.type === 'season.phase') await d.events.publish(leagueId, e.type, e.payload);
    else await d.events.publish(leagueId, e.type, e.payload);
}

/** Queues the end of the current step (the sweep catches a lost job). */
async function scheduleStep(d: MatchesDeps, tx: Db, seasonId: string, stage: Stage) {
  if (stage.status !== 'RUNNING' || stage.deadline === null) return;
  await enqueue(
    d.boss,
    tx,
    'matches.advance',
    { seasonId },
    {
      startAfter: new Date(stage.deadline),
      singletonKey: `${seasonId}:${stage.matchday}:${stage.step}:${stage.deadline}`,
    },
  );
}

/** Creator: start the league stage's matches (once the season is in the league stage). */
export async function startMatches(
  d: MatchesDeps,
  userId: string,
  seasonId: string,
): Promise<void> {
  const info = await seasonInfo(d.db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  if (info.creatorId !== userId) throw new HttpError('NOT_CREATOR');
  await ensureSeasonFixtures(d.db, seasonId);
  const event = await d.db.transaction(async (tx) => {
    const s = await seasonInfo(tx, seasonId, true);
    if (s?.status !== 'LEAGUE_STAGE') throw new HttpError('MATCHES_NOT_RUNNING');
    const tournamentId = await tournamentOf(tx, seasonId, true);
    if (!tournamentId) throw new HttpError('NOT_FOUND');
    const rates = await baseRates(tx);
    if (!rates) throw new Error('base rates missing');
    const ratings = String(s.ruleset.ratingsVersion ?? (await ratingsVersion(tx)) ?? 'v1');
    const lineupMs = d.timing?.lineupMs ?? LINEUP_MS;
    const started = await startStage(tx, {
      tournamentId,
      deadline: Date.now() + lineupMs,
      baseRatesVersion: rates.version,
      ratingsVersion: ratings,
      lineupMs,
      readyMs: d.timing?.readyMs ?? READY_MS,
    });
    if (!started) throw new HttpError('MATCHES_ALREADY_STARTED');
    const locked = (await lockStage(tx, seasonId)) as Locked;
    await scheduleStep(d, tx, seasonId, locked.stage);
    return stepEvent(locked, locked.stage);
  });
  await publish(d, info.leagueId, [event]);
  await advance(d, seasonId); // a first matchday with no human playing starts at once
}

/** Creator: pause the running stage (the step's time left is kept) or continue it. */
export async function pauseMatches(
  d: MatchesDeps,
  userId: string,
  seasonId: string,
  pause: boolean,
): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (!s) throw new HttpError('MATCHES_NOT_RUNNING');
    if (s.info.creatorId !== userId) throw new HttpError('NOT_CREATOR');
    const now = Date.now();
    let next: Stage;
    if (pause) {
      if (s.stage.status !== 'RUNNING') throw new HttpError('MATCHES_NOT_RUNNING');
      next = {
        ...s.stage,
        status: 'PAUSED',
        deadline: null,
        remainingMs: Math.max(0, (s.stage.deadline ?? now) - now),
      };
    } else {
      if (s.stage.status !== 'PAUSED') throw new HttpError('MATCHES_NOT_PAUSED');
      next = {
        ...s.stage,
        status: 'RUNNING',
        deadline: now + (s.stage.remainingMs ?? 0),
        remainingMs: null,
      };
    }
    await setStage(tx, s.tournamentId, next);
    await scheduleStep(d, tx, seasonId, next);
    return { leagueId: s.info.leagueId, event: stepEvent(s, next) };
  });
  await publish(d, out.leagueId, [out.event]);
  if (!pause) await advance(d, seasonId);
}

/** An owner's lineup for the current matchday, while its lineup step is open. */
export async function submitLineup(
  d: MatchesDeps,
  seasonId: string,
  userId: string,
  lineup: Lineup,
): Promise<Lineup> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (!s) throw new HttpError('LINEUPS_CLOSED');
    const franchise = await memberFranchise(tx, s.info.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    const open =
      s.stage.step === 'LINEUPS' &&
      (s.stage.status === 'PAUSED' || (s.stage.deadline ?? 0) > Date.now());
    if (!open) throw new HttpError('LINEUPS_CLOSED');
    const today = fixturesOn(s.fixtures, s.stage.matchday);
    if (!today.some((f) => f.home === franchise || f.away === franchise))
      throw new HttpError('NOT_PLAYING');
    const squad = (await squads(tx, s.info.leagueId, s.stage.ratingsVersion)).get(franchise) ?? [];
    const errors = lineupErrors(squad, lineup);
    if (errors.length) throw new HttpError(errors[0] as ErrorCode);
    await saveLineup(tx, s.tournamentId, s.stage.matchday, {
      franchiseId: franchise,
      ...lineup,
      source: 'OWNER',
    });
    return { leagueId: s.info.leagueId, counts: await counts(tx, s) };
  });
  await d.events.publish(out.leagueId, 'matches.progress', out.counts);
  await advance(d, seasonId);
  return lineup;
}

/** An owner playing on this matchday presses Ready in the ready check. */
export async function pressReady(d: MatchesDeps, seasonId: string, userId: string): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (s?.stage.step !== 'READY' || s.stage.status !== 'RUNNING')
      throw new HttpError('READY_CLOSED');
    const franchise = await memberFranchise(tx, s.info.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    if (!playingHumans(fixturesOn(s.fixtures, s.stage.matchday), s.humans).has(franchise))
      throw new HttpError('NOT_PLAYING');
    await markReady(tx, s.tournamentId, s.stage.matchday, franchise);
    return { leagueId: s.info.leagueId, counts: await counts(tx, s) };
  });
  await d.events.publish(out.leagueId, 'matches.progress', out.counts);
  await advance(d, seasonId);
}

async function counts(tx: Db, s: Locked) {
  const playing = playingHumans(fixturesOn(s.fixtures, s.stage.matchday), s.humans);
  const lineups = await matchdayLineups(tx, s.tournamentId, s.stage.matchday);
  const ready = await readyFranchises(tx, s.tournamentId, s.stage.matchday);
  return {
    submitted: [...playing].filter((f) => lineups.get(f)?.source === 'OWNER').length,
    ready: [...playing].filter((f) => ready.has(f)).length,
  };
}

/**
 * Ends every step that is due: its deadline has passed, or every human owner playing has acted
 * (none playing: at once). Safe to call any time and from several places; the stage row is locked.
 */
export async function advance(d: MatchesDeps, seasonId: string): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (s?.stage.status !== 'RUNNING') return null;
    const events: Event[] = [];
    if (s.info.status !== 'LEAGUE_STAGE' && s.info.status !== 'PLAYOFFS') {
      // The season moved on without its matches (the creator ended it early): stop here.
      await setStage(tx, s.tournamentId, {
        status: 'DONE',
        matchday: s.stage.matchday,
        step: null,
        deadline: null,
        remainingMs: null,
      });
      return { leagueId: s.info.leagueId, events };
    }
    let stage = s.stage;
    let rates: BaseRates | null = null;
    let teams: Map<number, Player[]> | null = null;
    for (;;) {
      if (stage.status !== 'RUNNING' || stage.step === null) break;
      const today = fixturesOn(s.fixtures, stage.matchday);
      const playing = playingHumans(today, s.humans);
      const now = Date.now();
      const due = (stage.deadline ?? 0) <= now;
      teams ??= await squads(tx, s.info.leagueId, stage.ratingsVersion);
      if (stage.step === 'LINEUPS') {
        const lineups = await matchdayLineups(tx, s.tournamentId, stage.matchday);
        const allIn = [...playing].every((f) => lineups.get(f)?.source === 'OWNER');
        if (!due && !allIn) break;
        await lockLineups(tx, s, stage.matchday, today, teams, lineups);
        stage = { ...stage, step: 'READY', deadline: now + stage.readyMs };
      } else {
        const ready = await readyFranchises(tx, s.tournamentId, stage.matchday);
        const allReady = [...playing].every((f) => ready.has(f));
        if (!due && !allReady) break;
        if (!rates) {
          const r = await baseRates(tx, stage.baseRatesVersion);
          if (!r) throw new Error(`base rates ${stage.baseRatesVersion} missing`);
          rates = r.data as BaseRates;
        }
        await playMatchday(tx, s, stage.matchday, today, teams, ready, rates);
        events.push({
          type: 'matches.played',
          payload: { seasonNo: s.info.seasonNo, matchday: stage.matchday },
        });
        const over = await afterMatchday(d, tx, s, stage.matchday, events);
        stage = over
          ? { ...stage, status: 'DONE', step: null, deadline: null }
          : {
              ...stage,
              matchday: stage.matchday + 1,
              step: 'LINEUPS',
              deadline: now + stage.lineupMs,
            };
      }
      events.push(stepEvent(s, stage));
    }
    if (events.length) {
      await setStage(tx, s.tournamentId, stage);
      await scheduleStep(d, tx, seasonId, stage);
    }
    return { leagueId: s.info.leagueId, events };
  });
  if (out) await publish(d, out.leagueId, out.events);
}

/**
 * After a matchday (README "Playoffs"; P4-04): the end of the league stage seeds the playoffs and
 * adds Qualifier 1 and the Eliminator; then Qualifier 2; then the Final; after the Final the season
 * is COMPLETE and a job archives it. True when the season's matches are over.
 */
async function afterMatchday(
  d: MatchesDeps,
  tx: Db,
  s: Locked,
  matchday: number,
  events: Event[],
): Promise<boolean> {
  const L = s.leagueMatchdays;
  if (matchday < L) return false;
  const leagueCount = s.fixtures.filter((f) => f.stage === 'LEAGUE').length;
  const summaries = await resultSummaries<MatchSummary>(tx, s.tournamentId);
  const winnerOf = (stage: FixtureStage) => {
    const w = summaries.find((m) => m.stage === stage)?.winner;
    if (w === undefined || w === null) throw new Error(`${stage} has no winner`);
    return w;
  };
  const add = async (stage: FixtureStage, n: number, [home, away]: [number, number]) => {
    const f: MatchFixture = {
      matchNo: leagueCount + n,
      matchday: L + (n === 1 ? 1 : n - 1),
      stage,
      table: null,
      home,
      away,
      status: 'SCHEDULED',
    };
    await addPlayoffFixture(tx, s.tournamentId, f);
    s.fixtures.push(f);
  };
  const phase = (p: 'PLAYOFFS' | 'COMPLETE') =>
    events.push({ type: 'season.phase', payload: { seasonNo: s.info.seasonNo, phase: p } });
  if (matchday === L) {
    const tables = leagueTables(s.info.seasonId, s.fixtures, summaries);
    const seeds = playoffSeeds(tables.A, tables.B, hashSeed(`${s.info.seasonId}:seeds`));
    await setSeeds(tx, s.tournamentId, seeds);
    s.stage.seeds = seeds;
    const first = nextPlayoffs(seeds, {}) as {
      qualifier1: [number, number];
      eliminator: [number, number];
    };
    await add('Q1', 1, first.qualifier1);
    await add('ELIM', 2, first.eliminator);
    await moveSeason(tx, s.info.seasonId, 'LEAGUE_STAGE', 'PLAYOFFS');
    phase('PLAYOFFS');
    return false;
  }
  const seeds = s.stage.seeds as PlayoffSeeds;
  if (matchday === L + 1) {
    const next = nextPlayoffs(seeds, { qualifier1: winnerOf('Q1'), eliminator: winnerOf('ELIM') });
    await add('Q2', 3, (next as { qualifier2: [number, number] }).qualifier2);
    return false;
  }
  if (matchday === L + 2) {
    const next = nextPlayoffs(seeds, {
      qualifier1: winnerOf('Q1'),
      eliminator: winnerOf('ELIM'),
      qualifier2: winnerOf('Q2'),
    });
    await add('FINAL', 4, (next as { final: [number, number] }).final);
    return false;
  }
  await moveSeason(tx, s.info.seasonId, 'PLAYOFFS', 'COMPLETE');
  await enqueue(
    d.boss,
    tx,
    'season.archive',
    { seasonId: s.info.seasonId },
    { singletonKey: s.info.seasonId },
  );
  phase('COMPLETE');
  return true;
}

/** COMPLETE to ARCHIVED with the champion and runner-up (a job; the sweep catches a lost one). */
export async function archiveCompleteSeason(d: MatchesDeps, seasonId: string): Promise<boolean> {
  const done = await d.db.transaction(async (tx) => {
    const info = await seasonInfo(tx, seasonId, true);
    if (info?.status !== 'COMPLETE') return null;
    const tournamentId = await tournamentOf(tx, seasonId);
    const final = tournamentId
      ? (await resultSummaries<MatchSummary>(tx, tournamentId)).find((m) => m.stage === 'FINAL')
      : undefined;
    if (!final || final.winner === null) throw new Error(`season ${seasonId} has no final result`);
    const runnerUp = final.winner === final.home ? final.away : final.home;
    if (!(await archiveSeason(tx, seasonId, final.winner, runnerUp))) return null;
    return info;
  });
  if (!done) return false;
  await d.events.publish(done.leagueId, 'season.phase', {
    seasonNo: done.seasonNo,
    phase: 'ARCHIVED',
  });
  return true;
}

/** The lineup step closes: owners without one get their last valid lineup, else the AI's; bots the AI's. */
async function lockLineups(
  tx: Db,
  s: Locked,
  matchday: number,
  today: MatchFixture[],
  teams: Map<number, Player[]>,
  lineups: Map<number, StoredLineup>,
) {
  for (const f of today.flatMap((x) => [x.home, x.away])) {
    if (lineups.has(f)) continue;
    const squad = teams.get(f) ?? [];
    const last = s.humans.has(f) ? await lastOwnerLineup(tx, s.tournamentId, f, matchday) : null;
    const chosen: StoredLineup =
      last && lineupErrors(squad, last).length === 0
        ? { ...last, source: 'LAST' }
        : { franchiseId: f, ...aiLineup(squad), source: 'AI' };
    await saveLineup(tx, s.tournamentId, matchday, chosen);
    lineups.set(f, chosen);
  }
}

function teamSheet(franchiseId: number, squad: Player[], l: StoredLineup): TeamSheet {
  const byId = new Map(squad.map((p) => [p.playerId, p]));
  const asPlayer = (id: number) => {
    const p = byId.get(id);
    if (!p) throw new Error(`player ${id} is not in franchise ${franchiseId}'s squad`);
    return { playerId: p.playerId, bat: p.bat, bowl: p.bowl, isOverseas: p.isOverseas };
  };
  return {
    franchiseId,
    battingOrder: l.battingOrder.map(asPlayer),
    substitutes: l.substitutes.map(asPlayer),
    bowlers: lineupBowlers(squad, asLineup(l)),
    // Tactical calls come with the match center (P4-05): the AI makes the Impact swap for everyone.
    impact: 'AUTO',
  };
}

async function playMatchday(
  tx: Db,
  s: Locked,
  matchday: number,
  today: MatchFixture[],
  teams: Map<number, Player[]>,
  ready: Set<number>,
  rates: BaseRates,
) {
  const lineups = await matchdayLineups(tx, s.tournamentId, matchday);
  for (const f of today) {
    const seed = matchSeed(s.info.seasonId, f.matchNo);
    const lineupOf = (id: number) => {
      const l = lineups.get(id);
      if (!l) throw new Error(`no lineup for franchise ${id} on matchday ${matchday}`);
      return l;
    };
    const [hl, al] = [lineupOf(f.home), lineupOf(f.away)];
    const m = simulateMatch({
      seed,
      home: teamSheet(f.home, teams.get(f.home) ?? [], hl),
      away: teamSheet(f.away, teams.get(f.away) ?? [], al),
      rates,
    });
    const problems = scorecardProblems(m);
    if (problems.length) throw new Error(`match ${f.matchNo}: ${problems.join('; ')}`);
    if (f.stage !== 'LEAGUE' && m.result.kind === 'NO_RESULT')
      throw new Error(`playoff ${f.stage} has no winner`); // cannot happen: simulated matches finish
    const covered = (id: number) => s.humans.has(id) && !ready.has(id);
    const winner = m.result.kind === 'NO_RESULT' ? null : m.result.winner;
    await saveResult(tx, s.tournamentId, {
      matchNo: f.matchNo,
      seed,
      engineVersion: ENGINE_VERSION,
      winner,
      homeCovered: covered(f.home),
      awayCovered: covered(f.away),
      summary: summaryOf(f, m, hl.source, al.source, covered(f.home), covered(f.away)),
      card: m,
    });
    await savePlayerLines(tx, s.tournamentId, f.matchNo, matchLines(m));
  }
}

export function summaryOf(
  f: MatchFixture,
  m: MatchResult,
  homeLineup: StoredLineup['source'],
  awayLineup: StoredLineup['source'],
  homeCovered: boolean,
  awayCovered: boolean,
): MatchSummary {
  const score = (id: number) => {
    const i = m.innings.find((x) => x.franchiseId === id);
    return { runs: i?.runs ?? 0, wickets: i?.wickets ?? 0, balls: i?.legalBalls ?? 0 };
  };
  const r = m.result;
  return {
    matchNo: f.matchNo,
    matchday: f.matchday,
    stage: f.stage,
    table: f.table,
    home: f.home,
    away: f.away,
    battedFirst: m.innings[0].franchiseId,
    homeScore: score(f.home),
    awayScore: score(f.away),
    winner: r.kind === 'NO_RESULT' ? null : r.winner,
    byRuns: r.kind === 'WIN' ? (r.byRuns ?? null) : null,
    byWickets: r.kind === 'WIN' ? (r.byWickets ?? null) : null,
    superOver: r.kind === 'TIE',
    homeLineup,
    awayLineup,
    homeCovered,
    awayCovered,
  };
}

/** Members: where the league stage is, my part in today's matchday, and the results so far. */
export async function matchesView(db: Db, seasonId: string, userId: string): Promise<MatchesView> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const franchise = await memberFranchise(db, info.leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const tournamentId = await tournamentOf(db, seasonId);
  const stage = tournamentId ? await stageOf(db, tournamentId) : null;
  const fixtures = tournamentId ? await allFixtures(db, tournamentId) : [];
  const leagueMatchdays = leagueDays(fixtures);
  const matchdays = leagueMatchdays ? leagueMatchdays + PLAYOFF_MATCHDAYS : 0;
  const humans = await humanOwners(db, info.leagueId);
  const base = {
    seasonNo: info.seasonNo,
    matchdays,
    leagueMatchdays,
    results: tournamentId ? await resultSummaries<MatchSummary>(db, tournamentId) : [],
  };
  if (!stage || !tournamentId)
    return {
      ...base,
      status: 'NOT_STARTED',
      matchday: 0,
      step: null,
      deadline: null,
      playing: 0,
      submitted: 0,
      ready: 0,
      me: null,
    };
  const today = stage.step ? fixturesOn(fixtures, stage.matchday) : [];
  const playing = playingHumans(today, humans);
  const lineups = await matchdayLineups(db, tournamentId, stage.matchday);
  const ready = await readyFranchises(db, tournamentId, stage.matchday);
  const mine = today.find((f) => f.home === franchise || f.away === franchise);
  const squad = (await squads(db, info.leagueId, stage.ratingsVersion)).get(franchise) ?? [];
  // What will be used if I submit nothing: my lineup for today, else my last one, else none yet.
  let lineup: Lineup | null = null;
  let source: StoredLineup['source'] | null = null;
  const todays = lineups.get(franchise);
  if (todays) {
    lineup = asLineup(todays);
    source = todays.source;
  } else if (mine) {
    const last = await lastOwnerLineup(db, tournamentId, franchise, stage.matchday);
    if (last && lineupErrors(squad, last).length === 0) {
      lineup = asLineup(last);
      source = 'LAST';
    }
  }
  return {
    ...base,
    status: stage.status,
    matchday: stage.matchday,
    step: stage.step,
    deadline: stage.deadline,
    playing: playing.size,
    submitted: [...playing].filter((f) => lineups.get(f)?.source === 'OWNER').length,
    ready: [...playing].filter((f) => ready.has(f)).length,
    me: {
      franchiseId: franchise,
      fixture: mine
        ? {
            matchNo: mine.matchNo,
            opponent: mine.home === franchise ? mine.away : mine.home,
            home: mine.home === franchise,
            stage: mine.stage,
          }
        : null,
      squad: squad.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        role: p.role,
        isOverseas: p.isOverseas,
      })),
      lineup,
      lineupSource: source,
      isReady: ready.has(franchise),
    },
  };
}

/**
 * The job queued for a step's deadline. pg-boss starts jobs to the second, so a job that starts
 * a moment early waits out the last few seconds rather than leaving the step to the sweep.
 */
export async function advanceAtDeadline(d: MatchesDeps, seasonId: string): Promise<void> {
  const tournamentId = await tournamentOf(d.db, seasonId);
  const stage = tournamentId ? await stageOf(d.db, tournamentId) : null;
  const wait = stage?.status === 'RUNNING' && stage.deadline ? stage.deadline - Date.now() : 0;
  if (wait > 0 && wait <= 5000) await new Promise((r) => setTimeout(r, wait + 20));
  await advance(d, seasonId);
}

/** The sweep: every running stage whose step is past its deadline, and every season left COMPLETE. */
export async function advanceDueStages(d: MatchesDeps): Promise<number> {
  const due = await dueStages(d.db);
  for (const id of due) await advance(d, id);
  for (const id of await completeSeasons(d.db)) await archiveCompleteSeason(d, id);
  return due.length;
}
