// The Arena record (ROADMAP P5-01; docs/adr/0049): one match's figures, and records added up by
// season and career. Player ids are real (players.csv); the figures are ones a T20 match gives.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addStats,
  careerStats,
  emptyStats,
  headToHead,
  type MatchLine,
  matchStats,
} from '../src/index';
import { REAL_PLAYERS } from './real-players';

const id = (REAL_PLAYERS[0] as { playerId: number }).playerId;
const line = (over: Partial<MatchLine>): MatchLine => ({
  playerId: id,
  franchiseId: 3,
  batted: false,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  out: false,
  ballsBowled: 0,
  runsConceded: 0,
  wickets: 0,
  dots: 0,
  maidens: 0,
  ...over,
});

describe('matchStats', () => {
  it('a match in the XI counts even without batting or bowling', () => {
    expect(matchStats(id, 3, undefined)).toEqual({ ...emptyStats(id, 3), matches: 1 });
  });
  it('batting: innings, not out, 50s and 100s', () => {
    const fifty = matchStats(
      id,
      3,
      line({ batted: true, runs: 73, balls: 41, fours: 6, sixes: 4, out: false }),
    );
    expect(fifty).toMatchObject({
      batInnings: 1,
      notOuts: 1,
      runs: 73,
      highestScore: 73,
      highestNotOut: true,
      fifties: 1,
      hundreds: 0,
    });
    expect(
      matchStats(id, 3, line({ batted: true, runs: 104, balls: 58, out: true })),
    ).toMatchObject({ fifties: 0, hundreds: 1, notOuts: 0 });
    expect(matchStats(id, 3, line({ batted: true, runs: 49, out: true })).fifties).toBe(0);
  });
  it('bowling: innings, best figures, maidens, 4- and 5-wicket hauls; MVP points', () => {
    const s = matchStats(
      id,
      3,
      line({ ballsBowled: 24, runsConceded: 21, wickets: 4, dots: 11, maidens: 1 }),
    );
    expect(s).toMatchObject({
      bowlInnings: 1,
      bestWickets: 4,
      bestRuns: 21,
      fourWickets: 1,
      fiveWickets: 0,
      maidens: 1,
    });
    expect(s.mvpTenths).toBe(4 * 35 + 11 * 10);
    expect(
      matchStats(id, 3, line({ ballsBowled: 24, wickets: 5, runsConceded: 30 })).fiveWickets,
    ).toBe(1);
  });
});

describe('addStats and careerStats', () => {
  const statsArb = fc
    .record({
      batted: fc.boolean(),
      runs: fc.integer({ min: 0, max: 130 }),
      out: fc.boolean(),
      bowled: fc.boolean(),
      wickets: fc.integer({ min: 0, max: 6 }),
      conceded: fc.integer({ min: 0, max: 70 }),
    })
    .map((r) =>
      matchStats(
        id,
        3,
        line({
          batted: r.batted,
          runs: r.batted ? r.runs : 0,
          balls: r.batted ? Math.max(1, r.runs) : 0,
          out: r.batted && r.out,
          ballsBowled: r.bowled ? 24 : 0,
          wickets: r.bowled ? r.wickets : 0,
          runsConceded: r.bowled ? r.conceded : 0,
        }),
      ),
    );
  it('counts add up whatever the order; highest score and best bowling are the best single match', () => {
    fc.assert(
      fc.property(fc.array(statsArb, { minLength: 1, maxLength: 30 }), (ms) => {
        const total = careerStats(ms) as ReturnType<typeof matchStats>;
        const rev = careerStats([...ms].reverse()) as ReturnType<typeof matchStats>;
        for (const k of [
          'matches',
          'runs',
          'ballsFaced',
          'wickets',
          'runsConceded',
          'fifties',
          'hundreds',
          'mvpTenths',
        ] as const) {
          expect(total[k]).toBe(ms.reduce((t, m) => t + m[k], 0));
          expect(rev[k]).toBe(total[k]);
        }
        expect(total.highestScore).toBe(Math.max(...ms.map((m) => m.highestScore)));
        const bowled = ms.filter((m) => m.bowlInnings > 0);
        if (bowled.length) {
          const best = [...bowled].sort(
            (a, b) => b.bestWickets - a.bestWickets || a.bestRuns - b.bestRuns,
          )[0];
          expect([total.bestWickets, total.bestRuns]).toEqual([best?.bestWickets, best?.bestRuns]);
        } else expect([total.bestWickets, total.bestRuns]).toEqual([0, 0]);
        // A season added to a career equals the career of all matches (sums of seasons).
        const half = Math.floor(ms.length / 2);
        const bySeason = careerStats(
          [careerStats(ms.slice(0, half)), careerStats(ms.slice(half))].filter((x) => x !== null),
        );
        expect(bySeason?.runs).toBe(total.runs);
        expect([bySeason?.bestWickets, bySeason?.bestRuns, bySeason?.highestScore]).toEqual([
          total.bestWickets,
          total.bestRuns,
          total.highestScore,
        ]);
      }),
      { numRuns: 300 },
    );
  });
  it('an innings of 0 conceded wins best figures only with as many wickets', () => {
    const a = matchStats(id, 3, line({ ballsBowled: 6, wickets: 0, runsConceded: 0 }));
    const b = matchStats(id, 3, line({ ballsBowled: 24, wickets: 2, runsConceded: 40 }));
    expect([addStats(a, b).bestWickets, addStats(a, b).bestRuns]).toEqual([2, 40]);
    expect(careerStats([])).toBeNull();
  });
});

describe('headToHead (docs/adr/0072)', () => {
  it('only our matches, home or away; a no result is played but neither won nor lost', () => {
    const m = (home: number, away: number, winner: number | null) => ({ home, away, winner });
    const latestFirst = [m(1, 2, 1), m(2, 1, 2), m(1, 3, 3), m(2, 1, null), m(1, 2, 1)];
    expect(headToHead(latestFirst, 1, 2)).toEqual({
      played: 4,
      won: 2,
      lost: 1,
      form: [true, false, true],
    });
    expect(headToHead(latestFirst, 2, 1)).toMatchObject({ won: 1, lost: 2 });
    expect(headToHead(latestFirst, 2, 3)).toEqual({ played: 0, won: 0, lost: 0, form: [] });
  });
  it('the form is the latest five', () => {
    const wins = Array.from({ length: 8 }, () => ({ home: 1, away: 2, winner: 1 }));
    expect(headToHead(wins, 1, 2)).toMatchObject({ played: 8, won: 8, form: Array(5).fill(true) });
  });
});
