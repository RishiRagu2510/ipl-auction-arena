// The moves of a hand cricket match and what each owner sees, shared by season matches (stored in
// PostgreSQL, matches.ts) and quick matches (kept in Valkey, quick.ts). Pure but for the clock: each
// move takes the match as it stands and returns it changed; the caller locks and saves.
import type { HandView } from '@arena/contracts';
import {
  coinToss,
  type HandInput,
  handAway,
  handBack,
  handPick,
  playHand,
  tossChoice,
} from '@arena/sim-engine';
import type { HandMatch } from '@arena/tournament';
import { HttpError } from '../http/errors';
import { bestPlayer } from './player-of-match';

type HandBalls = HandInput['balls'];
type Input = () => Promise<HandInput>;
interface Sides {
  home: number;
  away: number;
}

/** Hand cricket: the time for each pick. */
export const HAND_BALL_MS = 7_000;
/** More time for the first ball of an over: the end-of-over notice and choosing the bowler. */
export const HAND_OVER_MS = 15_000;
export const HAND_TOSS_MS = 10_000;

/** Plays the next ball: owners' picks (none: missed), the server's for a bot or an owner away. */
function handBall(input: HandInput, h: HandMatch): HandMatch {
  const next = playHand(input).next;
  if (!next) return { ...h, status: 'DONE', pending: {}, deadline: null };
  const step = h.balls.length * 2;
  const here = (id: number) => h.humans.includes(id) && !handAway(input.balls, id);
  const bat =
    h.pending[String(next.batting)] ??
    (here(next.batting) ? null : handPick(input.seed, step, next.batAllowed));
  // Never three no-balls in a row: the server picks the third.
  const bowl =
    h.pending[String(next.fielding)] ??
    (here(next.fielding) && next.bowlNoBallStreak < 2
      ? null
      : handPick(input.seed, step + 1, next.bowlAllowed));
  const missed = h.humans.filter((id) => h.pending[String(id)] === undefined);
  // The computer bowls a star's danger ball at a moment nobody can foresee: 1 ball in 6.
  const danger =
    next.danger &&
    (here(next.fielding)
      ? h.pending.danger === 1
      : handPick(input.seed ^ 0x5da12, step, [1, 2, 3, 4, 5, 6]) === 1);
  const balls = [
    ...h.balls,
    { bat, bowl, ...(danger ? { danger } : {}), ...(missed.length ? { missed } : {}) },
  ];
  const after = playHand({ ...input, balls: balls as HandBalls });
  const { done } = after;
  return {
    ...h,
    status: done ? 'DONE' : 'PLAYING',
    balls,
    pending: {},
    deadline: done
      ? null
      : Date.now() + (after.next?.legalInOver === 0 ? HAND_OVER_MS : HAND_BALL_MS),
  };
}

/** The coin lands: the winner chooses, or the server does for a side no owner is playing. */
function handToss(h: HandMatch, f: Sides, seed: number, call: 'HEADS' | 'TAILS'): HandMatch {
  const coin = coinToss(seed);
  const tossWinner = call === coin ? h.caller : f.home === h.caller ? f.away : f.home;
  const tossed = { ...h, call, coin, tossWinner };
  return h.humans.includes(tossWinner)
    ? { ...tossed, status: 'TOSS_CHOICE', deadline: Date.now() + HAND_TOSS_MS }
    : handChoice(tossed, tossChoice(seed));
}
const handChoice = (h: HandMatch, choseTo: 'BAT' | 'BOWL'): HandMatch => ({
  ...h,
  status: 'PLAYING',
  choseTo,
  deadline: Date.now() + HAND_OVER_MS,
});

/** Two owners: the clock runs, so neither waits for the other. Against a bot nobody is waiting. */
export const isLate = (h: HandMatch) =>
  h.status !== 'DONE' && h.humans.length === 2 && h.deadline !== null && Date.now() >= h.deadline;

/** The time is up: the match goes on without whoever is late. */
export async function lateMove(
  h: HandMatch,
  f: Sides,
  seed: number,
  input: Input,
): Promise<HandMatch> {
  if (h.status === 'TOSS_CALL') return handToss(h, f, seed, coinToss((seed ^ 0x2545f491) >>> 0));
  if (h.status === 'TOSS_CHOICE') return handChoice(h, tossChoice(seed));
  return handBall(await input(), h);
}

export function tossMove(
  h: HandMatch,
  f: Sides,
  seed: number,
  franchise: number,
  body: { call?: 'HEADS' | 'TAILS' | undefined; choseTo?: 'BAT' | 'BOWL' | undefined },
): HandMatch {
  if (h.status === 'TOSS_CALL' && body.call && h.caller === franchise)
    return handToss(h, f, seed, body.call);
  if (h.status === 'TOSS_CHOICE' && body.choseTo && h.tossWinner === franchise)
    return handChoice(h, body.choseTo);
  throw new HttpError('HAND_REFUSED');
}

export async function pickMove(
  h: HandMatch,
  input: Input,
  franchise: number,
  body: { ball: number; pick: number; danger?: boolean | undefined },
): Promise<HandMatch> {
  if (h.status !== 'PLAYING') throw new HttpError('HAND_CLOSED');
  if (!h.humans.includes(franchise)) throw new HttpError('HAND_REFUSED');
  const now = await input();
  if (body.ball !== h.balls.length) {
    // Back, but the computer has just played that ball for him: the next one is his.
    if (body.ball > h.balls.length || !handAway(now.balls, franchise))
      throw new HttpError('HAND_CLOSED');
    return {
      ...h,
      balls: handBack(now.balls, franchise),
      deadline: Math.max(h.deadline ?? 0, Date.now() + HAND_BALL_MS),
    };
  }
  const next = playHand(now).next;
  if (!next) throw new HttpError('HAND_CLOSED');
  // 1, 2, 3, 4 or 6, and a 4 or a 6 at most twice an over: the server checks, not the buttons.
  const allowed = next.batting === franchise ? next.batAllowed : next.bowlAllowed;
  if (!allowed.some((n) => n === body.pick)) throw new HttpError('HAND_REFUSED');
  if (body.danger && !(next.fielding === franchise && next.danger))
    throw new HttpError('HAND_REFUSED');
  // A number sent again takes the place of the first, with or without the danger ball.
  const others = Object.fromEntries(Object.entries(h.pending).filter(([k]) => k !== 'danger'));
  const kept = next.fielding === franchise ? others : h.pending;
  const picked: HandMatch = {
    ...h,
    pending: { ...kept, [String(franchise)]: body.pick, ...(body.danger ? { danger: 1 } : {}) },
  };
  return h.humans.every((id) => picked.pending[String(id)] !== undefined || handAway(now.balls, id))
    ? handBall(now, picked)
    : picked;
}

export async function bowlerMove(
  h: HandMatch,
  input: Input,
  franchise: number,
  bowler: number,
): Promise<HandMatch> {
  if (h.status !== 'PLAYING') throw new HttpError('HAND_CLOSED');
  const next = playHand(await input()).next;
  if (next?.fielding !== franchise || !h.humans.includes(franchise))
    throw new HttpError('HAND_REFUSED');
  if (!next.bowlerOptions.includes(bowler)) throw new HttpError('HAND_REFUSED');
  const { innings, over } = next;
  return {
    ...h,
    bowlers: [
      ...h.bowlers.filter((b) => !(b.innings === innings && b.over === over)),
      { innings, over, bowler },
    ],
    // Time to pick after choosing him, once an over.
    deadline: next.bowlerCalled ? h.deadline : Math.max(h.deadline ?? 0, Date.now() + HAND_BALL_MS),
  };
}

/**
 * An owner changes his side during the match (docs/adr/0081): the order of the batters still to come, or the
 * Impact Player at an over start or after a wicket. It holds from the next ball bowled.
 */
export async function teamMove(
  h: HandMatch,
  input: Input,
  franchise: number,
  body: { order?: number[] | undefined; impact?: { in: number; out: number } | undefined },
): Promise<HandMatch> {
  if (h.status !== 'PLAYING') throw new HttpError('HAND_CLOSED');
  if (!h.humans.includes(franchise)) throw new HttpError('HAND_REFUSED');
  const now = await input();
  const team = playHand(now).next?.teams.find((t) => t.franchiseId === franchise);
  if (!team) throw new HttpError('HAND_CLOSED');
  const { order, impact } = body;
  // Somebody may have gone in since the owner looked: the rest of his order stands.
  const still = order?.filter((id) => team.waiting.includes(id));
  if (order && !still?.length) throw new HttpError('HAND_REFUSED');
  if (impact && !team.impact.options.some((o) => o.in === impact.in && o.outs.includes(impact.out)))
    throw new HttpError('HAND_REFUSED');
  const ball = h.balls.length;
  const mine = (c: HandMatch['changes'][number]) => c.ball === ball && c.franchiseId === franchise;
  return {
    ...h,
    changes: [
      // A second order before the same ball replaces the first.
      ...h.changes.filter((c) => !(still && !c.impact && mine(c))),
      {
        ball,
        franchiseId: franchise,
        ...(still ? { order: still } : {}),
        ...(impact ? { impact } : {}),
      },
    ],
    // Once a match: time to pick after the swap.
    deadline: impact ? Math.max(h.deadline ?? 0, Date.now() + HAND_BALL_MS) : h.deadline,
  };
}

/** The match as `franchise` sees it: never the other owner's pick for the ball being played. */
export function handViewOf(
  h: HandMatch,
  state: ReturnType<typeof playHand> | null,
  c: Sides & {
    stage: HandView['stage'];
    paused: boolean;
    franchise: number;
    nameOf: (id: number) => string;
    /** Overs a side, when not 20. */
    overs?: number;
    /** Who may bowl, by franchise and as named before the match. */
    bowls: (id: number) => boolean;
  },
): HandView {
  const n = state?.next;
  const { franchise, nameOf } = c;
  const plays = h.humans.includes(franchise);
  const away =
    h.status === 'PLAYING' ? h.humans.filter((id) => handAway(h.balls as HandBalls, id)) : [];
  const mine = plays ? n?.teams.find((t) => t.franchiseId === franchise) : undefined;
  const player = (id: number) => ({ playerId: id, name: nameOf(id), bowls: c.bowls(id) });
  const best = state?.result ? bestPlayer(state.result, nameOf) : null;
  return {
    matchNo: h.matchNo,
    stage: c.stage,
    home: c.home,
    away: c.away,
    status: h.status,
    paused: c.paused,
    deadline: h.humans.length === 2 ? h.deadline : null,
    myFranchise: franchise,
    myTurn:
      h.status === 'TOSS_CALL' && h.caller === franchise
        ? 'CALL'
        : h.status === 'TOSS_CHOICE' && h.tossWinner === franchise
          ? 'CHOOSE'
          : n && plays && n.batting === franchise
            ? 'BAT'
            : n && plays && n.fielding === franchise
              ? 'BOWL'
              : null,
    myPick: h.pending[String(franchise)] ?? null,
    ball: h.balls.length,
    toss: {
      caller: h.caller,
      call: h.call,
      coin: h.coin,
      winner: h.tossWinner,
      choseTo: h.choseTo,
    },
    innings: (state?.innings ?? []).map((i, k) => ({
      franchiseId: i.franchiseId,
      runs: i.runs,
      wickets: i.wickets,
      legalBalls: i.legalBalls,
      batting: i.batting.map((b) => ({
        playerId: b.playerId,
        name: nameOf(b.playerId),
        runs: b.runs,
        balls: b.balls,
        out: Boolean(b.out),
      })),
      // In the innings being played, whoever bowled the last over comes last (bowlersNow in the web
      // app shows him beside the current bowler).
      bowling: (n && k === n.innings - 1
        ? [
            ...i.bowling.filter((b) => b.playerId !== n.lastBowler),
            ...i.bowling.filter((b) => b.playerId === n.lastBowler),
          ]
        : i.bowling
      ).map((b) => ({
        playerId: b.playerId,
        name: nameOf(b.playerId),
        legalBalls: b.legalBalls,
        runs: b.runs,
        wickets: b.wickets,
      })),
    })),
    next: n
      ? {
          innings: n.innings,
          over: n.over,
          legalInOver: n.legalInOver,
          batting: n.batting,
          fielding: n.fielding,
          striker: (() => {
            const line = state?.innings[n.innings - 1]?.batting.find(
              (b) => b.playerId === n.striker,
            );
            return {
              playerId: n.striker,
              name: nameOf(n.striker),
              runs: line?.runs ?? 0,
              balls: line?.balls ?? 0,
            };
          })(),
          nonStriker: (() => {
            const line = state?.innings[n.innings - 1]?.batting.find(
              (b) => b.playerId === n.nonStriker,
            );
            return {
              playerId: n.nonStriker,
              name: nameOf(n.nonStriker),
              runs: line?.runs ?? 0,
              balls: line?.balls ?? 0,
            };
          })(),
          bowler: (() => {
            const line = state?.innings[n.innings - 1]?.bowling.find(
              (b) => b.playerId === n.bowler,
            );
            return {
              playerId: n.bowler,
              name: nameOf(n.bowler),
              legalBalls: line?.legalBalls ?? 0,
              runs: line?.runs ?? 0,
              wickets: line?.wickets ?? 0,
            };
          })(),
          bowlerCalled: n.bowlerCalled,
          bowlerOptions: n.bowlerOptions.map((id) => ({ playerId: id, name: nameOf(id) })),
          freeHit: n.freeHit,
          allowed: n.batting === franchise ? n.batAllowed : n.bowlAllowed,
          ...(n.fielding === franchise && plays && n.danger ? { danger: true } : {}),
        }
      : null,
    lastBall: h.balls.length
      ? {
          bat: h.balls.at(-1)?.bat ?? null,
          bowl: h.balls.at(-1)?.bowl ?? null,
          text: state?.lastEvent?.wicket
            ? 'OUT'
            : state?.lastEvent?.kind === 'NOBALL'
              ? 'No-ball'
              : String(state?.lastEvent?.batRuns ?? 0),
          ...(state?.lastEvent?.dropped
            ? {
                dropped: { playerId: state.lastEvent.batter, name: nameOf(state.lastEvent.batter) },
              }
            : {}),
          ...(state?.lastEvent?.danger ? { danger: true } : {}),
        }
      : null,
    ...(mine
      ? {
          team: {
            waiting: mine.waiting.map(player),
            impact: {
              used: mine.impact.used && {
                in: player(mine.impact.used.in),
                out: player(mine.impact.used.out),
              },
              options: mine.impact.options.map((o) => ({
                in: player(o.in),
                outs: o.outs.map(player),
              })),
            },
          },
        }
      : {}),
    stars: (h.stars ?? []).map((s) => ({
      playerId: s.playerId,
      kind: s.kind,
      bonus: s.bonus,
      used: state?.starsUsed.includes(s.playerId) ?? false,
    })),
    ...(away.length ? { computerFor: away } : {}),
    ...(best ? { playerOfMatch: best } : {}),
    ...(c.overs ? { overs: c.overs } : {}),
  };
}
