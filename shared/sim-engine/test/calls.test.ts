// Owners' calls and call windows (ROADMAP P4-05; docs/adr/0045): intent, the bowler and the Impact
// swap before an over; the match stops at a window and replays the same with more calls. Real
// players (players.csv) at the approved role values.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type MatchResult,
  type MatchSnapshot,
  type OverCall,
  scorecardProblems,
  simulateMatch,
  simulateUntil,
} from '../src/index';
import { RATES } from './real-data';
import { sides } from './real-sides';

const seedArb = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const input = (seed: number, calls: OverCall[] = []) => {
  const [home, away] = sides(seed);
  return { seed, home, away, rates: RATES, calls };
};
const until = (seed: number, at: { innings: 1 | 2; over: number }, calls: OverCall[] = []) =>
  simulateUntil(input(seed, calls), at);
const paused = (r: ReturnType<typeof until>): MatchSnapshot => {
  if (!('paused' in r)) throw new Error('expected a call window');
  return r.paused;
};
const before = (e: { innings: number; over: number }, at: { innings: number; over: number }) =>
  e.innings < at.innings || (e.innings === at.innings && e.over < at.over);

describe('call windows', () => {
  it('a window shows the match so far: the same balls as the whole match up to there', () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.integer({ min: 1, max: 2 }),
        fc.integer({ min: 0, max: 19 }),
        (seed, inn, over) => {
          const full = simulateMatch(input(seed));
          const r = until(seed, { innings: inn as 1 | 2, over });
          if ('finished' in r) {
            // The match ended before that over (a chase won early, or all out).
            expect(JSON.stringify(r.finished)).toBe(JSON.stringify(full));
            return;
          }
          const s = r.paused;
          expect(before(s.at, { innings: inn, over })).toBe(false);
          expect(JSON.stringify(s.events)).toBe(
            JSON.stringify(full.events.filter((e) => before(e, s.at))),
          );
          expect(s.bowlers.some((b) => b.playerId === s.aiBowler && b.allowed)).toBe(true);
          if (s.at.over > 0) expect(s.atCrease).toHaveLength(2);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('the innings break is a window; a call there changes nothing before it', () => {
    const s = paused(until(3, { innings: 2, over: 0 }));
    expect(s.at).toEqual({ innings: 2, over: 0 });
    expect(s.innings).toHaveLength(1);
    expect(s.target).toBe((s.innings[0]?.runs ?? 0) + 1);
    expect(s.events.every((e) => e.innings === 1)).toBe(true);
  });
});

describe('calls', () => {
  it('a call changes nothing before its over, and every match with calls keeps the laws', () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.integer({ min: 0, max: 19 }),
        fc.constantFrom('ATTACK', 'DEFEND'),
        (seed, over, intent) => {
          const s0 = until(seed, { innings: 1, over });
          if (!('paused' in s0)) return;
          const s = s0.paused;
          if (s.at.innings !== 1) return; // all out before that over
          const call: OverCall = {
            innings: 1,
            over: s.at.over,
            franchiseId: s.batting,
            intent: intent as 'ATTACK',
          };
          const allowed = s.bowlers.filter((b) => b.allowed).map((b) => b.playerId);
          const bowler = allowed[allowed.length - 1] as number;
          const bowl: OverCall = { innings: 1, over: s.at.over, franchiseId: s.fielding, bowler };
          const plain = simulateMatch(input(seed));
          const called = simulateMatch(input(seed, [call, bowl]));
          expect(scorecardProblems(called)).toEqual([]);
          const prefix = (m: MatchResult) => m.events.filter((e) => before(e, s.at));
          expect(JSON.stringify(prefix(called))).toBe(JSON.stringify(prefix(plain)));
          expect(called.events.find((e) => e.innings === 1 && e.over === s.at.over)?.bowler).toBe(
            bowler,
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  it('refuses a bowler who bowled the last over or is not a bowler', () => {
    const s = paused(until(5, { innings: 1, over: 3 }));
    const last = s.lastBowler as number;
    expect(() =>
      simulateMatch(input(5, [{ innings: 1, over: 3, franchiseId: s.fielding, bowler: last }])),
    ).toThrow(/bowled the last over/);
    const batter = s.atCrease[0] as number;
    expect(() =>
      simulateMatch(input(5, [{ innings: 1, over: 3, franchiseId: s.fielding, bowler: batter }])),
    ).toThrow(/not one of the side's bowlers/);
  });

  it('HOLD at the innings break keeps the AI from swapping; a called swap at an over end is made', () => {
    const plain = simulateMatch(input(7));
    expect(plain.impact).toHaveLength(2);
    const s = paused(until(7, { innings: 2, over: 0 }));
    const held = simulateMatch(
      input(7, [
        { innings: 2, over: 0, franchiseId: s.batting, impact: 'HOLD' },
        { innings: 2, over: 0, franchiseId: s.fielding, impact: 'HOLD' },
      ]),
    );
    expect(held.impact).toEqual([]);
    const w = paused(
      until(7, { innings: 2, over: 5 }, [
        { innings: 2, over: 0, franchiseId: s.batting, impact: 'HOLD' },
        { innings: 2, over: 0, franchiseId: s.fielding, impact: 'HOLD' },
      ]),
    );
    const side = w.impact.find((x) => x.franchiseId === w.fielding);
    const out = side?.replaceable.find((id) => id !== w.lastBowler) as number;
    const sub = side?.substitutes.find((id) => id) as number;
    const m = simulateMatch(
      input(7, [
        { innings: 2, over: 0, franchiseId: s.batting, impact: 'HOLD' },
        { innings: 2, over: 0, franchiseId: s.fielding, impact: 'HOLD' },
        { innings: 2, over: w.at.over, franchiseId: w.fielding, impact: { in: sub, out } },
      ]),
    );
    expect(scorecardProblems(m)).toEqual([]);
    expect(m.impact).toEqual([
      { franchiseId: w.fielding, in: sub, out, innings: 2, over: w.at.over },
    ]);
  });

  it('attacking scores faster and loses wickets faster than the situation alone; defending the opposite', () => {
    const N = 400;
    const per = (intent?: 'ATTACK' | 'DEFEND') => {
      let runs = 0;
      let wickets = 0;
      let balls = 0;
      for (let seed = 1; seed <= N; seed++) {
        const s = paused(until(seed, { innings: 1, over: 0 }));
        const calls: OverCall[] = intent
          ? Array.from({ length: 20 }, (_, over) => ({
              innings: 1,
              over,
              franchiseId: s.batting,
              intent,
            }))
          : [];
        const m = simulateMatch(input(seed, calls));
        runs += m.innings[0].runs;
        wickets += m.innings[0].wickets;
        balls += m.innings[0].legalBalls;
      }
      return { rpo: (6 * runs) / balls, wpo: (6 * wickets) / balls };
    };
    const [normal, attack, defend] = [per(), per('ATTACK'), per('DEFEND')];
    expect(attack.rpo).toBeGreaterThan(normal.rpo);
    expect(attack.wpo).toBeGreaterThan(normal.wpo);
    expect(defend.rpo).toBeLessThan(normal.rpo);
    expect(defend.wpo).toBeLessThan(normal.wpo);
  });

  it('refuses calls for a franchise not playing or an over out of range', () => {
    expect(() =>
      simulateMatch(input(1, [{ innings: 1, over: 0, franchiseId: 9, intent: 'ATTACK' }])),
    ).toThrow();
    expect(() =>
      simulateMatch(input(1, [{ innings: 1, over: 20, franchiseId: 1, intent: 'ATTACK' }])),
    ).toThrow();
  });
});
