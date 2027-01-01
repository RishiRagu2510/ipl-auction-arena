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
import type {
  CallRequest,
  ErrorCode,
  Lineup,
  LiveView,
  MatchesView,
  MatchSummary,
  TimedMoveRequest,
  TimedTossRequest,
  TimedView,
} from '@arena/contracts';
import { isLefty, SURFACES, styleOf, type TimedInput } from '@arena/cricket-physics';
import {
  type Award,
  addMatchStats,
  archiveSeason,
  auctionSettings,
  completeSeasons,
  currentSquads,
  humanOwners,
  leagueSeasons,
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
  matchStats,
  mostSixes,
  mvp,
  mvpTenths,
  nextPlayoffs,
  orangeCap,
  type PlayoffSeeds,
  playoffSeeds,
  purpleCap,
  starsOf,
} from '@arena/rules';
import {
  type BaseRates,
  ENGINE_VERSION,
  type HandInput,
  type MatchResult,
  type MatchSnapshot,
  matchLines,
  type OverCall,
  playHand,
  scorecardProblems,
  simulateMatch,
  simulateUntil,
  type TeamSheet,
} from '@arena/sim-engine';
import {
  addPlayoffFixture,
  allFixtures,
  createHand,
  dueLive,
  dueStages,
  type FixtureStage,
  type HandMatch,
  handMatch,
  handMatches,
  type LiveMatch,
  lastOwnerLineup,
  liveMatches,
  type MatchFixture,
  markReady,
  matchCard,
  matchdayLineups,
  playerTotals,
  readyFranchises,
  recentLines,
  resultSummaries,
  resumeHands,
  resumeTimed,
  type Stage,
  type StoredLineup,
  saveHand,
  saveLineup,
  saveLive,
  savePlayerLines,
  saveResult,
  saveTimed,
  setSeeds,
  setStage,
  stageOf,
  startStage,
  tacticalFranchises,
  threeDFranchises,
  timedMatch,
  timedMatches,
  tournamentOf,
} from '@arena/tournament';
import type { PgBoss } from 'pg-boss';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { enqueue } from '../jobs/queues';
import type { ObjectStore } from '../storage/object-store';
import type { RoomEvents } from '../ws/room-events';
import type { Alert } from './alerts';
import { archiveDueSeasons, archiveSeasonFile } from './archive';
import {
  bowlerMove,
  HAND_BALL_MS,
  HAND_TOSS_MS,
  handViewOf,
  isLate,
  lateMove,
  pickMove,
  teamMove,
  tossMove,
} from './hand-moves';
import { Memo, tournamentFor } from './memo';
import { leagueRatingOf } from './ratings';
import { hashSeed, leagueTables } from './table';
import {
  back,
  begin,
  finish,
  goesOn,
  isLate as isTimedLate,
  late,
  move,
  pause,
  pauseOver,
  resultOf,
  TIMED_IDLE_MS,
  TIMED_TURN_MS,
  type Row as TimedMatchRow,
  toss,
  viewOf,
} from './timed-moves';
import { ensureSeasonFixtures } from './tournament';

/** README "Live sessions": lineups 3 minutes, ready check 45 seconds. */
export const LINEUP_MS = 180_000;
export const READY_MS = 45_000;
/** A tactical match's call window before each over (owner decision, 19 December 2026). */
export const CALL_MS = 20_000;
/** README "long matches finish in Instant mode": a matchday waits this long for tactical matches. */
export const instantAfter = (callMs: number) => 42 * callMs + 60_000;
/** A hand cricket match nobody has touched for this long is left to the simulator. */
export const HAND_IDLE_MS = 5 * 60_000;

export interface MatchesDeps {
  db: Db;
  events: RoomEvents;
  boss: PgBoss;
  /** Development and browser tests only: shorter steps (DEV_LINEUP_MS, DEV_READY_MS, DEV_CALL_MS). */
  timing?: { lineupMs?: number; readyMs?: number; callMs?: number } | undefined;
  /** Where finished seasons' archive files go (P4-06); without one, the ball-by-ball stays in the database. */
  store?: ObjectStore | undefined;
}

type Player = LineupPlayer & { name: string };
interface StepPayload {
  seasonNo: number;
  status: 'RUNNING' | 'PAUSED' | 'DONE';
  matchday: number;
  step: 'LINEUPS' | 'READY' | 'PLAYING' | null;
  deadline: number | null;
}
type Event =
  | { type: 'matches.step'; payload: StepPayload }
  | {
      type: 'season.phase';
      payload: { seasonNo: number; phase: 'PLAYOFFS' | 'COMPLETE' | 'ARCHIVED' };
    }
  | { type: 'matches.played'; payload: { seasonNo: number; matchday: number } }
  | { type: 'matches.progress'; payload: { submitted: number; ready: number } }
  | {
      type: 'hand.update';
      payload: { matchNo: number; status: 'TOSS_CALL' | 'TOSS_CHOICE' | 'PLAYING' | 'DONE' };
    }
  | {
      type: 'timed.update';
      payload: { matchNo: number; status: 'TOSS' | 'PLAYING' | 'DONE'; balls: number };
    }
  | {
      type: 'live.window';
      payload: {
        matchNo: number;
        innings: number | null;
        over: number | null;
        deadline: number | null;
      };
    };

/** A match's seed: fixed by the season and match number, different for every match. */
export const matchSeed = (seasonId: string, matchNo: number) =>
  hashSeed(`${seasonId}:match:${matchNo}`);

/** The 3 playoff matchdays after the league stage (owner decision, 19 December 2026). */
export const PLAYOFF_MATCHDAYS = 3;

/** Every franchise's squad with its ratings (league ratings come in phase 5: role values now). */
/** Approved role values never change for a version. */
const roleValues = new Memo<Awaited<ReturnType<typeof roleRatings>>>(60 * 60_000);

/** Each franchise's squad as the engine plays it: league ratings (P5-05), else role values. */
export async function squads(
  db: Db,
  leagueId: string,
  version: string,
): Promise<Map<number, Player[]>> {
  const contracts = await currentSquads(db, leagueId);
  const info = await playersById(
    db,
    [...contracts.values()].flat().map((p) => p.playerId),
  );
  const roles = await roleValues.get(version, () => roleRatings(db, version));
  if (!roles) throw new Error(`role ratings ${version} missing`);
  const rating = await leagueRatingOf(db, leagueId, roles);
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
                ...rating(p.playerId, x.role),
                lastPrice: p.lastPrice,
              },
            ]
          : [];
      }),
    );
  return out;
}

/** Two sides' stars for a match about to begin (docs/adr/0085). */
async function matchStars(
  db: Db,
  leagueId: string,
  sides: readonly number[],
  version: string,
): Promise<HandMatch['stars']> {
  const teams = await squads(db, leagueId, version);
  const latest = await latestFigures(
    db,
    leagueId,
    sides.flatMap((id) => (teams.get(id) ?? []).map((p) => p.playerId)),
  );
  return sides.flatMap((franchiseId) =>
    starsOf(teams.get(franchiseId) ?? [], latest).map((s) => ({ ...s, franchiseId })),
  );
}

/** Each player's latest matches in this league, the newest first, at most 3 (docs/adr/0077). */
export async function latestFigures(db: Db, leagueId: string, playerIds: readonly number[]) {
  const seasons = await leagueSeasons(db, leagueId);
  const lines = await recentLines(
    db,
    seasons.map((s) => s.seasonId),
    playerIds,
    LATEST_MATCHES,
  );
  const out = new Map<number, Omit<(typeof lines)[number], 'playerId'>[]>();
  for (const { playerId, ...figures } of lines)
    out.set(playerId, [...(out.get(playerId) ?? []), figures]);
  return out;
}
const LATEST_MATCHES = 3;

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

async function publishOne(d: Pick<MatchesDeps, 'events'>, leagueId: string, e: Event) {
  if (e.type === 'matches.step') await d.events.publish(leagueId, e.type, e.payload);
  else if (e.type === 'season.phase') await d.events.publish(leagueId, e.type, e.payload);
  else if (e.type === 'live.window') await d.events.publish(leagueId, e.type, e.payload);
  else if (e.type === 'timed.update') await d.events.publish(leagueId, e.type, e.payload);
  else if (e.type === 'matches.progress') await d.events.publish(leagueId, e.type, e.payload);
  else await d.events.publish(leagueId, e.type, e.payload);
}

/**
 * Tells the room about a change that is already committed (ROADMAP P7-01 drill; docs/adr/0055).
 * Valkey refuses commands at once while it is down (no offline queue: a bid must fail fast), so
 * each event is tried again for about 6 seconds, long enough for a restart. After that the rest is
 * given up with a log line rather than failing the request whose change was saved: members catch
 * up when they next refresh or reconnect. An event that failed was never given a seq, so nobody
 * sees a gap, and none is sent twice.
 */
export async function announce(
  d: Pick<MatchesDeps, 'events'>,
  leagueId: string,
  events: Event[],
  baseDelayMs = 200,
): Promise<void> {
  for (const [i, e] of events.entries())
    for (let attempt = 0; ; attempt++) {
      try {
        await publishOne(d, leagueId, e);
        break;
      } catch (err) {
        if (attempt >= 5) {
          console.warn(
            `[matches] not told the room (${events.length - i} events): ${(err as Error).message}`,
          );
          return;
        }
        await new Promise((r) => setTimeout(r, baseDelayMs * 2 ** attempt));
      }
    }
}
const publish = announce;

/** Queues the end of the current step (the sweep catches a lost job). */
async function scheduleStep(d: MatchesDeps, tx: Db, seasonId: string, stage: Stage) {
  if (stage.status !== 'RUNNING' || stage.deadline === null) return;
  // "Your turn" for the owners who play it (docs/adr/0072), once for each matchday.
  if (stage.step === 'LINEUPS')
    await enqueue(d.boss, tx, 'alerts.send', {
      kind: 'MATCH',
      seasonId,
      matchday: stage.matchday,
    } satisfies Alert);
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
      callMs: d.timing?.callMs ?? CALL_MS,
    });
    if (!started) throw new HttpError('MATCHES_ALREADY_STARTED');
    const locked = (await lockStage(tx, seasonId)) as Locked;
    await scheduleStep(d, tx, seasonId, locked.stage);
    return stepEvent(locked, locked.stage);
  });
  await publish(d, info.leagueId, [event]);
  await advance(d, seasonId); // a first matchday with no human playing starts at once
}

/**
 * Creator (P4-07; owner decision 19 December 2026, replacing "End season without matches"): every
 * match still to play, league and playoffs, is simulated now (owners not there are covered by the
 * AI; tactical matches finish in Instant mode); the table, champion and awards are then written
 * as usual and the season is archived.
 */
export async function finishSeason(
  d: MatchesDeps,
  userId: string,
  leagueId: string,
): Promise<void> {
  const current = await auctionSettings(d.db, leagueId);
  if (!current) throw new HttpError('NOT_FOUND');
  if (current.ownerId !== userId) throw new HttpError('NOT_CREATOR');
  const seasonId = current.seasonId;
  if (current.status !== 'LEAGUE_STAGE' && current.status !== 'PLAYOFFS')
    throw new HttpError('SEASON_NOT_OVER');
  await ensureSeasonFixtures(d.db, seasonId);
  const tournamentId = await tournamentOf(d.db, seasonId);
  const stage = tournamentId ? await stageOf(d.db, tournamentId) : null;
  if (!stage) await startMatches(d, userId, seasonId).catch(ignoreStarted);
  else if (stage.status === 'PAUSED') await pauseMatches(d, userId, seasonId, false);
  await advance(d, seasonId, true);
  await archiveCompleteSeason(d, seasonId);
}
const ignoreStarted = (e: unknown) => {
  if (!(e instanceof HttpError && e.code === 'MATCHES_ALREADY_STARTED')) throw e;
};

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
    if (!pause) {
      await resumeHands(tx, s.tournamentId, now + HAND_BALL_MS);
      await resumeTimed(tx, s.tournamentId, now, TIMED_TURN_MS);
    }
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
  await announce(d, out.leagueId, [{ type: 'matches.progress', payload: out.counts }]);
  await advance(d, seasonId);
  return lineup;
}

/** An owner playing on this matchday presses Ready in the ready check. */
export async function pressReady(
  d: MatchesDeps,
  seasonId: string,
  userId: string,
  mode: 'TACTICAL' | 'QUICK' | 'THREED' = 'QUICK',
): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (s?.stage.step !== 'READY' || s.stage.status !== 'RUNNING')
      throw new HttpError('READY_CLOSED');
    const franchise = await memberFranchise(tx, s.info.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    if (!playingHumans(fixturesOn(s.fixtures, s.stage.matchday), s.humans).has(franchise))
      throw new HttpError('NOT_PLAYING');
    await markReady(tx, s.tournamentId, s.stage.matchday, franchise, mode);
    return { leagueId: s.info.leagueId, counts: await counts(tx, s) };
  });
  await announce(d, out.leagueId, [{ type: 'matches.progress', payload: out.counts }]);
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
export async function advance(d: MatchesDeps, seasonId: string, force = false): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (s?.stage.status !== 'RUNNING') return null;
    const events: Event[] = [];
    if (s.info.status !== 'LEAGUE_STAGE' && s.info.status !== 'PLAYOFFS') {
      // The season is no longer in its matches: stop here.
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
      // force (the creator's "Simulate the rest", P4-07): every step ends now, every tactical
      // match finishes in Instant mode, until the season's matches are over.
      const due = force || (stage.deadline ?? 0) <= now;
      teams ??= await squads(tx, s.info.leagueId, stage.ratingsVersion);
      if (stage.step === 'LINEUPS') {
        const lineups = await matchdayLineups(tx, s.tournamentId, stage.matchday);
        const allIn = [...playing].every((f) => lineups.get(f)?.source === 'OWNER');
        if (!due && !allIn) break;
        await lockLineups(tx, s, stage.matchday, today, teams, lineups);
        stage = { ...stage, step: 'READY', deadline: now + stage.readyMs };
      } else if (stage.step === 'READY') {
        const ready = await readyFranchises(tx, s.tournamentId, stage.matchday);
        const allReady = [...playing].every((f) => ready.has(f));
        if (!due && !allReady) break;
        rates ??= await ratesOf(tx, stage.baseRatesVersion);
        // Owners who chose to play over by over (P4-05): their matches go live; the rest now.
        const tactical = await tacticalFranchises(tx, s.tournamentId, stage.matchday);
        const isLive = (f: MatchFixture) => tactical.has(f.home) || tactical.has(f.away);
        await playMatchday(
          tx,
          s,
          stage.matchday,
          today.filter((f) => !isLive(f)),
          teams,
          ready,
          rates,
        );
        const live = today.filter(isLive);
        const threeD = await threeDFranchises(tx, s.tournamentId, stage.matchday);
        for (const f of live) {
          const m = await startLive(d, tx, s, stage, f, teams, rates, tactical, now);
          // In 3D if everybody who plays it chose that; two owners who chose differently play hand cricket.
          if (m.status === 'LIVE' && m.tactical.every((x) => threeD.has(x)))
            await startTimed(tx, s, stage, f, m.tactical, teams, now);
          events.push(liveEvent(m));
        }
        if (live.length) {
          stage = { ...stage, step: 'PLAYING', deadline: now + instantAfter(stage.callMs) };
        } else {
          stage = await endMatchday(d, tx, s, stage, events, now);
        }
      } else {
        // PLAYING: tactical matches move window by window; when all are over, the matchday ends.
        rates ??= await ratesOf(tx, stage.baseRatesVersion);
        const ready = await readyFranchises(tx, s.tournamentId, stage.matchday);
        const hands = new Map(
          (await handMatches(tx, s.tournamentId)).map((h) => [h.matchNo, h] as const),
        );
        const timed = new Map(
          (await timedMatches<TimedInput>(tx, s.tournamentId)).map((x) => [x.matchNo, x] as const),
        );
        let open = 0;
        for (const m of await liveMatches(tx, s.tournamentId)) {
          const f = today.find((x) => x.matchNo === m.matchNo);
          if (!f || m.status !== 'LIVE' || !m.window) continue;
          // Played in 3D: its own result counts. Left alone, the computer plays on from where it stands.
          const in3d = timed.get(m.matchNo);
          if (in3d) {
            if (
              in3d.status !== 'DONE' &&
              !force &&
              Math.max(in3d.touchedAt, in3d.pausedUntil ?? 0) > now - TIMED_IDLE_MS
            ) {
              open++;
              continue;
            }
            events.push(liveEvent(await settleTimed(tx, s, f, m, in3d, ready, now)));
            continue;
          }
          // Played as hand cricket: its own result counts, and the simulator keeps out while the
          // owners are playing it (even past the matchday's limit).
          const h = hands.get(m.matchNo);
          if (h?.status === 'DONE') {
            events.push(liveEvent(await settleHand(tx, s, f, m, h, teams, ready)));
            continue;
          }
          if (h && !force && (h.deadline === null || h.deadline > now - HAND_IDLE_MS)) {
            open++;
            continue;
          }
          // Instant mode at the matchday's limit; otherwise one window at a time.
          const windowDue =
            due || m.window.deadline <= now || m.tactical.every((t) => m.confirmed.includes(t));
          if (!windowDue) {
            open++;
            continue;
          }
          const next = due ? null : nextWindow(m.window);
          const moved = await moveLive(d, tx, s, stage, f, m, teams, rates, ready, next, now);
          events.push(liveEvent(moved));
          if (moved.status === 'LIVE') open++;
        }
        if (open > 0) break;
        stage = await endMatchday(d, tx, s, stage, events, now);
      }
      events.push(stepEvent(s, stage));
    }
    if (events.length) {
      await setStage(tx, s.tournamentId, stage);
      await scheduleStep(d, tx, seasonId, stage);
      for (const m of await liveMatches(tx, s.tournamentId))
        if (m.status === 'LIVE' && m.window)
          await enqueue(
            d.boss,
            tx,
            'matches.advance',
            { seasonId },
            {
              startAfter: new Date(m.window.deadline),
              singletonKey: `${seasonId}:live:${m.matchNo}:${m.window.innings}:${m.window.over}`,
            },
          );
    }
    return { leagueId: s.info.leagueId, events };
  });
  if (out) await publish(d, out.leagueId, out.events);
}

/** The base rates of a version (kept in memory: they never change). */
const rateCache = new Map<string, BaseRates>();
async function ratesOf(db: Db, version: string): Promise<BaseRates> {
  const hit = rateCache.get(version);
  if (hit) return hit;
  const r = await baseRates(db, version);
  if (!r) throw new Error(`base rates ${version} missing`);
  rateCache.set(version, r.data as BaseRates);
  return r.data as BaseRates;
}

/** All of a matchday's matches are over: on to the playoffs, the next matchday or the end. */
async function endMatchday(
  d: MatchesDeps,
  tx: Db,
  s: Locked,
  stage: Stage,
  events: Event[],
  now: number,
): Promise<Stage> {
  events.push({
    type: 'matches.played',
    payload: { seasonNo: s.info.seasonNo, matchday: stage.matchday },
  });
  const over = await afterMatchday(d, tx, s, stage.matchday, events);
  return over
    ? { ...stage, status: 'DONE', step: null, deadline: null }
    : { ...stage, matchday: stage.matchday + 1, step: 'LINEUPS', deadline: now + stage.lineupMs };
}

type Window = { innings: 1 | 2; over: number };
/** The window after this one: the next over, the innings break (2, 0), or none (the last over). */
const nextWindow = (w: Window): Window | null =>
  w.over < 19
    ? { innings: w.innings, over: w.over + 1 }
    : w.innings === 1
      ? { innings: 2, over: 0 }
      : null;

const liveEvent = (m: LiveMatch): Event => ({
  type: 'live.window',
  payload: {
    matchNo: m.matchNo,
    innings: m.window?.innings ?? null,
    over: m.window?.over ?? null,
    deadline: m.window?.deadline ?? null,
  },
});

/** The engine's input for a fixture: the matchday's lineups, and the calls so far. */
async function inputOf(
  tx: Db,
  s: Locked,
  matchday: number,
  f: MatchFixture,
  teams: Map<number, Player[]>,
  rates: BaseRates,
  calls: OverCall[],
) {
  const lineups = await matchdayLineups(tx, s.tournamentId, matchday);
  const lineupOf = (id: number) => {
    const l = lineups.get(id);
    if (!l) throw new Error(`no lineup for franchise ${id} on matchday ${matchday}`);
    return l;
  };
  const [hl, al] = [lineupOf(f.home), lineupOf(f.away)];
  return {
    hl,
    al,
    input: {
      seed: matchSeed(s.info.seasonId, f.matchNo),
      home: teamSheet(f.home, teams.get(f.home) ?? [], hl),
      away: teamSheet(f.away, teams.get(f.away) ?? [], al),
      rates,
      calls,
    },
  };
}

/** A tactical match starts: its first window, before the first ball. */
async function startLive(
  d: MatchesDeps,
  tx: Db,
  s: Locked,
  stage: Stage,
  f: MatchFixture,
  teams: Map<number, Player[]>,
  rates: BaseRates,
  tactical: Set<number>,
  now: number,
): Promise<LiveMatch> {
  const m: LiveMatch = {
    matchNo: f.matchNo,
    tactical: [f.home, f.away].filter((x) => tactical.has(x)),
    status: 'LIVE',
    window: null,
    confirmed: [],
    calls: [],
  };
  return moveLive(d, tx, s, stage, f, m, teams, rates, new Set(), { innings: 1, over: 0 }, now);
}

/**
 * Moves a tactical match to the window at or after `to`, or finishes it (`to` null, or the match
 * ends first): the result is stored like any other match.
 */
async function moveLive(
  _d: MatchesDeps,
  tx: Db,
  s: Locked,
  stage: Stage,
  f: MatchFixture,
  m: LiveMatch,
  teams: Map<number, Player[]>,
  rates: BaseRates,
  ready: Set<number>,
  to: Window | null,
  now: number,
): Promise<LiveMatch> {
  const { hl, al, input } = await inputOf(
    tx,
    s,
    stage.matchday,
    f,
    teams,
    rates,
    m.calls as unknown as OverCall[],
  );
  const r = to ? simulateUntil(input, to) : { finished: simulateMatch(input) };
  let next: LiveMatch;
  if ('paused' in r) {
    next = {
      ...m,
      window: {
        innings: r.paused.at.innings,
        over: r.paused.at.over,
        batting: r.paused.batting,
        fielding: r.paused.fielding,
        deadline: now + stage.callMs,
      },
      confirmed: [],
    };
  } else {
    await storeResult(tx, s, f, r.finished, hl, al, ready);
    next = { ...m, status: 'DONE', window: null, confirmed: [] };
  }
  await saveLive(tx, s.tournamentId, next);
  return next;
}

type HandBalls = HandInput['balls'];

/** The engine's input for a hand cricket match as far as it has been played. */
function handInput(
  seasonId: string,
  f: MatchFixture,
  h: HandMatch,
  teams: Map<number, Player[]>,
  hl: StoredLineup,
  al: StoredLineup,
): HandInput {
  if (!h.tossWinner || !h.choseTo) throw new HttpError('HAND_CLOSED');
  return {
    seed: matchSeed(seasonId, f.matchNo),
    home: teamSheet(f.home, teams.get(f.home) ?? [], hl),
    away: teamSheet(f.away, teams.get(f.away) ?? [], al),
    toss: { winner: h.tossWinner, choseTo: h.choseTo },
    balls: h.balls as HandBalls,
    bowlers: h.bowlers,
    changes: h.changes,
    stars: h.stars,
  };
}

/** One change to a hand cricket match at a time: two owners may act at the same moment. */
async function changeHand(
  d: MatchesDeps,
  info: SeasonInfo,
  tournamentId: string,
  matchNo: number,
  change: (
    h: HandMatch,
    f: MatchFixture,
    input: () => Promise<HandInput>,
  ) => Promise<HandMatch | null>,
): Promise<void> {
  const next = await d.db.transaction(async (tx) => {
    const h = await handMatch(tx, tournamentId, matchNo, true);
    const f = (await allFixtures(tx, tournamentId)).find((x) => x.matchNo === matchNo);
    if (!h || !f) throw new HttpError('HAND_CLOSED');
    const to = await change(h, f, async () => {
      const stage = await stageOf(tx, tournamentId);
      const lineups = await matchdayLineups(tx, tournamentId, f.matchday);
      const [hl, al] = [lineups.get(f.home), lineups.get(f.away)];
      if (!stage || !hl || !al) throw new HttpError('HAND_CLOSED');
      const sq = await squads(tx, info.leagueId, stage.ratingsVersion);
      return handInput(info.seasonId, f, h, sq, hl, al);
    });
    if (to) await saveHand(tx, tournamentId, to);
    return to;
  });
  if (!next) return;
  await publish(d, info.leagueId, [
    { type: 'hand.update', payload: { matchNo, status: next.status } },
  ]);
  if (next.status === 'DONE') await advance(d, info.seasonId); // stores the result, ends the matchday
}

/** A finished hand cricket match: its result is stored like any other match, and it is over. */
async function settleHand(
  tx: Db,
  s: Locked,
  f: MatchFixture,
  m: LiveMatch,
  h: HandMatch,
  teams: Map<number, Player[]>,
  ready: Set<number>,
): Promise<LiveMatch> {
  const lineups = await matchdayLineups(tx, s.tournamentId, f.matchday);
  const [hl, al] = [lineups.get(f.home), lineups.get(f.away)];
  if (!hl || !al) throw new Error(`match ${f.matchNo}: no lineups`);
  const { result } = playHand(handInput(s.info.seasonId, f, h, teams, hl, al));
  if (!result) throw new Error(`hand cricket match ${f.matchNo} is not over`);
  await storeResult(tx, s, f, result, hl, al, new Set([...ready, ...h.humans]));
  const next: LiveMatch = { ...m, status: 'DONE', window: null, confirmed: [] };
  await saveLive(tx, s.tournamentId, next);
  return next;
}

/** A match in 3D begins: both elevens as they are now, and a pitch of its own (docs/adr/0110). */
async function startTimed(
  tx: Db,
  s: Locked,
  stage: Stage,
  f: MatchFixture,
  humans: number[],
  teams: Map<number, Player[]>,
  now: number,
): Promise<void> {
  const lineups = await matchdayLineups(tx, s.tournamentId, f.matchday);
  const stars = new Set(
    (await matchStars(tx, s.info.leagueId, [f.home, f.away], stage.ratingsVersion)).map(
      (x) => x.playerId,
    ),
  );
  const sides = [f.home, f.away].map((franchiseId) => {
    const squad = teams.get(franchiseId) ?? [];
    const l = lineups.get(franchiseId);
    if (!l) throw new Error(`match ${f.matchNo}: no lineup for franchise ${franchiseId}`);
    const man = (id: number) => {
      const p = squad.find((x) => x.playerId === id);
      if (!p) throw new Error(`player ${id} is not in franchise ${franchiseId}'s squad`);
      const style = styleOf(p.name, p.role);
      return {
        id,
        name: p.name,
        role: p.role,
        star: stars.has(id),
        ...(style ? { style } : {}),
        ...(isLefty(p.name) ? { lefty: true as const } : {}),
        ...(p.isOverseas ? { overseas: true as const } : {}),
      };
    };
    return {
      franchiseId,
      bat: l.battingOrder.map(man),
      bowl: lineupBowlers(squad, asLineup(l))
        .filter((id) => l.battingOrder.includes(id))
        .map(man),
      subs: l.substitutes.map(man),
      captain: l.captainId,
    };
  });
  const surface = SURFACES[hashSeed(`${s.info.seasonId}:pitch:${f.matchNo}`) % SURFACES.length];
  await saveTimed(
    tx,
    s.tournamentId,
    begin({ matchNo: f.matchNo, humans, sides, surface: surface ?? 'NORMAL' }, f, now),
  );
}

/** A 3D match that is over, or that nobody plays any more: its result is stored like any other. */
async function settleTimed(
  tx: Db,
  s: Locked,
  f: MatchFixture,
  m: LiveMatch,
  x: TimedMatchRow,
  ready: Set<number>,
  now: number,
): Promise<LiveMatch> {
  const lineups = await matchdayLineups(tx, s.tournamentId, f.matchday);
  const [hl, al] = [lineups.get(f.home), lineups.get(f.away)];
  if (!hl || !al) throw new Error(`match ${f.matchNo}: no lineups`);
  const seed = matchSeed(s.info.seasonId, f.matchNo);
  const over = finish(x, f, seed, now);
  if (over !== x) await saveTimed(tx, s.tournamentId, over);
  await storeResult(tx, s, f, resultOf(over, f, seed), hl, al, new Set([...ready, ...x.humans]));
  const next: LiveMatch = { ...m, status: 'DONE', window: null, confirmed: [] };
  await saveLive(tx, s.tournamentId, next);
  return next;
}

/** One change to a 3D match at a time. */
async function changeTimed(
  d: MatchesDeps,
  info: SeasonInfo,
  tournamentId: string,
  matchNo: number,
  change: (m: TimedMatchRow, f: MatchFixture, seed: number) => TimedMatchRow | null,
): Promise<void> {
  const next = await d.db.transaction(async (tx) => {
    const m = await timedMatch<TimedInput>(tx, tournamentId, matchNo, true);
    const f = (await allFixtures(tx, tournamentId)).find((x) => x.matchNo === matchNo);
    if (!m || !f) throw new HttpError('HAND_CLOSED');
    const to = change(m, f, matchSeed(info.seasonId, matchNo));
    if (to) await saveTimed(tx, tournamentId, to);
    return to;
  });
  if (!next) return;
  await publish(d, info.leagueId, [
    {
      type: 'timed.update',
      payload: { matchNo, status: next.status, balls: next.balls.length },
    },
  ]);
  if (next.status === 'DONE') await advance(d, info.seasonId); // stores the result, ends the matchday
}

/** Members: a 3D match as it stands, and what I may do now if I play it. */
export async function timedView(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
): Promise<TimedView> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  const stage = await stageOf(d.db, tournamentId);
  const f = (await allFixtures(d.db, tournamentId)).find((x) => x.matchNo === matchNo);
  let m = await timedMatch<TimedInput>(d.db, tournamentId, matchNo);
  if (!stage || !f || !m) throw new HttpError('NOT_FOUND');
  if (stage.status === 'RUNNING' && (isTimedLate(m, Date.now()) || pauseOver(m, Date.now()))) {
    await changeTimed(d, info, tournamentId, matchNo, (x, fx, seed) =>
      // Somebody else's request may have been first.
      pauseOver(x, Date.now())
        ? goesOn(x, Date.now())
        : isTimedLate(x, Date.now())
          ? late(x, fx, seed, Date.now())
          : null,
    );
    m = (await timedMatch<TimedInput>(d.db, tournamentId, matchNo)) ?? m;
  }
  return viewOf(m, f, matchSeed(seasonId, matchNo), franchise, stage.status === 'PAUSED');
}

export async function timedToss(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: TimedTossRequest,
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeTimed(d, info, tournamentId, matchNo, (m, f, seed) =>
    toss(m, f, seed, franchise, body, Date.now()),
  );
}

/** An owner stops a 3D match for a while, or lets it go on (docs/adr/0112). */
export async function timedPause(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  paused: boolean,
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeTimed(d, info, tournamentId, matchNo, (m) => {
    const to = pause(m, franchise, paused, Date.now());
    return to === m ? null : to;
  });
}

export async function timedMove(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: TimedMoveRequest,
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeTimed(d, info, tournamentId, matchNo, (m, f, seed) =>
    move(m, f, seed, franchise, body, Date.now()),
  );
}

export async function timedBack(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeTimed(d, info, tournamentId, matchNo, (m) => back(m, franchise, Date.now()));
}

/** An owner's calls for the current window of a tactical match (P4-05). */
export async function submitCall(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  c: CallRequest,
): Promise<void> {
  const out = await d.db.transaction(async (tx) => {
    const s = await lockStage(tx, seasonId);
    if (!s) throw new HttpError('CALL_CLOSED');
    const franchise = await memberFranchise(tx, s.info.leagueId, userId);
    if (franchise === null) throw new HttpError('NOT_A_MEMBER');
    const m = (await liveMatches(tx, s.tournamentId)).find((x) => x.matchNo === matchNo);
    const w = m?.window;
    if (!m || !w || w.innings !== c.innings || w.over !== c.over || w.deadline <= Date.now())
      throw new HttpError('CALL_CLOSED');
    if (!m.tactical.includes(franchise)) throw new HttpError('CALL_REFUSED');
    const batting = w.batting === franchise;
    if ((c.intent && !batting) || (c.bowler !== undefined && batting))
      throw new HttpError('CALL_REFUSED');
    if (c.impact === 'HOLD' && !(w.innings === 2 && w.over === 0))
      throw new HttpError('CALL_REFUSED');
    const call: OverCall = {
      innings: w.innings,
      over: w.over,
      franchiseId: franchise,
      ...(c.intent ? { intent: c.intent } : {}),
      ...(c.bowler !== undefined ? { bowler: c.bowler } : {}),
      ...(c.impact ? { impact: c.impact } : {}),
    };
    const calls = [
      ...(m.calls as unknown as OverCall[]).filter(
        (x) => !(x.innings === w.innings && x.over === w.over && x.franchiseId === franchise),
      ),
      call,
    ];
    // The engine is the judge: a call the laws refuse (a bowler who may not bowl, a swap that
    // breaks the overseas rule or the overs) fails here, before it is stored.
    const f = s.fixtures.find((x) => x.matchNo === matchNo) as MatchFixture;
    const teams = await squads(tx, s.info.leagueId, s.stage.ratingsVersion);
    const rates = await ratesOf(tx, s.stage.baseRatesVersion);
    const { input } = await inputOf(tx, s, s.stage.matchday, f, teams, rates, calls);
    try {
      const to = nextWindow(w);
      if (to) simulateUntil(input, to);
      else simulateMatch(input);
    } catch (e) {
      if (e instanceof RangeError) throw new HttpError('CALL_REFUSED');
      throw e;
    }
    const confirmed = [...new Set([...m.confirmed, franchise])];
    await saveLive(tx, s.tournamentId, {
      ...m,
      calls: calls as unknown as LiveMatch['calls'],
      confirmed,
    });
    return m.tactical.every((t) => confirmed.includes(t));
  });
  if (out) await advance(d, seasonId);
}

const ballText = (e: MatchSnapshot['events'][number]) => {
  const extra = e.extras.wides
    ? `${e.extras.wides}wd`
    : e.extras.noballs
      ? `${e.batRuns ? e.batRuns : ''}nb`
      : e.extras.byes
        ? `${e.extras.byes}b`
        : e.extras.legbyes
          ? `${e.extras.legbyes}lb`
          : null;
  if (e.wicket) return 'W';
  return extra ?? String(e.batRuns);
};

/** Members: a tactical match as it stands, and my calls' options if I play it (P4-05). */
export async function liveView(
  db: Db,
  seasonId: string,
  matchNo: number,
  userId: string,
): Promise<LiveView> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const franchise = await memberFranchise(db, info.leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const tournamentId = await tournamentOf(db, seasonId);
  const stage = tournamentId ? await stageOf(db, tournamentId) : null;
  const m = tournamentId
    ? (await liveMatches(db, tournamentId)).find((x) => x.matchNo === matchNo)
    : undefined;
  if (!tournamentId || !stage || !m) throw new HttpError('NOT_FOUND');
  const fixtures = await allFixtures(db, tournamentId);
  const f = fixtures.find((x) => x.matchNo === matchNo) as MatchFixture;
  const summary =
    (await resultSummaries<MatchSummary>(db, tournamentId)).find((x) => x.matchNo === matchNo) ??
    null;
  const teams = await squads(db, info.leagueId, stage.ratingsVersion);
  const names = new Map([...teams.values()].flat().map((p) => [p.playerId, p.name]));
  const named = (id: number) => ({ playerId: id, name: names.get(id) ?? `Player ${id}` });
  const base = {
    matchNo,
    stage: f.stage,
    home: f.home,
    away: f.away,
    tactical: m.tactical,
    status: m.status,
  };
  if (m.status === 'DONE' || !m.window) {
    const card = await matchCard<MatchResult>(db, tournamentId, matchNo);
    return {
      ...base,
      innings: (card?.card.innings ?? []).map((i) => ({
        franchiseId: i.franchiseId,
        runs: i.runs,
        wickets: i.wickets,
        balls: i.legalBalls,
      })),
      target: card ? card.card.innings[0].runs + 1 : null,
      window: null,
      atCrease: [],
      recent: [],
      me: null,
      result: summary,
    };
  }
  const rates = await ratesOf(db, stage.baseRatesVersion);
  const locked = { info, tournamentId, stage, fixtures, leagueMatchdays: 0, humans: new Map() };
  const { input } = await inputOf(
    db,
    locked,
    f.matchday,
    f,
    teams,
    rates,
    m.calls as unknown as OverCall[],
  );
  const r = simulateUntil(input, { innings: m.window.innings, over: m.window.over });
  if (!('paused' in r)) throw new Error(`live match ${matchNo} has no window`);
  const snap = r.paused;
  const cur = snap.innings[snap.innings.length - 1];
  const line = (id: number) => cur?.batting.find((l) => l.playerId === id);
  const overs = [...new Set(snap.events.map((e) => `${e.innings}:${e.over}`))].slice(-2);
  const mine = m.tactical.includes(franchise) ? franchise : null;
  const impactOf = snap.impact.find((x) => x.franchiseId === mine);
  return {
    ...base,
    innings: snap.innings.map((i) => ({
      franchiseId: i.franchiseId,
      runs: i.runs,
      wickets: i.wickets,
      balls: i.legalBalls,
    })),
    target: snap.target,
    window: { ...m.window },
    atCrease: snap.atCrease.map((id) => ({
      ...named(id),
      runs: line(id)?.runs ?? 0,
      balls: line(id)?.balls ?? 0,
    })),
    recent: overs.map((k) => {
      const [inn, ov] = k.split(':').map(Number) as [number, number];
      return {
        innings: inn,
        over: ov,
        balls: snap.events.filter((e) => e.innings === inn && e.over === ov).map(ballText),
      };
    }),
    me:
      mine === null
        ? null
        : {
            franchiseId: mine,
            role: snap.batting === mine ? 'BAT' : 'BOWL',
            confirmed: m.confirmed.includes(mine),
            bowlers:
              snap.fielding === mine
                ? snap.bowlers.map((b) => ({
                    ...named(b.playerId),
                    overs: b.overs,
                    allowed: b.allowed,
                  }))
                : [],
            aiBowler: snap.fielding === mine ? snap.aiBowler : null,
            impact: {
              used: Boolean(impactOf?.used),
              substitutes: (impactOf?.substitutes ?? []).map(named),
              replaceable: (impactOf?.replaceable ?? []).map(named),
            },
          },
    result: null,
  };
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
    // The awards (P4-06): every holder of a cap, Most Sixes and MVP (league stage and playoffs,
    // never Super Overs), as the rules decide them; shared awards have a row per player.
    const totals = await playerTotals(tx, tournamentId as string);
    const holders = (
      award: Award['award'],
      race: { holders: number[] },
      value: (p: (typeof totals)[number]) => number,
    ): Award[] =>
      race.holders.map((id) => {
        const p = totals.find((t) => t.playerId === id) as (typeof totals)[number];
        return { award, franchiseId: p.franchiseId, playerId: id, value: value(p) };
      });
    const awards: Award[] = [
      { award: 'CHAMPION', franchiseId: final.winner, playerId: null, value: null },
      { award: 'RUNNER_UP', franchiseId: runnerUp, playerId: null, value: null },
      ...holders('ORANGE_CAP', orangeCap(totals), (p) => p.runs),
      ...holders('PURPLE_CAP', purpleCap(totals), (p) => p.wickets),
      ...holders('MOST_SIXES', mostSixes(totals), (p) => p.sixes),
      ...holders('MVP', mvp(totals), (p) => mvpTenths(p) / 10),
    ];
    if (!(await archiveSeason(tx, seasonId, awards))) return null;
    return info;
  });
  if (!done) return false;
  await announce(d, done.leagueId, [
    { type: 'season.phase', payload: { seasonNo: done.seasonNo, phase: 'ARCHIVED' } },
  ]);
  // The ball-by-ball goes to the season's archive file (the sweep tries again if this fails).
  if (d.store) await archiveSeasonFile(d.db, d.store, seasonId);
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

export function teamSheet(franchiseId: number, squad: Player[], l: StoredLineup): TeamSheet {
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
    // The AI's swap at the innings break unless a tactical owner calls or holds one (P4-05).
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
  for (const f of today) {
    const { hl, al, input } = await inputOf(tx, s, matchday, f, teams, rates, []);
    await storeResult(tx, s, f, simulateMatch(input), hl, al, ready);
  }
}

/** A finished match, checked by the engine's own checks, stored with every player's line. */
async function storeResult(
  tx: Db,
  s: Locked,
  f: MatchFixture,
  m: MatchResult,
  hl: StoredLineup,
  al: StoredLineup,
  ready: Set<number>,
) {
  const problems = scorecardProblems(m);
  if (problems.length) throw new Error(`match ${f.matchNo}: ${problems.join('; ')}`);
  if (f.stage !== 'LEAGUE' && m.result.kind === 'NO_RESULT')
    throw new Error(`playoff ${f.stage} has no winner`); // cannot happen: simulated matches finish
  const covered = (id: number) => s.humans.has(id) && !ready.has(id);
  const saved = await saveResult(tx, s.tournamentId, {
    matchNo: f.matchNo,
    seed: m.seed,
    engineVersion: ENGINE_VERSION,
    winner: m.result.kind === 'NO_RESULT' ? null : m.result.winner,
    homeCovered: covered(f.home),
    awayCovered: covered(f.away),
    summary: summaryOf(f, m, hl.source, al.source, covered(f.home), covered(f.away)),
    card: m,
  });
  if (!saved) return;
  const lines = matchLines(m);
  await savePlayerLines(tx, s.tournamentId, f.matchNo, lines);
  // The Arena record (P5-01): every player who appeared (the XI, and an Impact substitute who came
  // on) has played the match; his line gives the rest. Super Overs are not in the lines.
  const byId = new Map(lines.map((l) => [l.playerId, l]));
  const stats = [
    [f.home, hl],
    [f.away, al],
  ].flatMap(([franchiseId, l]) => {
    const fid = franchiseId as number;
    const swap = m.impact.find((x) => x.franchiseId === fid);
    const appeared = [...(l as StoredLineup).battingOrder, ...(swap ? [swap.in] : [])];
    return appeared.map((id) => matchStats(id, fid, byId.get(id)));
  });
  await addMatchStats(tx, s.info.leagueId, s.info.seasonId, stats);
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
    ...(m.overs === undefined ? {} : { overs: m.overs }),
    homeLineup,
    awayLineup,
    homeCovered,
    awayCovered,
  };
}

/** Members: where the league stage is, my part in today's matchday, and the results so far. */
/**
 * Reads that hold still during a matchday burst (P7-01 follow-up; docs/adr/0055): a season's
 * tournament never changes once created; role values are fixed per version; and while the matches
 * run, the squads only change at the next retention or auction (ratings are frozen per season), so
 * the matches view may show them up to 60 s old. The simulation always reads squads afresh.
 */
const viewSquads = new Memo<Map<number, Player[]>>(60_000);

export async function matchesView(db: Db, seasonId: string, userId: string): Promise<MatchesView> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  // Independent reads go together, in waves, rather than one after another.
  const [franchise, tournamentId, humans] = await Promise.all([
    memberFranchise(db, info.leagueId, userId),
    tournamentFor(db, seasonId),
    humanOwners(db, info.leagueId),
  ]);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const [stage, fixtures, results] = tournamentId
    ? await Promise.all([
        stageOf(db, tournamentId),
        allFixtures(db, tournamentId),
        resultSummaries<MatchSummary>(db, tournamentId),
      ])
    : [null, [], []];
  const leagueMatchdays = leagueDays(fixtures);
  const matchdays = leagueMatchdays ? leagueMatchdays + PLAYOFF_MATCHDAYS : 0;
  const base = { seasonNo: info.seasonNo, matchdays, leagueMatchdays, results };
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
      live: [],
    };
  const today = stage.step ? fixturesOn(fixtures, stage.matchday) : [];
  const playing = playingHumans(today, humans);
  const [lineups, ready, tactical, threeD, timed, allSquads, live] = await Promise.all([
    matchdayLineups(db, tournamentId, stage.matchday),
    readyFranchises(db, tournamentId, stage.matchday),
    tacticalFranchises(db, tournamentId, stage.matchday),
    threeDFranchises(db, tournamentId, stage.matchday),
    timedMatches(db, tournamentId),
    viewSquads.get(`${info.leagueId}:${seasonId}:${stage.ratingsVersion}`, () =>
      squads(db, info.leagueId, stage.ratingsVersion),
    ),
    liveMatches(db, tournamentId),
  ]);
  const mine = today.find((f) => f.home === franchise || f.away === franchise);
  const squad = allSquads.get(franchise) ?? [];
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
      mode: !ready.has(franchise)
        ? null
        : threeD.has(franchise)
          ? 'THREED'
          : tactical.has(franchise)
            ? 'TACTICAL'
            : 'QUICK',
    },
    live: live
      .filter((m) => m.status === 'LIVE')
      .map((m) => {
        const f = fixtures.find((x) => x.matchNo === m.matchNo) as MatchFixture;
        const in3d = timed.some((x) => x.matchNo === m.matchNo);
        return {
          matchNo: m.matchNo,
          home: f.home,
          away: f.away,
          ...(in3d ? { game: 'THREED' as const } : {}),
        };
      }),
  };
}

/**
 * The job queued for a step's deadline. pg-boss starts jobs to the second, so a job that starts
 * a moment early waits out the last few seconds rather than leaving the step to the sweep.
 */

export async function handView(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
): Promise<import('@arena/contracts').HandView> {
  const { db } = d;
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const franchise = await memberFranchise(db, info.leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const tournamentId = await tournamentFor(db, seasonId);
  if (!tournamentId) throw new HttpError('NOT_FOUND');
  const [stage, fixtures] = await Promise.all([
    stageOf(db, tournamentId),
    allFixtures(db, tournamentId),
  ]);
  const f = fixtures.find((x) => x.matchNo === matchNo);
  if (!f || !stage) throw new HttpError('NOT_FOUND');
  let h = await handMatch(db, tournamentId, matchNo);
  if (!h) {
    // Only the owners who chose to play it: a friend who chose a quick simulation is the server's.
    const m = (await liveMatches(db, tournamentId)).find((x) => x.matchNo === matchNo);
    if (m?.status !== 'LIVE') throw new HttpError('NOT_FOUND');
    await createHand(db, tournamentId, {
      matchNo,
      humans: m.tactical,
      caller: m.tactical.includes(f.away) ? f.away : (m.tactical[0] as number),
      deadline: Date.now() + HAND_TOSS_MS,
      stars: await matchStars(db, info.leagueId, [f.home, f.away], stage.ratingsVersion),
    });
    h = await handMatch(db, tournamentId, matchNo);
  }
  if (h && stage.status === 'RUNNING' && isLate(h)) {
    await changeHand(d, info, tournamentId, matchNo, async (x, fx, input) => {
      if (!isLate(x)) return null; // someone else's request was first
      return lateMove(x, fx, matchSeed(seasonId, matchNo), input);
    });
    h = await handMatch(db, tournamentId, matchNo);
  }
  if (!h) throw new HttpError('NOT_FOUND');
  const sq = await squads(db, info.leagueId, stage.ratingsVersion);
  const lineups = await matchdayLineups(db, tournamentId, f.matchday);
  const hl = lineups.get(f.home);
  const al = lineups.get(f.away);
  let state: ReturnType<typeof playHand> | null = null;
  if ((h.status === 'PLAYING' || h.status === 'DONE') && h.tossWinner && h.choseTo && hl && al)
    state = playHand(handInput(seasonId, f, h, sq, hl, al));
  const named = [...(sq.get(f.home) ?? []), ...(sq.get(f.away) ?? [])];
  return handViewOf(h, state, {
    stage: f.stage,
    home: f.home,
    away: f.away,
    paused: stage.status === 'PAUSED',
    franchise,
    nameOf: (id) => named.find((p) => p.playerId === id)?.name ?? `Player ${id}`,
    bowls: (id) => !['BAT', 'WK'].includes(named.find((p) => p.playerId === id)?.role ?? 'BAT'),
  });
}

/** The caller's franchise and the match's tournament, for an owner's move. */
async function handMove(db: Db, seasonId: string, userId: string) {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const franchise = await memberFranchise(db, info.leagueId, userId);
  if (franchise === null) throw new HttpError('NOT_A_MEMBER');
  const tournamentId = await tournamentFor(db, seasonId);
  if (!tournamentId) throw new HttpError('NOT_FOUND');
  return { info, franchise, tournamentId };
}

export async function submitToss(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: { call?: 'HEADS' | 'TAILS' | undefined; choseTo?: 'BAT' | 'BOWL' | undefined },
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeHand(d, info, tournamentId, matchNo, async (h, f) =>
    tossMove(h, f, matchSeed(seasonId, matchNo), franchise, body),
  );
}

export async function submitPick(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: { ball: number; pick: number; danger?: boolean | undefined },
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeHand(d, info, tournamentId, matchNo, (h, _f, input) =>
    pickMove(h, input, franchise, body),
  );
}

export async function submitHandBowler(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: { bowler: number },
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeHand(d, info, tournamentId, matchNo, (h, _f, input) =>
    bowlerMove(h, input, franchise, body.bowler),
  );
}

/** The owner changes his side during the match: his batting order, or the Impact Player. */
export async function submitHandTeam(
  d: MatchesDeps,
  seasonId: string,
  matchNo: number,
  userId: string,
  body: Parameters<typeof teamMove>[3],
): Promise<void> {
  const { info, franchise, tournamentId } = await handMove(d.db, seasonId, userId);
  await changeHand(d, info, tournamentId, matchNo, (h, _f, input) =>
    teamMove(h, input, franchise, body),
  );
}

export async function advanceAtDeadline(d: MatchesDeps, seasonId: string): Promise<void> {
  const tournamentId = await tournamentOf(d.db, seasonId);
  const stage = tournamentId ? await stageOf(d.db, tournamentId) : null;
  const lives = tournamentId ? await liveMatches(d.db, tournamentId) : [];
  const deadlines = [
    ...(stage?.status === 'RUNNING' && stage.deadline ? [stage.deadline] : []),
    ...lives.flatMap((m) => (m.window ? [m.window.deadline] : [])),
  ];
  const wait = deadlines.length ? Math.min(...deadlines) - Date.now() : 0;
  if (wait > 0 && wait <= 5000) await new Promise((r) => setTimeout(r, wait + 20));
  await advance(d, seasonId);
}

/** The sweep: every running stage whose step is past its deadline, and every season left COMPLETE. */
export async function advanceDueStages(d: MatchesDeps): Promise<number> {
  const due = [...new Set([...(await dueStages(d.db)), ...(await dueLive(d.db))])];
  for (const id of due) await advance(d, id);
  for (const id of await completeSeasons(d.db)) await archiveCompleteSeason(d, id);
  if (d.store) await archiveDueSeasons(d.db, d.store);
  return due.length;
}
