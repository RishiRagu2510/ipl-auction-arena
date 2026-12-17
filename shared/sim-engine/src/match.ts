// Seeded ball-by-ball T20 simulation, v0 (ROADMAP P0-07; docs/adr/0008).
// 20 overs, powerplay 1-6, at most 4 overs per bowler, no bowler twice in a row, wides, no balls
// with a free hit, byes and leg byes. Impact Player and the Super Over are stubs until P4-02.
import { APPROVED_MODEL, adjustedWeight, type RatingModel } from './model';
import { type SeededRandom, seededRandom } from './random';
import { type BaseRates, type PhaseTable, phaseOfOver, phaseTables, type Weighted } from './rates';

export interface Player {
  playerId: number;
  /** 0 to 99; 50 is league average. */
  bat: number;
  bowl: number;
}

export interface TeamSheet {
  franchiseId: number;
  /** The XI in batting order. */
  battingOrder: Player[];
  /** Player ids from the XI who may bowl; at least 5, so 20 overs can always be bowled. */
  bowlers: number[];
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
  batting: BattingLine[];
  bowling: BowlingLine[];
  fallOfWickets: Array<{ wicket: number; runs: number; legalBalls: number; playerOut: number }>;
}

export type Result =
  | { kind: 'WIN'; winner: number; byRuns?: number; byWickets?: number }
  | { kind: 'TIE'; superOverWinner: number; superOver: 'STUB' };

export interface MatchResult {
  seed: number;
  toss: { winner: number; choseTo: 'BAT' | 'BOWL' };
  innings: [InningsResult, InningsResult];
  events: BallEvent[];
  result: Result;
}

export interface MatchInput {
  seed: number;
  home: TeamSheet;
  away: TeamSheet;
  rates: BaseRates;
  model?: RatingModel;
}

const OVERS = 20;
const BALLS_PER_OVER = 6;
const MAX_OVERS_PER_BOWLER = 4;
const MIN_BOWLERS = 5;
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

function checkSheet(t: TeamSheet): void {
  const ids = t.battingOrder.map((p) => p.playerId);
  if (ids.length !== 11 || new Set(ids).size !== 11)
    throw new RangeError('a team sheet needs 11 different players');
  for (const p of t.battingOrder) {
    if (!isRating(p.bat) || !isRating(p.bowl))
      throw new RangeError(`player ${p.playerId}: ratings must be 0 to 99`);
  }
  if (new Set(t.bowlers).size !== t.bowlers.length || t.bowlers.length < MIN_BOWLERS) {
    throw new RangeError(`a team sheet needs at least ${MIN_BOWLERS} different bowlers`);
  }
  if (t.bowlers.some((id) => !ids.includes(id)))
    throw new RangeError('every bowler must be in the XI');
}

/** Can `n` more overs be bowled with these caps, the first not by `last`? (Most-overs-left first is optimal.) */
function feasible(caps: Map<number, number>, n: number, last: number): boolean {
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

/** v0 captain: the best bowler by rating who is allowed and keeps the remaining overs possible. */
function chooseBowler(
  field: TeamSheet,
  oversBy: Map<number, number>,
  last: number | undefined,
  oversLeft: number,
): number {
  const rating = new Map(field.battingOrder.map((p) => [p.playerId, p.bowl]));
  const caps = new Map(
    field.bowlers.map((id) => [id, MAX_OVERS_PER_BOWLER - (oversBy.get(id) ?? 0)]),
  );
  const candidates = field.bowlers
    .filter((id) => id !== last && (caps.get(id) ?? 0) > 0)
    .sort((a, b) => (rating.get(b) ?? 0) - (rating.get(a) ?? 0) || a - b);
  for (const id of candidates) {
    const after = new Map(caps).set(id, (caps.get(id) ?? 0) - 1);
    if (feasible(after, oversLeft - 1, id)) return id;
  }
  throw new Error('no bowler can bowl this over'); // cannot happen with 5 or more bowlers
}

function playInnings(
  rng: SeededRandom,
  inningsNo: 1 | 2,
  bat: TeamSheet,
  field: TeamSheet,
  tables: ReturnType<typeof phaseTables>,
  rates: BaseRates,
  model: RatingModel,
  target?: number,
): { result: InningsResult; events: BallEvent[] } {
  const order = bat.battingOrder;
  const fielders = new Map(field.battingOrder.map((p) => [p.playerId, p]));
  const batting: BattingLine[] = [];
  const lineOf = new Map<number, BattingLine>();
  const comeIn = (i: number): number => {
    const p = order[i] as Player;
    const line: BattingLine = { playerId: p.playerId, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batting.push(line);
    lineOf.set(p.playerId, line);
    return p.playerId;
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
  let striker = comeIn(0);
  let nonStriker = comeIn(1);
  let nextIn = 2;
  let runs = 0;
  let wickets = 0;
  let legal = 0;
  let freeHit = false;
  let last: number | undefined;
  const oversBy = new Map<number, number>();
  const batRating = new Map(order.map((p) => [p.playerId, p.bat]));
  const done = () => wickets === 10 || (target !== undefined && runs >= target);
  const swap = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

  for (let over = 0; over < OVERS && !done(); over++) {
    const bowler = chooseBowler(field, oversBy, last, OVERS - over);
    oversBy.set(bowler, (oversBy.get(bowler) ?? 0) + 1);
    last = bowler;
    const table: PhaseTable = tables[phaseOfOver(over, rates)];
    const b = bowlLine(bowler);
    let fairInOver = 0;
    while (fairInOver < BALLS_PER_OVER && !done()) {
      const kind = pick(rng, table.deliveryKind);
      const ev: BallEvent = {
        innings: inningsNo,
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
        const bowlerRating = fielders.get(bowler)?.bowl ?? 50;
        const batterRating = batRating.get(striker) ?? 50;
        const outcomes = table.legalOutcomes.map((o) => ({
          value: o.value,
          weight: adjustedWeight(o.value, o.weight, batterRating, bowlerRating, model),
        }));
        let key = pick(rng, outcomes);
        if (key === 'wicket' && freeHit) key = 'bat_0'; // v0: no run outs on a free hit
        freeHit = false;
        if (key === 'wicket') {
          const how = pick(rng, table.dismissals);
          const credited = BOWLER_KINDS.has(how);
          ev.wicket = { kind: how, playerOut: striker, bowlerCredited: credited };
          line.out = { kind: how, bowler };
          wickets++;
          if (credited) b.wickets++;
          fallOfWickets.push({ wicket: wickets, runs, legalBalls: legal, playerOut: striker });
          if (wickets < 10) striker = comeIn(nextIn++);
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
      franchiseId: bat.franchiseId,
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

/** Plays one match. The same input and seed always give the same match. */
export function simulateMatch({
  seed,
  home,
  away,
  rates,
  model = APPROVED_MODEL,
}: MatchInput): MatchResult {
  checkSheet(home);
  checkSheet(away);
  if (home.franchiseId === away.franchiseId)
    throw new RangeError('a match needs two different franchises');
  const homeIds = new Set(home.battingOrder.map((p) => p.playerId));
  if (away.battingOrder.some((p) => homeIds.has(p.playerId)))
    throw new RangeError('a player cannot play for both sides');
  const tables = phaseTables(rates);
  const rng = seededRandom(seed);
  const tossWinner = rng.nextInt(2) === 0 ? home : away;
  const choseTo = rng.nextInt(2) === 0 ? 'BAT' : 'BOWL';
  const tossLoser = tossWinner === home ? away : home;
  const [first, second] = choseTo === 'BAT' ? [tossWinner, tossLoser] : [tossLoser, tossWinner];
  const one = playInnings(rng, 1, first, second, tables, rates, model);
  const two = playInnings(rng, 2, second, first, tables, rates, model, one.result.runs + 1);
  const [r1, r2] = [one.result, two.result];
  let result: Result;
  if (r2.runs > r1.runs)
    result = { kind: 'WIN', winner: second.franchiseId, byWickets: 10 - r2.wickets };
  else if (r2.runs < r1.runs)
    result = { kind: 'WIN', winner: first.franchiseId, byRuns: r1.runs - r2.runs };
  else
    result = {
      kind: 'TIE',
      superOverWinner: rng.nextInt(2) === 0 ? first.franchiseId : second.franchiseId,
      superOver: 'STUB',
    };
  return {
    seed,
    toss: { winner: tossWinner.franchiseId, choseTo },
    innings: [r1, r2],
    events: [...one.events, ...two.events],
    result,
  };
}
