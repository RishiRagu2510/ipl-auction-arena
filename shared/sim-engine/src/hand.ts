// Hand cricket: each ball the batting owner and the bowling owner pick 1, 2, 3, 4 or 6.
// - Different numbers: the batter scores his number.
// - Same number: out (bowled), except on a free hit, where he scores it.
// - Bowler missed (null): no-ball. 1 run + batter's number as extras, next ball is a free hit.
//   Never 3 no-balls in a row (the server picks the third).
// - Batter missed (null): ball counts as a dot, -5 runs (never below 0).
// - Each owner may pick 4 and 6 at most twice an over.
// - 20 overs, 10 wickets; ties go to up to 3 hand cricket Super Overs, then a seeded coin toss.
import type {
  BallEvent,
  BattingLine,
  BowlingLine,
  InningsResult,
  MatchResult,
  Player,
  Result,
  SuperOverResult,
  TeamSheet,
} from './match';
import { seededRandom } from './random';

export type HandPick = 1 | 2 | 3 | 4 | 5 | 6;

export interface HandBall {
  bat: HandPick | null;
  bowl: HandPick | null;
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

export interface HandInput {
  seed: number;
  home: TeamSheet;
  away: TeamSheet;
  toss: { winner: number; choseTo: 'BAT' | 'BOWL' };
  balls: HandBall[];
  bowlers?: HandBowlerCall[];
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
      }
    | undefined;
  innings: InningsResult[];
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

function allowedPicks(used4: number, used6: number): HandPick[] {
  return ALL_PICKS.filter((n) => (n === 4 ? used4 < 2 : n === 6 ? used6 < 2 : true));
}

function defaultBowler(
  sheet: TeamSheet,
  oversBy: Map<number, number>,
  lastBowler: number | undefined,
  most: number,
): number {
  const options = sheet.bowlers.filter((id) => id !== lastBowler && (oversBy.get(id) ?? 0) < most);
  return options[0] ?? sheet.bowlers[0] ?? sheet.battingOrder[0]?.playerId ?? 1;
}

function bowlerOptionsOf(
  sheet: TeamSheet,
  oversBy: Map<number, number>,
  lastBowler: number | undefined,
  most: number,
): number[] {
  const xiIds = new Set(sheet.battingOrder.map((p) => p.playerId));
  return sheet.bowlers.filter(
    (id) => xiIds.has(id) && id !== lastBowler && (oversBy.get(id) ?? 0) < most,
  );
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
  const sheetOf = (fid: number) => (fid === input.home.franchiseId ? input.home : input.away);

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
  ): { done: boolean; result: InningsResult; paused?: HandState['next'] } => {
    const batSheet = sheetOf(batId);
    const bowlSheet = sheetOf(bowlId);
    const order = batSheet.battingOrder.map((p: Player) => p.playerId);
    let nextBatterIdx = 2;
    let striker = order[0] ?? 1;
    let nonStriker = order[1] ?? 2;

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

    const oversBy = new Map<number, number>();
    let lastBowler: number | undefined;
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    let penalties = 0;
    const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0 };
    const fow: InningsResult['fallOfWickets'] = [];
    let freeHit = false;
    let bowlNoBallStreak = 0;

    for (let over = 0; over < maxOvers; over++) {
      if (wickets >= maxWickets || (target !== undefined && runs >= target)) break;
      const call = input.bowlers?.find((b) => b.innings === inningsNo && b.over === over);
      const options = bowlerOptionsOf(bowlSheet, oversBy, lastBowler, most);
      const bowler =
        call && options.includes(call.bowler)
          ? call.bowler
          : defaultBowler(bowlSheet, oversBy, lastBowler, most);
      const bLine = ensureBowl(bowler);

      let bat4 = 0;
      let bat6 = 0;
      let bowl4 = 0;
      let bowl6 = 0;
      let legalInOver = 0;

      while (legalInOver < BALLS_PER_OVER) {
        if (wickets >= maxWickets || (target !== undefined && runs >= target)) break;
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
            },
          };
        }

        const pick = input.balls[ballIdx++] as HandBall;
        const batPick = pick.bat;
        const bowlPick = pick.bowl;

        if (batPick === 4) bat4++;
        if (batPick === 6) bat6++;
        if (bowlPick === 4) bowl4++;
        if (bowlPick === 6) bowl6++;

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
          };
          events.push(ev);
          lastEvent = ev;
          freeHit = false;
          continue;
        }

        if (batPick === bowlPick && !freeHit) {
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
          };
          events.push(ev);
          lastEvent = ev;
          if (wickets < maxWickets && nextBatterIdx < order.length) {
            striker = order[nextBatterIdx++] as number;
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
      lastEvent,
    };
  }

  const i2 = playInnings(2, second, first, overs, 10, i1.result.runs + 1);
  if (!i2.done) {
    return {
      done: false,
      next: i2.paused,
      innings: [i1.result, i2.result],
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
      const so1 = playInnings(1, batsFirst, batsSecond, 1, 2);
      if (!so1.done) {
        return {
          done: false,
          next: so1.paused,
          innings: [i1.result, i2.result],
          lastEvent,
        };
      }
      const so2 = playInnings(2, batsSecond, batsFirst, 1, 2, so1.result.runs + 1);
      if (!so2.done) {
        return {
          done: false,
          next: so2.paused,
          innings: [i1.result, i2.result],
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
    lastEvent,
    result: {
      seed: input.seed,
      toss: input.toss,
      innings: [i1.result, i2.result],
      events: matchEvents,
      impact: [],
      superOvers,
      result: outcome,
    },
  };
}
