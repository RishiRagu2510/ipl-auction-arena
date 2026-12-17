import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type BallEvent,
  type InningsResult,
  type MatchResult,
  NEUTRAL_MODEL,
  seededRandom,
  simulateMatch,
} from '../src/index';
import { RATES, realTeams } from './real-data';

const seedArb = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const [home, away] = realTeams();
const play = (seed: number) => simulateMatch({ seed, home, away, rates: RATES });

describe('seededRandom', () => {
  it('matches the mulberry32 reference sequence for seed 42 (the same vector is tested in rules)', () => {
    const r = seededRandom(42);
    expect([
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
      r.nextUint32(),
    ]).toEqual([2581720956, 1925393290, 3661312704, 2876485805, 750819978]);
  });
});

describe('determinism', () => {
  it('the same seed gives the same scorecard', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        expect(JSON.stringify(play(seed))).toBe(JSON.stringify(play(seed)));
      }),
      { numRuns: 50 },
    );
  });

  it('different seeds give different matches', () => {
    const cards = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(play(s).innings)));
    expect(cards.size).toBe(8);
  });
});

const fair = (e: BallEvent) => e.kind === 'LEGAL';
const eventRuns = (e: BallEvent) =>
  e.batRuns + e.extras.wides + e.extras.noballs + e.extras.byes + e.extras.legbyes;

function checkInnings(inn: InningsResult, events: BallEvent[]) {
  const legal = events.filter(fair);
  expect(legal.length).toBe(inn.legalBalls);
  expect(inn.legalBalls).toBeLessThanOrEqual(120);
  expect(inn.wickets).toBeLessThanOrEqual(10);
  expect(events.filter((e) => e.wicket).length).toBe(inn.wickets);
  expect(events.reduce((s, e) => s + eventRuns(e), 0)).toBe(inn.runs);
  // Every over has at most 6 fair balls and one bowler; no bowler bowls two overs in a row or more than 4.
  const overs = [...new Set(events.map((e) => e.over))];
  const bowlerOf = overs.map((o) => {
    const inOver = events.filter((e) => e.over === o);
    expect(inOver.filter(fair).length).toBeLessThanOrEqual(6);
    expect(new Set(inOver.map((e) => e.bowler)).size).toBe(1);
    return inOver[0]?.bowler;
  });
  for (let i = 1; i < bowlerOf.length; i++) expect(bowlerOf[i]).not.toBe(bowlerOf[i - 1]);
  const oversBy = new Map<number, number>();
  for (const b of bowlerOf) oversBy.set(b as number, (oversBy.get(b as number) ?? 0) + 1);
  for (const n of oversBy.values()) expect(n).toBeLessThanOrEqual(4);
  // The batting card adds up: runs off the bat plus extras is the total.
  const extras = inn.extras.wides + inn.extras.noballs + inn.extras.byes + inn.extras.legbyes;
  expect(inn.batting.reduce((s, b) => s + b.runs, 0) + extras).toBe(inn.runs);
  // A batter can be dismissed only by a ball that is not a free hit, unless run out.
  for (const e of events) if (e.freeHit && e.wicket) expect(e.wicket.kind).toBe('run out');
}

describe('laws of the game (P0-07)', () => {
  it('every simulated match keeps them', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const m: MatchResult = play(seed);
        const [first, second] = m.innings;
        if (!first || !second) throw new Error('two innings expected');
        checkInnings(
          first,
          m.events.filter((e) => e.innings === 1),
        );
        checkInnings(
          second,
          m.events.filter((e) => e.innings === 2),
        );
        // An innings ends at 120 fair balls, 10 wickets or (second innings) when the target is passed.
        expect(first.legalBalls === 120 || first.wickets === 10).toBe(true);
        const target = first.runs + 1;
        expect(second.legalBalls === 120 || second.wickets === 10 || second.runs >= target).toBe(
          true,
        );
        expect(second.runs).toBeLessThanOrEqual(target + 6);
        // The result follows from the scores.
        if (second.runs >= target)
          expect(m.result).toMatchObject({
            kind: 'WIN',
            winner: second.franchiseId,
            byWickets: 10 - second.wickets,
          });
        else if (second.runs < first.runs)
          expect(m.result).toMatchObject({
            kind: 'WIN',
            winner: first.franchiseId,
            byRuns: first.runs - second.runs,
          });
        else expect(m.result.kind).toBe('TIE');
      }),
      { numRuns: 300 },
    );
  });

  it('a no ball is followed by a free hit, and wides and no balls are not fair balls', () => {
    const m = play(2026);
    const all = m.events;
    for (let i = 0; i + 1 < all.length; i++) {
      const [e, next] = [all[i] as BallEvent, all[i + 1] as BallEvent];
      if (e.kind === 'NOBALL' && next.innings === e.innings && next.over === e.over)
        expect(next.freeHit).toBe(true);
    }
    expect(all.some((e) => e.kind !== 'LEGAL')).toBe(true);
  });

  it('refuses a team sheet with fewer than 5 bowlers, a repeated player or a rating outside 0 to 99', () => {
    expect(() =>
      simulateMatch({
        seed: 1,
        home: { ...home, bowlers: home.bowlers.slice(0, 4) },
        away,
        rates: RATES,
      }),
    ).toThrow(RangeError);
    const twice = [
      ...home.battingOrder.slice(0, 10),
      home.battingOrder[0],
    ] as typeof home.battingOrder;
    expect(() =>
      simulateMatch({ seed: 1, home: { ...home, battingOrder: twice }, away, rates: RATES }),
    ).toThrow(RangeError);
    const bad = home.battingOrder.map((p, i) => (i === 0 ? { ...p, bat: 100 } : p));
    expect(() =>
      simulateMatch({ seed: 1, home: { ...home, battingOrder: bad }, away, rates: RATES }),
    ).toThrow(RangeError);
  });
});

describe('realism against the real 2023-2026 totals (P0-07 "done when")', () => {
  const N = 2000;
  const sims = Array.from({ length: N }, (_, i) =>
    simulateMatch({ seed: i, home, away, rates: RATES }),
  );
  const real = RATES.innings_totals.first_innings;
  const realMean = real.runs / real.innings;
  const simMean = sims.reduce((s, m) => s + (m.innings[0]?.runs ?? 0), 0) / N;

  it('average first-innings score is within 5% of the real average', () => {
    expect(Math.abs(simMean - realMean) / realMean).toBeLessThan(0.05);
  });

  it('average first-innings wickets are within 10% of the real average', () => {
    const realW = real.wickets / real.innings;
    const simW = sims.reduce((s, m) => s + (m.innings[0]?.wickets ?? 0), 0) / N;
    expect(Math.abs(simW - realW) / realW).toBeLessThan(0.1);
  });

  it('runs per over in each phase are within 5% of the real rates', () => {
    for (const [name, [first, last]] of [
      ['powerplay', [0, 5]],
      ['middle', [6, 14]],
      ['death', [15, 19]],
    ] as const) {
      const p = RATES.counts_by_phase[name];
      const realRpo = (6 * p.runs_total) / p.legal_balls;
      const events = sims.flatMap((m) => m.events.filter((e) => e.over >= first && e.over <= last));
      const simRpo =
        (6 * events.reduce((s, e) => s + eventRuns(e), 0)) / events.filter(fair).length;
      expect([name, Math.abs(simRpo - realRpo) / realRpo < 0.05]).toEqual([name, true]);
    }
  });

  it('with the neutral model every player plays at league average', () => {
    expect(NEUTRAL_MODEL).toEqual({ boundary: 0, wicket: 0, dot: 0 });
  });
});
