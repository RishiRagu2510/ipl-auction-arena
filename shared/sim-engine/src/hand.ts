// Hand cricket: each ball the batting owner and the bowling owner pick 1, 2, 3, 4 or 6.
// - Different numbers: the batter scores his number.
// - Same number: out (bowled), except on a free hit, where he scores it.
// - Bowler missed (null): no-ball. 1 run + batter's number as extras, next ball is a free hit.
//   Never 3 no-balls in a row (the server picks the third).
// - Batter missed (null): ball counts as a dot, -5 runs (never below 0).
// - Each owner may pick 4 and 6 at most twice an over.
// - During the match an owner may change the order of the batters still to come, and bring on one Impact
//   substitute at an over end, the start of an innings or after a wicket (docs/adr/0081).
// - A star has one bonus a match (docs/adr/0085). A batter's first out does not count: no run, he stays. A
//   bowler has one danger ball, when his owner chooses: his number and those beside it are out.
// - 20 overs, 10 wickets; ties go to up to 3 hand cricket Super Overs, then a seeded coin toss.
import {
  type BallEvent,
  type BattingLine,
  type BowlingLine,
  feasible,
  type ImpactSwap,
  type InningsResult,
  MAX_OVERSEAS,
  type MatchResult,
  overseasIn,
  type Result,
  type SuperOverResult,
  type TeamSheet,
} from './match';
import { seededRandom } from './random';

export type HandPick = 1 | 2 | 3 | 4 | 5 | 6;

export interface HandBall {
  bat: HandPick | null;
  bowl: HandPick | null;
  /** The bowler's danger ball. Without a star bowling, on a free hit or used already: nothing. */
  danger?: boolean;
  /** Owners who sent no number for this ball; the rules above do not read it. */
  missed?: number[];
}

/** An owner who misses this many balls in a row is away: the computer plays his side. */
export const HAND_AWAY_AFTER = 2;

/** Is this owner away? He is back with the first ball he does not miss. */
export function handAway(balls: readonly HandBall[], owner: number): boolean {
  const last = balls.slice(-HAND_AWAY_AFTER);
  return last.length === HAND_AWAY_AFTER && last.every((b) => b.missed?.includes(owner));
}

/** He is back: his last ball no longer counts as missed (the ball itself stands). */
export function handBack(balls: readonly HandBall[], owner: number): HandBall[] {
  return balls.map((b, i) => {
    if (i !== balls.length - 1 || !b.missed) return b;
    return { ...b, missed: b.missed.filter((id) => id !== owner) };
  });
}

export interface HandBowlerCall {
  innings: 1 | 2;
  over: number;
  bowler: number;
}

/** What an owner changed in his side, before ball number `ball` (0 for the first of the match). */
export interface HandChange {
  ball: number;
  franchiseId: number;
  /** The batters still to come, in their new order. */
  order?: number[];
  impact?: { in: number; out: number };
}

/** What an owner may change in his side now. */
export interface HandTeam {
  franchiseId: number;
  /** Batters still to come, in order. Before a new batter's first ball he is still one of them. */
  waiting: number[];
  impact: {
    used: { in: number; out: number } | null;
    /** The substitutes who may come on now, and for whom; empty when it is not the moment. */
    options: { in: number; outs: number[] }[];
  };
}

/** A player with a bonus; BOTH: the one that comes first. */
export interface HandStar {
  playerId: number;
  bonus: 'BAT' | 'BOWL' | 'BOTH';
}

export interface HandInput {
  seed: number;
  home: TeamSheet;
  away: TeamSheet;
  toss: { winner: number; choseTo: 'BAT' | 'BOWL' };
  balls: HandBall[];
  bowlers?: HandBowlerCall[];
  /** The owners' changes during the match, in the order they made them. One the rules refuse does nothing. */
  changes?: HandChange[];
  /** Both sides' stars. */
  stars?: readonly HandStar[];
  /** Overs a side: 20, or fewer in a quick match (docs/adr/0072). */
  overs?: number;
}

export interface HandState {
  done: boolean;
  result?: MatchResult;
  next?:
    | {
        innings: 1 | 2;
        over: number;
        legalInOver: number;
        batting: number;
        fielding: number;
        striker: number;
        nonStriker: number;
        bowler: number;
        /** Who bowled the over before this one; none in the first over. */
        lastBowler?: number;
        bowlerCalled: boolean;
        bowlerOptions: number[];
        freeHit: boolean;
        batAllowed: HandPick[];
        bowlAllowed: HandPick[];
        batNoBallStreak: number;
        bowlNoBallStreak: number;
        teams: HandTeam[];
        /** The bowler may bowl his danger ball now. */
        danger: boolean;
      }
    | undefined;
  innings: InningsResult[];
  /** Stars whose bonus is gone. */
  starsUsed: number[];
  lastEvent?: BallEvent | undefined;
}

const ALL_PICKS: HandPick[] = [1, 2, 3, 4, 6];
const OVERS = 20;
const BALLS_PER_OVER = 6;
/** A fifth of the overs, as in T20: 4 of 20, 1 of 5. */
const maxOversPerBowler = (overs: number) => Math.ceil(overs / 5);
const MAX_SUPER_OVERS = 3;

export function coinToss(seed: number): 'HEADS' | 'TAILS' {
  return seededRandom(seed).nextInt(2) === 0 ? 'HEADS' : 'TAILS';
}

export function tossChoice(seed: number): 'BAT' | 'BOWL' {
  return seededRandom((seed ^ 0x9e3779b9) >>> 0).nextInt(2) === 0 ? 'BAT' : 'BOWL';
}

export function handPick(seed: number, step: number, allowed: readonly HandPick[]): HandPick {
  const rng = seededRandom((seed + step * 2654435761) >>> 0);
  return allowed[rng.nextInt(allowed.length)] ?? 1;
}

/** Out on a danger ball: his number, and the ones beside it on the buttons (4 is beside 3 and 6). */
const beside = (a: HandPick, b: HandPick) =>
  Math.abs(ALL_PICKS.indexOf(a) - ALL_PICKS.indexOf(b)) <= 1;

function allowedPicks(used4: number, used6: number): HandPick[] {
  return ALL_PICKS.filter((n) => (n === 4 ? used4 < 2 : n === 6 ? used6 < 2 : true));
}

/** A side as the match goes on. */
interface Side {
  sheet: TeamSheet;
  /** Batting order; a replaced player who had batted keeps his place, his substitute goes in last. */
  order: number[];
  /** How many of the order have come in for good this innings. */
  locked: number;
  bowlers: number[];
  swap: ImpactSwap | null;
}

const sideOf = (sheet: TeamSheet): Side => ({
  sheet,
  order: sheet.battingOrder.map((p) => p.playerId),
  locked: 0,
  bowlers: sheet.bowlers.filter((id) => sheet.battingOrder.some((p) => p.playerId === id)),
  swap: null,
});

/** The XI now. */
const xiOf = (s: Side) => [
  ...s.sheet.battingOrder.map((p) => p.playerId).filter((id) => id !== s.swap?.out),
  ...(s.swap ? [s.swap.in] : []),
];

/** What the bowling a side has left asks for: nothing once it has bowled. */
interface OversLeft {
  overs: number;
  by: Map<number, number>;
  last: number | undefined;
  most: number;
}
const canBowl = (bowlers: readonly number[], l: OversLeft) =>
  feasible(new Map(bowlers.map((id) => [id, l.most - (l.by.get(id) ?? 0)])), l.overs, l.last);

/** Whom each substitute may replace now. `busy`: at the crease, or bowling this over. */
function swaps(s: Side, busy: readonly number[], left: OversLeft | null) {
  if (s.swap) return [];
  const xi = xiOf(s);
  const squad = [...s.sheet.battingOrder, ...(s.sheet.substitutes ?? [])];
  const from = (id: number) => (squad.find((p) => p.playerId === id)?.isOverseas ? 1 : 0);
  const overseas = overseasIn(s.sheet.battingOrder);
  return (s.sheet.substitutes ?? []).flatMap((sub) => {
    if (sub.isOverseas && overseas > 3) return [];
    const outs = xi.filter((out) => {
      if (busy.includes(out)) return false;
      if (sub.isOverseas && overseas - from(out) + 1 > MAX_OVERSEAS) return false;
      const bowlers = bowlersAfter(s, sub.playerId, out);
      return left === null || canBowl(bowlers, left);
    });
    return outs.length ? [{ in: sub.playerId, outs }] : [];
  });
}
const bowlersAfter = (s: Side, inId: number, outId: number) => [
  ...s.bowlers.filter((id) => id !== outId),
  ...(s.sheet.bowlers.includes(inId) ? [inId] : []),
];

/** The new order of those still to come: whoever the owner named, then the rest as they were. */
function reorder(s: Side, want: readonly number[]) {
  const waiting = s.order.slice(s.locked);
  const named = [...new Set(want)].filter((id) => waiting.includes(id));
  s.order = [
    ...s.order.slice(0, s.locked),
    ...named,
    ...waiting.filter((id) => !named.includes(id)),
  ];
}

/** Without a call: the side's first bowler who may bowl and leaves the other overs possible. */
function defaultBowler(s: Side, options: readonly number[], left: OversLeft): number {
  const keeps = options.find((id) =>
    canBowl(s.bowlers, {
      ...left,
      overs: left.overs - 1,
      by: new Map(left.by).set(id, (left.by.get(id) ?? 0) + 1),
      last: id,
    }),
  );
  return keeps ?? options[0] ?? s.bowlers.find((id) => id !== left.last) ?? (s.order[0] as number);
}

export function playHand(input: HandInput): HandState {
  const overs = input.overs ?? OVERS;
  const most = maxOversPerBowler(overs);
  const first =
    input.toss.choseTo === 'BAT'
      ? input.toss.winner
      : input.toss.winner === input.home.franchiseId
        ? input.away.franchiseId
        : input.home.franchiseId;
  const second = first === input.home.franchiseId ? input.away.franchiseId : input.home.franchiseId;
  const home = sideOf(input.home);
  const away = sideOf(input.away);
  const sideBy = (fid: number) => (fid === input.home.franchiseId ? home : away);
  const changes = input.changes ?? [];
  let made = 0;
  const starsUsed: number[] = [];
  const hasBonus = (id: number, bonus: 'BAT' | 'BOWL') =>
    !starsUsed.includes(id) &&
    (input.stars ?? []).some((s) => s.playerId === id && (s.bonus === bonus || s.bonus === 'BOTH'));

  let ballIdx = 0;
  const matchEvents: BallEvent[] = [];
  // Where the balls being played are recorded: the match, or the current Super Over.
  let events = matchEvents;
  let lastEvent: BallEvent | undefined;

  const playInnings = (
    inningsNo: 1 | 2,
    batId: number,
    bowlId: number,
    maxOvers: number,
    maxWickets: number,
    target?: number,
    superOver = false,
  ): { done: boolean; result: InningsResult; paused?: HandState['next'] } => {
    const batSide = sideBy(batId);
    const bowlSide = sideBy(bowlId);
    // Whoever was replaced is out of it in a Super Over too.
    batSide.order = batSide.order.filter((id) => !superOver || id !== batSide.swap?.out);
    batSide.locked = 0;
    const oversBy = new Map<number, number>();
    let lastBowler: number | undefined;
    // Where the innings stands, for what the owners may change.
    const at = {
      over: 0,
      /** Balls bowled in this over, fair or not. */
      balls: 0,
      afterWicket: false,
      /** That wicket ended the over. */
      overEnd: false,
      bowler: 0,
      events: 0,
    };
    /** Those still to come, with a batter who has come in but not faced a ball: he may yet change. */
    let waiting = { ball: -1, ids: [] as number[] };
    const stillToCome = () =>
      waiting.ball === ballIdx ? waiting.ids : batSide.order.slice(batSide.locked);
    const crease = () => {
      const gone = new Set(fow.map((w) => w.playerOut));
      const inFor = batSide.order.length - stillToCome().length;
      return batSide.order.slice(0, inFor).filter((id) => !gone.has(id));
    };
    const swapsFor = (side: Side) => {
      if (superOver || (at.balls > 0 && !at.afterWicket)) return [];
      if (side === batSide)
        // The side batting first still has all its overs to bowl.
        return swaps(
          side,
          crease(),
          inningsNo === 1 ? { overs, by: new Map(), last: undefined, most } : null,
        );
      const during = at.balls > 0;
      return swaps(side, during && !at.overEnd ? [at.bowler] : [], {
        overs: maxOvers - at.over - (during ? 1 : 0),
        by: during ? new Map(oversBy).set(at.bowler, (oversBy.get(at.bowler) ?? 0) + 1) : oversBy,
        last: during ? at.bowler : lastBowler,
        most,
      });
    };
    /** The owners' changes up to the ball about to be bowled. */
    const change = () => {
      for (; made < changes.length && (changes[made] as HandChange).ball <= ballIdx; made++) {
        const c = changes[made] as HandChange;
        const side = sideBy(c.franchiseId);
        const { impact } = c;
        if (
          impact &&
          swapsFor(side).some((o) => o.in === impact.in && o.outs.includes(impact.out))
        ) {
          const batted = side.order.indexOf(impact.out) < side.locked;
          side.bowlers = bowlersAfter(side, impact.in, impact.out);
          side.order = batted
            ? [...side.order, impact.in]
            : side.order.map((id) => (id === impact.out ? impact.in : id));
          side.swap = {
            franchiseId: c.franchiseId,
            ...impact,
            innings: inningsNo,
            over: at.overEnd ? at.over + 1 : at.over,
            ...(at.balls > 0 && !at.overEnd ? { ball: at.events } : {}),
          };
        }
        if (c.order) reorder(side, c.order);
      }
    };
    const fow: InningsResult['fallOfWickets'] = [];
    change();
    let striker = batSide.order[0] as number;
    let nonStriker = batSide.order[1] as number;
    batSide.locked = 2;
    waiting = { ball: ballIdx, ids: batSide.order };

    const batLines = new Map<number, BattingLine>();
    const ensureBat = (id: number) => {
      let l = batLines.get(id);
      if (!l) {
        l = { playerId: id, runs: 0, balls: 0, fours: 0, sixes: 0 };
        batLines.set(id, l);
      }
      return l;
    };
    ensureBat(striker);
    ensureBat(nonStriker);

    const bowlLines = new Map<number, BowlingLine>();
    const ensureBowl = (id: number) => {
      let l = bowlLines.get(id);
      if (!l) {
        l = { playerId: id, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noballs: 0 };
        bowlLines.set(id, l);
      }
      return l;
    };

    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    let penalties = 0;
    const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0 };
    let freeHit = false;
    let bowlNoBallStreak = 0;

    for (let over = 0; over < maxOvers; over++) {
      if (wickets >= maxWickets || (target !== undefined && runs >= target)) break;
      const call = input.bowlers?.find((b) => b.innings === inningsNo && b.over === over);
      at.over = over;
      at.balls = 0;
      at.afterWicket = false;
      at.overEnd = false;
      change();
      const options = bowlSide.bowlers.filter(
        (id) => id !== lastBowler && (oversBy.get(id) ?? 0) < most,
      );
      const bowler =
        call && options.includes(call.bowler)
          ? call.bowler
          : defaultBowler(bowlSide, options, {
              overs: maxOvers - over,
              by: oversBy,
              last: lastBowler,
              most,
            });
      at.bowler = bowler;
      const bLine = ensureBowl(bowler);

      let bat4 = 0;
      let bat6 = 0;
      let bowl4 = 0;
      let bowl6 = 0;
      let legalInOver = 0;

      while (legalInOver < BALLS_PER_OVER) {
        if (wickets >= maxWickets || (target !== undefined && runs >= target)) break;
        change();
        const batAllowed = allowedPicks(bat4, bat6);
        const bowlAllowed = allowedPicks(bowl4, bowl6);

        if (ballIdx >= input.balls.length) {
          return {
            done: false,
            result: {
              franchiseId: batId,
              runs,
              wickets,
              legalBalls,
              extras,
              ...(penalties ? { penalty: penalties } : {}),
              batting: [...batLines.values()],
              bowling: [...bowlLines.values()],
              fallOfWickets: fow,
            },
            paused: {
              innings: inningsNo,
              over,
              legalInOver,
              batting: batId,
              fielding: bowlId,
              striker,
              nonStriker,
              bowler,
              ...(lastBowler === undefined ? {} : { lastBowler }),
              bowlerCalled: Boolean(call),
              bowlerOptions: legalInOver === 0 ? options : [],
              freeHit,
              batAllowed,
              bowlAllowed,
              batNoBallStreak: 0,
              bowlNoBallStreak,
              danger: !freeHit && hasBonus(bowler, 'BOWL'),
              teams: [batSide, bowlSide].map((side) => ({
                franchiseId: side.sheet.franchiseId,
                waiting:
                  side === batSide
                    ? stillToCome()
                    : inningsNo === 1 && !superOver
                      ? side.order
                      : [],
                impact: {
                  used: side.swap && { in: side.swap.in, out: side.swap.out },
                  options: swapsFor(side),
                },
              })),
            },
          };
        }

        const pick = input.balls[ballIdx++] as HandBall;
        at.balls++;
        at.events++;
        at.afterWicket = false;
        const batPick = pick.bat;
        const bowlPick = pick.bowl;

        if (batPick === 4) bat4++;
        if (batPick === 6) bat6++;
        if (bowlPick === 4) bowl4++;
        if (bowlPick === 6) bowl6++;

        const danger =
          Boolean(pick.danger) && bowlPick !== null && !freeHit && hasBonus(bowler, 'BOWL');
        if (danger) starsUsed.push(bowler);
        const flag = danger ? { danger: true as const } : {};

        const sLine = ensureBat(striker);

        if (bowlPick === null) {
          if (bowlNoBallStreak >= 2) {
            throw new RangeError('never three no-balls in a row');
          }
          bowlNoBallStreak++;
          const extraRuns = 1 + (batPick ?? 0);
          runs += extraRuns;
          extras.noballs += 1;
          if (batPick) extras.byes += batPick;
          bLine.noballs += 1;
          bLine.runs += 1; // the batter's number is byes, which are not the bowler's
          sLine.balls += 1;
          const ev: BallEvent = {
            innings: inningsNo,
            over,
            kind: 'NOBALL',
            batter: striker,
            nonStriker,
            bowler,
            batRuns: 0,
            extras: { wides: 0, noballs: 1, byes: batPick ?? 0, legbyes: 0 },
            freeHit,
          };
          events.push(ev);
          lastEvent = ev;
          freeHit = true;
          continue;
        }

        bowlNoBallStreak = 0;
        legalInOver++;
        legalBalls++;
        bLine.legalBalls += 1;
        sLine.balls += 1;

        if (batPick === null) {
          const before = runs;
          runs = Math.max(0, runs - 5);
          const penalty = before - runs;
          penalties += penalty;
          const ev: BallEvent = {
            innings: inningsNo,
            over,
            kind: 'LEGAL',
            batter: striker,
            nonStriker,
            bowler,
            batRuns: 0,
            extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
            freeHit,
            ...(penalty ? { penalty } : {}),
            ...flag,
          };
          events.push(ev);
          lastEvent = ev;
          freeHit = false;
          continue;
        }

        const out = !freeHit && (batPick === bowlPick || (danger && beside(batPick, bowlPick)));
        if (out && hasBonus(striker, 'BAT')) {
          starsUsed.push(striker);
          const ev: BallEvent = {
            innings: inningsNo,
            over,
            kind: 'LEGAL',
            batter: striker,
            nonStriker,
            bowler,
            batRuns: 0,
            extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
            freeHit: false,
            dropped: true,
            ...flag,
          };
          events.push(ev);
          lastEvent = ev;
          continue;
        }

        if (out) {
          wickets++;
          bLine.wickets += 1;
          sLine.out = { kind: 'bowled', bowler };
          fow.push({ wicket: wickets, runs, legalBalls, playerOut: striker });
          const ev: BallEvent = {
            innings: inningsNo,
            over,
            kind: 'LEGAL',
            batter: striker,
            nonStriker,
            bowler,
            batRuns: 0,
            extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
            freeHit: false,
            wicket: { kind: 'bowled', playerOut: striker, bowlerCredited: true },
            ...flag,
          };
          events.push(ev);
          lastEvent = ev;
          at.afterWicket = true;
          at.overEnd = legalInOver >= BALLS_PER_OVER;
          // Who comes in next may be his owner's choice, or the Impact Player. A change made after the
          // innings waits for the next one.
          if (wickets < maxWickets && !(at.overEnd && over + 1 >= maxOvers)) change();
          if (wickets < maxWickets && batSide.locked < batSide.order.length) {
            waiting = { ball: ballIdx, ids: batSide.order.slice(batSide.locked) };
            striker = batSide.order[batSide.locked++] as number;
            ensureBat(striker);
          }
          freeHit = false;
          continue;
        }

        runs += batPick;
        sLine.runs += batPick;
        if (batPick === 4) sLine.fours += 1;
        if (batPick === 6) sLine.sixes += 1;
        bLine.runs += batPick;
        const ev: BallEvent = {
          innings: inningsNo,
          over,
          kind: 'LEGAL',
          batter: striker,
          nonStriker,
          bowler,
          batRuns: batPick,
          extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
          freeHit,
          ...flag,
        };
        events.push(ev);
        lastEvent = ev;
        freeHit = false;
        if (batPick % 2 === 1) {
          [striker, nonStriker] = [nonStriker, striker];
        }
      }

      oversBy.set(bowler, (oversBy.get(bowler) ?? 0) + 1);
      lastBowler = bowler;
      [striker, nonStriker] = [nonStriker, striker];
    }

    return {
      done: true,
      result: {
        franchiseId: batId,
        runs,
        wickets,
        legalBalls,
        extras,
        ...(penalties ? { penalty: penalties } : {}),
        batting: [...batLines.values()],
        bowling: [...bowlLines.values()],
        fallOfWickets: fow,
      },
    };
  };

  const i1 = playInnings(1, first, second, overs, 10);
  if (!i1.done) {
    return {
      done: false,
      next: i1.paused,
      innings: [i1.result],
      starsUsed,
      lastEvent,
    };
  }

  const i2 = playInnings(2, second, first, overs, 10, i1.result.runs + 1);
  if (!i2.done) {
    return {
      done: false,
      next: i2.paused,
      innings: [i1.result, i2.result],
      starsUsed,
      lastEvent,
    };
  }

  const superOvers: SuperOverResult[] = [];
  let outcome: Result;
  if (i2.result.runs > i1.result.runs) {
    outcome = { kind: 'WIN', winner: second, byWickets: 10 - i2.result.wickets };
  } else if (i1.result.runs > i2.result.runs) {
    outcome = { kind: 'WIN', winner: first, byRuns: i1.result.runs - i2.result.runs };
  } else {
    let batsFirst = second;
    let winner: number | null = null;
    for (let k = 1; winner === null && k <= MAX_SUPER_OVERS; k++) {
      const batsSecond = batsFirst === first ? second : first;
      events = [];
      const so1 = playInnings(1, batsFirst, batsSecond, 1, 2, undefined, true);
      if (!so1.done) {
        return {
          done: false,
          next: so1.paused,
          innings: [i1.result, i2.result],
          starsUsed,
          lastEvent,
        };
      }
      const so2 = playInnings(2, batsSecond, batsFirst, 1, 2, so1.result.runs + 1, true);
      if (!so2.done) {
        return {
          done: false,
          next: so2.paused,
          innings: [i1.result, i2.result],
          starsUsed,
          lastEvent,
        };
      }
      superOvers.push({
        innings: [so1.result, so2.result],
        events,
      });
      if (so2.result.runs > so1.result.runs) winner = batsSecond;
      else if (so1.result.runs > so2.result.runs) winner = batsFirst;
      else batsFirst = batsSecond;
    }
    if (winner === null) {
      const w = coinToss((input.seed ^ 0x5ec0de) >>> 0) === 'HEADS' ? first : second;
      outcome = { kind: 'TIE', winner: w, superOverWinner: w, decidedBy: 'COIN' };
    } else {
      outcome = { kind: 'TIE', winner, superOverWinner: winner };
    }
  }

  return {
    done: true,
    innings: [i1.result, i2.result],
    starsUsed,
    lastEvent,
    result: {
      seed: input.seed,
      toss: input.toss,
      innings: [i1.result, i2.result],
      events: matchEvents,
      impact: [first, second].flatMap((id) => sideBy(id).swap ?? []),
      superOvers,
      result: outcome,
    },
  };
}
