// Seeded ball-by-ball T20 simulation (ROADMAP P0-07, P4-02; docs/adr/0008, 0042).
// 20 overs, powerplay 1-6, at most 4 overs per bowler, no bowler twice in a row, wides, no balls
// with a free hit, byes and leg byes; the Impact Player (one swap per side at an allowed moment,
// at most 4 overseas in the XI); Super Overs until there is a winner; game situation (protecting
// wickets, accelerating, chasing). The same input and seed always give the same match.
import { APPROVED_MODEL, adjustedWeight, type RatingModel } from './model';
import { type SeededRandom, seededRandom } from './random';
import { type BaseRates, type PhaseTable, phaseOfOver, phaseTables, type Weighted } from './rates';
import { GAME_SITUATION, intent, type SituationModel, situationWeight } from './situation';

export interface Player {
  playerId: number;
  /** 0 to 99; 50 is league average. */
  bat: number;
  bowl: number;
  /** Counts towards the 4 overseas players an XI may field. */
  isOverseas?: boolean;
}

/**
 * One Impact Player swap: `in` (a named substitute) replaces `out` (in the XI) at the innings
 * break or at the start of an over (start of an innings, an over end). The replaced player cannot
 * return; the substitute may bat anywhere and bowl a full 4 overs.
 */
export interface ImpactPlan {
  in: number;
  out: number;
  at: 'INNINGS_BREAK' | { innings: 1 | 2; over: number };
}

export interface TeamSheet {
  franchiseId: number;
  /** The XI in batting order. */
  battingOrder: Player[];
  /** Who may bowl: XI players (at least 5, so 20 overs can always be bowled) and substitutes. */
  bowlers: number[];
  /** Up to 5 named Impact substitutes. */
  substitutes?: Player[];
  /** AUTO (AI cover; owner decision 19 Dec 2026): a swap at the innings break. Default AUTO with substitutes. */
  impact?: 'AUTO' | 'NONE' | ImpactPlan;
}

export type DeliveryKind = 'LEGAL' | 'WIDE' | 'NOBALL';

export interface BallEvent {
  innings: 1 | 2;
  /** 0-based over. */
  over: number;
  kind: DeliveryKind;
  batter: number;
  nonStriker: number;
  bowler: number;
  batRuns: number;
  extras: { wides: number; noballs: number; byes: number; legbyes: number };
  freeHit: boolean;
  /** Hand cricket: a star batter's first "out", which does not count (docs/adr/0085). */
  dropped?: true;
  /** Hand cricket: a star bowler's danger ball. */
  danger?: true;
  /** Hand cricket: runs taken off the total because the batter picked no number. */
  penalty?: number;
  wicket?: { kind: string; playerOut: number; bowlerCredited: boolean };
}

export interface BattingLine {
  playerId: number;
  runs: number;
  /** Balls faced: fair balls and no balls, not wides. */
  balls: number;
  fours: number;
  sixes: number;
  out?: { kind: string; bowler: number };
}

export interface BowlingLine {
  playerId: number;
  legalBalls: number;
  /** Runs conceded: off the bat, wides and no balls (not byes or leg byes). */
  runs: number;
  wickets: number;
  wides: number;
  noballs: number;
}

export interface InningsResult {
  franchiseId: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: { wides: number; noballs: number; byes: number; legbyes: number };
  /** Hand cricket: runs taken off the total for missed balls. */
  penalty?: number;
  batting: BattingLine[];
  bowling: BowlingLine[];
  fallOfWickets: Array<{ wicket: number; runs: number; legalBalls: number; playerOut: number }>;
}

export interface ImpactSwap {
  franchiseId: number;
  in: number;
  out: number;
  /** When: before this over (0-based) of this innings; the innings break is innings 2, over 0. */
  innings: 1 | 2;
  over: number;
  /** Hand cricket, during that over, after a wicket: how many balls the innings had had by then. */
  ball?: number;
}

/** One Super Over: two innings of at most 6 fair balls or 2 wickets. Not part of any statistic. */
export interface SuperOverResult {
  innings: [InningsResult, InningsResult];
  events: BallEvent[];
}

export type Result =
  | { kind: 'WIN'; winner: number; byRuns?: number; byWickets?: number }
  /** Tied: decided by Super Overs (superOverWinner = winner, kept for older readers). */
  | {
      kind: 'TIE';
      winner: number;
      superOverWinner: number;
      /** Hand cricket: still tied after 3 Super Overs, so a seeded coin decided. */
      decidedBy?: 'COIN';
    }
  /** Abandoned by the server (owner decision: simulated matches always finish). */
  | { kind: 'NO_RESULT' };

export interface MatchResult {
  seed: number;
  toss: { winner: number; choseTo: 'BAT' | 'BOWL' };
  innings: [InningsResult, InningsResult];
  /** The main match's balls (Super Overs are in superOvers). */
  events: BallEvent[];
  impact: ImpactSwap[];
  superOvers: SuperOverResult[];
  result: Result;
  /** Overs a side, if not 20: a match in 3D (docs/adr/0110). */
  overs?: number;
}

/** An owner's batting intent for an over (P4-05; docs/adr/0045). NORMAL: the game situation only. */
export type BattingIntent = 'DEFEND' | 'NORMAL' | 'ATTACK';

/**
 * An owner's calls before an over of the main match (tactical match center, P4-05): the batting
 * side's intent, the fielding side's bowler, and either side's Impact swap. `over` is the over
 * about to be bowled (0 to 19); innings 2 over 0 is the innings break, where `HOLD` keeps the AI
 * from making its swap. Anything not called is the AI's. A call the laws refuse is an error.
 */
export interface OverCall {
  innings: 1 | 2;
  over: number;
  franchiseId: number;
  intent?: BattingIntent;
  bowler?: number;
  impact?: { in: number; out: number } | 'HOLD';
}

/**
 * What a called intent does to a fair ball (per mille): ATTACK raises boundaries and wickets and
 * cuts dot balls by these amounts; DEFEND does the opposite. On top of the game situation.
 */
export interface IntentModel {
  boundary: number;
  wicket: number;
  dot: number;
}

export interface MatchInput {
  seed: number;
  home: TeamSheet;
  away: TeamSheet;
  rates: BaseRates;
  model?: RatingModel;
  /** Game situation; GAME_SITUATION by default, NO_SITUATION for the v0 engine. */
  situation?: SituationModel;
  /** Owners' calls (P4-05); none means the AI captains both sides throughout. */
  calls?: OverCall[];
  /** The called intents' strength; INTENT_CALLS by default. */
  intents?: IntentModel;
}

const OVERS = 20;
const BALLS_PER_OVER = 6;
const MAX_OVERS_PER_BOWLER = 4;
const MIN_BOWLERS = 5;
export const MAX_OVERSEAS = 4;
const MAX_SUBSTITUTES = 5;
// Dismissals credited to the bowler (Laws of Cricket); run outs are not.
const BOWLER_KINDS = new Set([
  'bowled',
  'caught',
  'caught and bowled',
  'lbw',
  'stumped',
  'hit wicket',
]);

function pick<T>(rng: SeededRandom, items: ReadonlyArray<Weighted<T>>): T {
  const total = items.reduce((s, x) => s + x.weight, 0);
  let r = rng.nextInt(total);
  for (const x of items) {
    if (r < x.weight) return x.value;
    r -= x.weight;
  }
  throw new Error('unreachable: weights are positive');
}

const isRating = (n: number) => Number.isInteger(n) && n >= 0 && n <= 99;
export const overseasIn = (ps: readonly Player[]) => ps.filter((p) => p.isOverseas).length;

function checkSheet(t: TeamSheet): void {
  const ids = t.battingOrder.map((p) => p.playerId);
  if (ids.length !== 11 || new Set(ids).size !== 11)
    throw new RangeError('a team sheet needs 11 different players');
  const subs = t.substitutes ?? [];
  if (subs.length > MAX_SUBSTITUTES)
    throw new RangeError(`at most ${MAX_SUBSTITUTES} Impact substitutes`);
  const all = [...t.battingOrder, ...subs];
  if (new Set(all.map((p) => p.playerId)).size !== all.length)
    throw new RangeError('a substitute cannot also be in the XI, or named twice');
  for (const p of all) {
    if (!isRating(p.bat) || !isRating(p.bowl))
      throw new RangeError(`player ${p.playerId}: ratings must be 0 to 99`);
  }
  if (overseasIn(t.battingOrder) > MAX_OVERSEAS)
    throw new RangeError(`at most ${MAX_OVERSEAS} overseas players in the XI`);
  if (new Set(t.bowlers).size !== t.bowlers.length) throw new RangeError('a bowler is named twice');
  if (t.bowlers.filter((id) => ids.includes(id)).length < MIN_BOWLERS)
    throw new RangeError(`a team sheet needs at least ${MIN_BOWLERS} different bowlers in the XI`);
  const allIds = new Set(all.map((p) => p.playerId));
  if (t.bowlers.some((id) => !allIds.has(id)))
    throw new RangeError('every bowler must be in the XI or a substitute');
  const plan = t.impact;
  if (plan && typeof plan === 'object') {
    if (!subs.some((p) => p.playerId === plan.in))
      throw new RangeError('the Impact Player must be a named substitute');
    if (!ids.includes(plan.out)) throw new RangeError('the replaced player must be in the XI');
    if (
      typeof plan.at === 'object' &&
      (!Number.isInteger(plan.at.over) || plan.at.over < 0 || plan.at.over >= OVERS)
    )
      throw new RangeError('an Impact swap comes before an over from 1 to 20');
  }
}

/** A side as the match goes on: the XI can change once (the Impact Player). */
interface Side {
  sheet: TeamSheet;
  players: Map<number, Player>;
  /** Batting order (ids); a substitute is added, a replaced player who has not batted taken out. */
  order: number[];
  /** Who may bowl now. */
  bowlers: Set<number>;
  startingOverseas: number;
  swapped: ImpactSwap | null;
}

function sideOf(sheet: TeamSheet): Side {
  return {
    sheet,
    players: new Map(
      [...sheet.battingOrder, ...(sheet.substitutes ?? [])].map((p) => [p.playerId, p]),
    ),
    order: sheet.battingOrder.map((p) => p.playerId),
    bowlers: new Set(
      sheet.bowlers.filter((id) => sheet.battingOrder.some((p) => p.playerId === id)),
    ),
    startingOverseas: overseasIn(sheet.battingOrder),
    swapped: null,
  };
}

/** The XI now. */
const xiOf = (s: Side): number[] => {
  const ids = s.sheet.battingOrder.map((p) => p.playerId).filter((id) => id !== s.swapped?.out);
  return s.swapped ? [...ids, s.swapped.in] : ids;
};

/** @internal Can `n` more overs be bowled with these caps, the first not by `last`? (Most-overs-left first is optimal.) */
export function feasible(caps: Map<number, number>, n: number, last: number | undefined): boolean {
  const left = new Map(caps);
  let prev = last;
  for (let i = 0; i < n; i++) {
    let best: number | undefined;
    for (const [id, c] of left) {
      if (id === prev || c === 0) continue;
      if (best === undefined || c > (left.get(best) ?? 0) || (c === left.get(best) && id < best))
        best = id;
    }
    if (best === undefined) return false;
    left.set(best, (left.get(best) ?? 0) - 1);
    prev = best;
  }
  return true;
}

const capsOf = (bowlers: Iterable<number>, oversBy: Map<number, number>) =>
  new Map([...bowlers].map((id) => [id, MAX_OVERS_PER_BOWLER - (oversBy.get(id) ?? 0)]));

/** The captain: the best bowler by rating who is allowed and keeps the remaining overs possible. */
function chooseBowler(
  field: Side,
  oversBy: Map<number, number>,
  last: number | undefined,
  oversLeft: number,
): number {
  const caps = capsOf(field.bowlers, oversBy);
  const candidates = [...field.bowlers]
    .filter((id) => id !== last && (caps.get(id) ?? 0) > 0)
    .sort((a, b) => (field.players.get(b)?.bowl ?? 0) - (field.players.get(a)?.bowl ?? 0) || a - b);
  for (const id of candidates) {
    const after = new Map(caps).set(id, (caps.get(id) ?? 0) - 1);
    if (feasible(after, oversLeft - 1, id)) return id;
  }
  throw new Error('no bowler can bowl this over'); // cannot happen: swaps keep the overs possible
}

/** Why a called bowler may not bowl this over, or null. */
function bowlerProblem(
  field: Side,
  oversBy: Map<number, number>,
  last: number | undefined,
  oversLeft: number,
  id: number,
): string | null {
  if (!field.bowlers.has(id)) return "not one of the side's bowlers";
  if (id === last) return 'bowled the last over';
  const caps = capsOf(field.bowlers, oversBy);
  if ((caps.get(id) ?? 0) <= 0) return 'has bowled 4 overs';
  const after = new Map(caps).set(id, (caps.get(id) ?? 0) - 1);
  if (!feasible(after, oversLeft - 1, id)) return 'the remaining overs could not then be bowled';
  return null;
}

/** Thrown at a call window to stop the simulation there (simulateUntil). */
class Paused {
  constructor(
    public readonly at: {
      innings: InningsResult;
      events: BallEvent[];
      atCrease: number[];
      batted: Set<number>;
      oversBy: Map<number, number>;
      last: number | undefined;
      oversLeft: number;
    },
  ) {}
}

/**
 * Makes a swap if the rules allow it; returns why not otherwise. `batted`: players who have come
 * in this innings (a batter at the crease cannot be replaced); `oversBy` and `oversLeft` keep the
 * remaining overs possible when the side is fielding.
 */
function trySwap(
  side: Side,
  inId: number,
  outId: number,
  when: { innings: 1 | 2; over: number },
  ctx: {
    atCrease: number[];
    batted: Set<number>;
    fielding: { oversBy: Map<number, number>; oversLeft: number; last: number | undefined } | null;
  },
  placeByRating = false,
): string | null {
  if (side.swapped) return 'the Impact Player is used already';
  const sub = side.sheet.substitutes?.find((p) => p.playerId === inId);
  if (!sub) return 'not a named substitute';
  const xi = xiOf(side);
  if (!xi.includes(outId)) return 'not in the XI';
  if (ctx.atCrease.includes(outId)) return 'a batter at the crease cannot be replaced';
  if (sub.isOverseas) {
    if (side.startingOverseas > 3)
      return 'an overseas substitute needs 3 or fewer overseas in the starting XI';
    const out = side.players.get(outId);
    if (
      overseasIn(xi.map((id) => side.players.get(id) as Player)) - (out?.isOverseas ? 1 : 0) + 1 >
      MAX_OVERSEAS
    )
      return 'at most 4 overseas players in the XI';
  }
  const bowlers = new Set(side.bowlers);
  bowlers.delete(outId);
  if (side.sheet.bowlers.includes(inId)) bowlers.add(inId);
  if (ctx.fielding) {
    const caps = capsOf(bowlers, ctx.fielding.oversBy);
    if (!feasible(caps, ctx.fielding.oversLeft, ctx.fielding.last))
      return 'the remaining overs could not be bowled';
  }
  // The batting order: the substitute takes the replaced player's place if he has not batted;
  // otherwise he goes in after everyone else. AUTO places him by batting rating among those still to bat.
  const pos = side.order.indexOf(outId);
  let order = side.order.filter((id) => id !== outId);
  if (ctx.batted.has(outId)) order = side.order.concat(inId);
  else if (placeByRating) {
    const firstWaiting = order.findIndex((id) => !ctx.batted.has(id));
    let at = order.length;
    for (let i = Math.max(0, firstWaiting); i < order.length; i++)
      if ((side.players.get(order[i] as number)?.bat ?? 0) < sub.bat) {
        at = i;
        break;
      }
    order.splice(at, 0, inId);
  } else order.splice(pos, 0, inId);
  side.order = order;
  side.bowlers = bowlers;
  side.swapped = { franchiseId: side.sheet.franchiseId, in: inId, out: outId, ...when };
  return null;
}

/** AI cover at the innings break (owner decision, 19 Dec 2026). */
function autoSwap(side: Side, role: 'BOWL' | 'BAT', batted: Set<number>): void {
  if (side.swapped || (side.sheet.impact ?? 'AUTO') !== 'AUTO') return;
  const subs = side.sheet.substitutes ?? [];
  const xi = xiOf(side).map((id) => side.players.get(id) as Player);
  const when = { innings: 2 as const, over: 0 };
  if (role === 'BOWL') {
    // Batted first: a batter of little use with the ball out, the best bowling substitute in.
    const ins = subs
      .filter((p) => side.sheet.bowlers.includes(p.playerId))
      .sort((a, b) => b.bowl - a.bowl || a.playerId - b.playerId);
    const outs = xi
      .filter((p) => !side.bowlers.has(p.playerId))
      .sort((a, b) => a.bowl - b.bowl || b.playerId - a.playerId);
    for (const i of ins)
      for (const o of outs)
        if (
          i.bowl > o.bowl &&
          !trySwap(side, i.playerId, o.playerId, when, { atCrease: [], batted, fielding: null })
        )
          return;
  } else {
    // Chasing: a bowler of little use with the bat out, the best batting substitute in.
    const ins = [...subs].sort((a, b) => b.bat - a.bat || a.playerId - b.playerId);
    const outs = xi
      .filter((p) => side.bowlers.has(p.playerId))
      .sort((a, b) => a.bat - b.bat || b.playerId - a.playerId);
    for (const i of ins)
      for (const o of outs)
        if (
          i.bat > o.bat &&
          !trySwap(
            side,
            i.playerId,
            o.playerId,
            when,
            { atCrease: [], batted, fielding: null },
            true,
          )
        )
          return;
  }
}

interface InningsSpec {
  inningsNo: 1 | 2;
  overs: number;
  /** Wickets that end the innings: 10, or 2 in a Super Over. */
  maxWickets: number;
  target?: number;
  /** Super Over: these batters only, this bowler only. */
  superOver?: { batters: number[]; bowler: number };
}

function playInnings(
  rng: SeededRandom,
  spec: InningsSpec,
  bat: Side,
  field: Side,
  tables: ReturnType<typeof phaseTables>,
  rates: BaseRates,
  model: RatingModel,
  situation: SituationModel,
  intents: IntentModel,
  /** Before each over (main match only): the over's batting intent and called bowler, if any. */
  control?: {
    intent: (over: number) => BattingIntent | undefined;
    bowler: (over: number) => number | undefined;
    /** At the start of an over: stop here (a call window), with the innings so far. */
    pause: (over: number) => boolean;
  },
  /** Called before each over (main match only): planned Impact swaps. */
  beforeOver?: (
    over: number,
    state: {
      atCrease: number[];
      batted: Set<number>;
      oversBy: Map<number, number>;
      last: number | undefined;
    },
  ) => void,
): { result: InningsResult; events: BallEvent[] } {
  const batting: BattingLine[] = [];
  const lineOf = new Map<number, BattingLine>();
  const batted = new Set<number>();
  const order = () => spec.superOver?.batters ?? bat.order;
  let nextIn = 0;
  const comeIn = (): number => {
    const id = order()[nextIn++] as number;
    const line: BattingLine = { playerId: id, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batting.push(line);
    lineOf.set(id, line);
    batted.add(id);
    return id;
  };
  const bowling = new Map<number, BowlingLine>();
  const bowlLine = (id: number): BowlingLine => {
    let b = bowling.get(id);
    if (!b) {
      b = { playerId: id, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noballs: 0 };
      bowling.set(id, b);
    }
    return b;
  };
  const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0 };
  const fallOfWickets: InningsResult['fallOfWickets'] = [];
  const events: BallEvent[] = [];
  let striker = 0;
  let nonStriker = 0;
  let runs = 0;
  let wickets = 0;
  let legal = 0;
  let freeHit = false;
  let last: number | undefined;
  const oversBy = new Map<number, number>();
  const length = spec.overs * BALLS_PER_OVER;
  const done = () =>
    wickets === spec.maxWickets || (spec.target !== undefined && runs >= spec.target);
  const swap = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

  const partial = (): InningsResult => ({
    franchiseId: bat.sheet.franchiseId,
    runs,
    wickets,
    legalBalls: legal,
    extras: { ...extras },
    batting: batting.map((l) => ({ ...l })),
    bowling: [...bowling.values()].map((b) => ({ ...b })),
    fallOfWickets: [...fallOfWickets],
  });
  for (let over = 0; over < spec.overs && !done(); over++) {
    if (control?.pause(over))
      throw new Paused({
        innings: partial(),
        events: [...events],
        atCrease: over === 0 ? [] : [striker, nonStriker],
        batted: new Set(batted),
        oversBy: new Map(oversBy),
        last,
        oversLeft: spec.overs - over,
      });
    beforeOver?.(over, {
      atCrease: over === 0 ? [] : [striker, nonStriker],
      batted,
      oversBy,
      last,
    });
    if (over === 0) {
      striker = comeIn();
      nonStriker = comeIn();
    }
    const called = control?.bowler(over);
    if (called !== undefined) {
      const why = bowlerProblem(field, oversBy, last, spec.overs - over, called);
      if (why) throw new RangeError(`bowler ${called} for over ${over + 1}: ${why}`);
    }
    const bowler =
      spec.superOver?.bowler ?? called ?? chooseBowler(field, oversBy, last, spec.overs - over);
    const calledIntent = control?.intent(over);
    oversBy.set(bowler, (oversBy.get(bowler) ?? 0) + 1);
    last = bowler;
    const table: PhaseTable = tables[spec.superOver ? 'death' : phaseOfOver(over, rates)];
    const b = bowlLine(bowler);
    let fairInOver = 0;
    while (fairInOver < BALLS_PER_OVER && !done()) {
      const kind = pick(rng, table.deliveryKind);
      const ev: BallEvent = {
        innings: spec.inningsNo,
        over,
        kind,
        batter: striker,
        nonStriker,
        bowler,
        batRuns: 0,
        extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
        freeHit,
      };
      const line = lineOf.get(striker) as BattingLine;
      if (kind === 'WIDE') {
        const extra = pick(rng, table.wideExtra);
        ev.extras.wides = 1 + extra;
        extras.wides += 1 + extra;
        runs += 1 + extra;
        b.runs += 1 + extra;
        b.wides++;
        if (extra % 2 === 1) swap();
      } else if (kind === 'NOBALL') {
        const r = pick(rng, table.noballBatRuns);
        ev.extras.noballs = 1;
        ev.batRuns = r;
        extras.noballs++;
        runs += 1 + r;
        b.runs += 1 + r;
        b.noballs++;
        line.runs += r;
        line.balls++;
        if (r === 4) line.fours++;
        if (r === 6) line.sixes++;
        freeHit = true;
        if (r % 2 === 1) swap();
      } else {
        legal++;
        fairInOver++;
        b.legalBalls++;
        line.balls++;
        const bowlerRating = field.players.get(bowler)?.bowl ?? 50;
        const batterRating = bat.players.get(striker)?.bat ?? 50;
        const situational = intent(
          {
            wickets,
            legal: legal - 1,
            length,
            need: spec.target !== undefined ? spec.target - runs : null,
          },
          situation,
        );
        const outcomes = table.legalOutcomes.map((o) => ({
          value: o.value,
          weight: callWeight(
            o.value,
            situationWeight(
              o.value,
              adjustedWeight(o.value, o.weight, batterRating, bowlerRating, model),
              situational,
              situation,
            ),
            calledIntent,
            intents,
          ),
        }));
        let key = pick(rng, outcomes);
        if (key === 'wicket' && freeHit) key = 'bat_0'; // no run outs on a free hit are modelled
        freeHit = false;
        if (key === 'wicket') {
          const how = pick(rng, table.dismissals);
          const credited = BOWLER_KINDS.has(how);
          ev.wicket = { kind: how, playerOut: striker, bowlerCredited: credited };
          line.out = { kind: how, bowler };
          wickets++;
          if (credited) b.wickets++;
          fallOfWickets.push({ wicket: wickets, runs, legalBalls: legal, playerOut: striker });
          if (wickets < spec.maxWickets) striker = comeIn();
        } else {
          const [what, n] = key.split('_') as [string, string];
          const r = Number(n);
          runs += r;
          if (what === 'bat') {
            ev.batRuns = r;
            line.runs += r;
            b.runs += r;
            if (r === 4) line.fours++;
            if (r === 6) line.sixes++;
          } else if (what === 'byes') {
            ev.extras.byes = r;
            extras.byes += r;
          } else {
            ev.extras.legbyes = r;
            extras.legbyes += r;
          }
          if (r % 2 === 1) swap();
        }
      }
      events.push(ev);
    }
    swap();
  }
  return {
    result: {
      franchiseId: bat.sheet.franchiseId,
      runs,
      wickets,
      legalBalls: legal,
      extras,
      batting,
      bowling: [...bowling.values()],
      fallOfWickets,
    },
    events,
  };
}

/**
 * Super Overs (README "Super Over"): the side that batted second bats first (in a repeat, the side
 * that batted second in the previous Super Over); 3 batters and 1 bowler each; a batter dismissed in
 * a Super Over cannot bat in a later one, and a bowler cannot bowl two in a row. Repeated until
 * there is a winner.
 */
function superOvers(
  rng: SeededRandom,
  firstToBat: Side,
  other: Side,
  tables: ReturnType<typeof phaseTables>,
  rates: BaseRates,
  model: RatingModel,
  situation: SituationModel,
): { overs: SuperOverResult[]; winner: number } {
  const out = new Map<Side, Set<number>>([
    [firstToBat, new Set()],
    [other, new Set()],
  ]);
  const lastBowler = new Map<Side, number>();
  const overs: SuperOverResult[] = [];
  let [a, b] = [firstToBat, other];
  for (let n = 0; n < 1000; n++) {
    const picks = (bat: Side, field: Side) => {
      const batters = xiOf(bat)
        .filter((id) => !out.get(bat)?.has(id))
        .sort((x, y) => (bat.players.get(y)?.bat ?? 0) - (bat.players.get(x)?.bat ?? 0) || x - y)
        .slice(0, 3);
      const bowler = [...field.bowlers]
        .filter((id) => id !== lastBowler.get(field))
        .sort(
          (x, y) => (field.players.get(y)?.bowl ?? 0) - (field.players.get(x)?.bowl ?? 0) || x - y,
        )[0];
      if (batters.length < 2 || bowler === undefined)
        throw new Error('no Super Over side can be named'); // cannot happen within 1000 Super Overs of 11 players
      return { batters, bowler };
    };
    const pa = picks(a, b);
    const one = playInnings(
      rng,
      { inningsNo: 1, overs: 1, maxWickets: Math.min(2, pa.batters.length - 1), superOver: pa },
      a,
      b,
      tables,
      rates,
      model,
      situation,
      INTENT_CALLS,
    );
    const pb = picks(b, a);
    const two = playInnings(
      rng,
      {
        inningsNo: 2,
        overs: 1,
        maxWickets: Math.min(2, pb.batters.length - 1),
        target: one.result.runs + 1,
        superOver: pb,
      },
      b,
      a,
      tables,
      rates,
      model,
      situation,
      INTENT_CALLS,
    );
    for (const [side, inn] of [
      [a, one.result],
      [b, two.result],
    ] as const)
      for (const l of inn.batting) if (l.out) out.get(side)?.add(l.playerId);
    lastBowler.set(b, pa.bowler);
    lastBowler.set(a, pb.bowler);
    overs.push({ innings: [one.result, two.result], events: [...one.events, ...two.events] });
    if (two.result.runs !== one.result.runs)
      return { overs, winner: (two.result.runs > one.result.runs ? b : a).sheet.franchiseId };
    [a, b] = [b, a];
  }
  throw new Error('no winner after 1000 Super Overs');
}

/**
 * The called intents' strength (P4-05; docs/adr/0045; approved by the owner): ATTACK and DEFEND move the batting side's
 * intent this far on the game-situation scale (per mille), on top of the situation itself.
 */
export const INTENT_CALLS: IntentModel = Object.freeze({ boundary: 200, wicket: 450, dot: 100 });

/** A fair ball's weight under a called intent (none: unchanged). */
function callWeight(key: string, w: number, called: BattingIntent | undefined, m: IntentModel) {
  if (!called || called === 'NORMAL' || w === 0) return w;
  const sign = called === 'ATTACK' ? 1 : -1;
  const by =
    key === 'bat_4' || key === 'bat_6'
      ? m.boundary
      : key === 'wicket'
        ? m.wicket
        : key === 'bat_0'
          ? -m.dot
          : 0;
  return by === 0 ? w : Math.max(1, Math.floor((w * Math.max(100, 1000 + sign * by)) / 1000));
}

/** The match stopped at a call window: the state the owners decide from (P4-05). */
export interface MatchSnapshot {
  seed: number;
  toss: { winner: number; choseTo: 'BAT' | 'BOWL' };
  /** The over about to be bowled; innings 2 over 0 is the innings break. */
  at: { innings: 1 | 2; over: number };
  batting: number;
  fielding: number;
  /** The first innings, then the second so far (or the first so far). */
  innings: InningsResult[];
  /** Every ball so far. */
  events: BallEvent[];
  target: number | null;
  /** The two batters at the crease (none before an innings starts), striker first. */
  atCrease: number[];
  /** Who comes in next, in order. */
  toCome: number[];
  lastBowler: number | null;
  /** The fielding side's bowlers: overs bowled and whether they may bowl this over. */
  bowlers: Array<{ playerId: number; overs: number; allowed: boolean }>;
  /** The bowler the AI would choose. */
  aiBowler: number;
  /** Each side's Impact Player: the swap made, or the substitutes and the XI players who may go. */
  impact: Array<{
    franchiseId: number;
    used: ImpactSwap | null;
    substitutes: number[];
    replaceable: number[];
  }>;
}

const before = (a: { innings: number; over: number }, b: { innings: number; over: number }) =>
  a.innings < b.innings || (a.innings === b.innings && a.over < b.over);

/**
 * Plays the match up to the first call window at or after `at` (the start of an over, or the
 * innings break) and returns the state there; or the finished match if it ends first. Replaying
 * with more calls changes nothing before the first new call (P4-05).
 */
export function simulateUntil(
  input: MatchInput,
  at: { innings: 1 | 2; over: number },
): { paused: MatchSnapshot } | { finished: MatchResult } {
  return run(input, at);
}

/** Plays one match. The same input and seed always give the same match. */
export function simulateMatch(input: MatchInput): MatchResult {
  const r = run(input, null);
  if (!('finished' in r)) throw new Error('unreachable: no pause was asked for');
  return r.finished;
}

function run(
  {
    seed,
    home,
    away,
    rates,
    model = APPROVED_MODEL,
    situation = GAME_SITUATION,
    calls = [],
    intents = INTENT_CALLS,
  }: MatchInput,
  pauseAt: { innings: 1 | 2; over: number } | null,
): { paused: MatchSnapshot } | { finished: MatchResult } {
  checkSheet(home);
  checkSheet(away);
  if (home.franchiseId === away.franchiseId)
    throw new RangeError('a match needs two different franchises');
  const homeIds = new Set(
    [...home.battingOrder, ...(home.substitutes ?? [])].map((p) => p.playerId),
  );
  if ([...away.battingOrder, ...(away.substitutes ?? [])].some((p) => homeIds.has(p.playerId)))
    throw new RangeError('a player cannot play for both sides');
  for (const c of calls) {
    if (![home.franchiseId, away.franchiseId].includes(c.franchiseId))
      throw new RangeError(`a call for franchise ${c.franchiseId}, who is not playing`);
    if (
      !Number.isInteger(c.over) ||
      c.over < 0 ||
      c.over >= OVERS ||
      (c.innings !== 1 && c.innings !== 2)
    )
      throw new RangeError('a call is for an over from 1 to 20 of innings 1 or 2');
  }
  const callFor = (innings: 1 | 2, over: number, franchiseId: number) =>
    calls.find((c) => c.innings === innings && c.over === over && c.franchiseId === franchiseId);
  const tables = phaseTables(rates);
  const rng = seededRandom(seed);
  const tossWinner = rng.nextInt(2) === 0 ? home : away;
  const choseTo = rng.nextInt(2) === 0 ? 'BAT' : 'BOWL';
  const tossLoser = tossWinner === home ? away : home;
  const [firstSheet, secondSheet] =
    choseTo === 'BAT' ? [tossWinner, tossLoser] : [tossLoser, tossWinner];
  const first = sideOf(firstSheet);
  const second = sideOf(secondSheet);
  const toss = { winner: tossWinner.franchiseId, choseTo } as const;
  const planned = (side: Side, innings: 1 | 2, over: number, isBreak: boolean) => {
    if (side.swapped) return null;
    const call = callFor(innings, over, side.sheet.franchiseId)?.impact;
    if (call && call !== 'HOLD') return call;
    const p = side.sheet.impact;
    if (!p || typeof p !== 'object') return null;
    if (p.at === 'INNINGS_BREAK') return isBreak ? p : null;
    return p.at.innings === innings && p.at.over === over ? p : null;
  };
  /** Planned and called swaps for both sides before an over; a swap the rules refuse is an error. */
  const hook =
    (innings: 1 | 2, batSide: Side, fieldSide: Side) =>
    (
      over: number,
      st: {
        atCrease: number[];
        batted: Set<number>;
        oversBy: Map<number, number>;
        last: number | undefined;
      },
    ) => {
      for (const [side, fielding] of [
        [batSide, false],
        [fieldSide, true],
      ] as const) {
        const p = planned(side, innings, over, innings === 2 && over === 0);
        if (!p) continue;
        const why = trySwap(
          side,
          p.in,
          p.out,
          { innings, over },
          {
            atCrease: fielding ? [] : st.atCrease,
            batted: fielding ? new Set() : st.batted,
            fielding: fielding
              ? { oversBy: st.oversBy, oversLeft: OVERS - over, last: st.last }
              : null,
          },
        );
        if (why) throw new RangeError(`franchise ${side.sheet.franchiseId}'s Impact swap: ${why}`);
      }
    };
  const control = (innings: 1 | 2, batSide: Side, fieldSide: Side) => ({
    intent: (over: number) => callFor(innings, over, batSide.sheet.franchiseId)?.intent,
    bowler: (over: number) => callFor(innings, over, fieldSide.sheet.franchiseId)?.bowler,
    pause: (over: number) =>
      pauseAt !== null && !before({ innings, over }, pauseAt) && !(innings === 2 && over === 0),
  });
  const snapshot = (
    innings: 1 | 2,
    over: number,
    batSide: Side,
    fieldSide: Side,
    done: InningsResult[],
    st: Paused['at'] | null,
    target: number | null,
  ): MatchSnapshot => {
    const oversBy = st?.oversBy ?? new Map<number, number>();
    const last = st?.last;
    const oversLeft = st?.oversLeft ?? OVERS;
    const batted = st?.batted ?? new Set<number>();
    return {
      seed,
      toss,
      at: { innings, over },
      batting: batSide.sheet.franchiseId,
      fielding: fieldSide.sheet.franchiseId,
      innings: st ? [...done, st.innings] : done,
      events: [...(done.length ? firstEvents : []), ...(st?.events ?? [])],
      target,
      atCrease: st?.atCrease ?? [],
      toCome: batSide.order.filter((id) => !batted.has(id)),
      lastBowler: last ?? null,
      bowlers: [...fieldSide.bowlers]
        .sort((a, b) => a - b)
        .map((id) => ({
          playerId: id,
          overs: oversBy.get(id) ?? 0,
          allowed: bowlerProblem(fieldSide, oversBy, last, oversLeft, id) === null,
        })),
      aiBowler: chooseBowler(fieldSide, oversBy, last, oversLeft),
      impact: [first, second].map((side) => ({
        franchiseId: side.sheet.franchiseId,
        used: side.swapped,
        substitutes: side.swapped ? [] : (side.sheet.substitutes ?? []).map((p) => p.playerId),
        replaceable: side.swapped
          ? []
          : xiOf(side).filter((id) => side !== batSide || !(st?.atCrease ?? []).includes(id)),
      })),
    };
  };
  let firstEvents: BallEvent[] = [];
  let one: ReturnType<typeof playInnings>;
  try {
    one = playInnings(
      rng,
      { inningsNo: 1, overs: OVERS, maxWickets: 10 },
      first,
      second,
      tables,
      rates,
      model,
      situation,
      intents,
      control(1, first, second),
      hook(1, first, second),
    );
  } catch (e) {
    if (e instanceof Paused)
      return { paused: snapshot(1, OVERS - e.at.oversLeft, first, second, [], e.at, null) };
    throw e;
  }
  firstEvents = one.events;
  const target = one.result.runs + 1;
  // The innings break: a call window (P4-05), then AI cover swaps for a side with no call or plan.
  if (pauseAt !== null && !before({ innings: 2, over: 0 }, pauseAt))
    return { paused: snapshot(2, 0, second, first, [one.result], null, target) };
  const battedFirst = new Set(one.result.batting.map((l) => l.playerId));
  const breakCall = (side: Side) => callFor(2, 0, side.sheet.franchiseId)?.impact !== undefined;
  if (!breakCall(first)) autoSwap(first, 'BOWL', battedFirst);
  if (!breakCall(second)) autoSwap(second, 'BAT', new Set());
  let two: ReturnType<typeof playInnings>;
  try {
    two = playInnings(
      rng,
      { inningsNo: 2, overs: OVERS, maxWickets: 10, target },
      second,
      first,
      tables,
      rates,
      model,
      situation,
      intents,
      control(2, second, first),
      hook(2, second, first),
    );
  } catch (e) {
    if (e instanceof Paused)
      return {
        paused: snapshot(2, OVERS - e.at.oversLeft, second, first, [one.result], e.at, target),
      };
    throw e;
  }
  const [r1, r2] = [one.result, two.result];
  let result: Result;
  let overs: SuperOverResult[] = [];
  if (r2.runs > r1.runs)
    result = { kind: 'WIN', winner: second.sheet.franchiseId, byWickets: 10 - r2.wickets };
  else if (r2.runs < r1.runs)
    result = { kind: 'WIN', winner: first.sheet.franchiseId, byRuns: r1.runs - r2.runs };
  else {
    const so = superOvers(rng, second, first, tables, rates, model, situation);
    overs = so.overs;
    result = { kind: 'TIE', winner: so.winner, superOverWinner: so.winner };
  }
  return {
    finished: {
      seed,
      toss,
      innings: [r1, r2],
      events: [...one.events, ...two.events],
      impact: [first.swapped, second.swapped].filter((s): s is ImpactSwap => s !== null),
      superOvers: overs,
      result,
    },
  };
}
