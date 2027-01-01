// Points table, net run rate and playoffs (README "Tournament", ROADMAP P0-04).
// Teams are the real franchises. Match results are game output (owner decision, 17 Dec 2026):
// scores the simulator could produce. The net-run-rate examples are real published IPL totals.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  compareRows,
  drawTables,
  formatNrr,
  type Innings,
  type MatchResult,
  nextPlayoffs,
  playoffSeeds,
  type StandingRow,
  standings,
  tableFixtures,
} from '../src/index';
import { idOf, TEAM_IDS } from './real-teams';

/** "274.3" overs → 1647 balls. */
const balls = (overs: string) => {
  const [o, b = '0'] = overs.split('.');
  return Number(o) * 6 + Number(b);
};

// IPL 2024 final league table as published by ESPNcricinfo (17 Dec 2026 check):
// team, won, no result, points, published NRR, runs/overs for, runs/overs against.
const IPL_2024: Array<[string, number, number, number, string, string, string]> = [
  ['KKR', 9, 2, 20, '1.428', '2389/225.0', '2135/232.2'],
  ['SRH', 8, 1, 17, '0.414', '2605/247.0', '2599/256.3'],
  ['RR', 8, 1, 17, '0.273', '2334/252.1', '2310/257.1'],
  ['RCB', 7, 0, 14, '0.459', '2758/269.0', '2646/270.1'],
  ['CSK', 7, 0, 14, '0.392', '2524/274.4', '2415/274.3'],
  ['DC', 7, 0, 14, '-0.377', '2573/267.0', '2762/275.5'],
  ['LSG', 7, 0, 14, '-0.667', '2483/277.5', '2521/262.3'],
  ['GT', 5, 2, 12, '-1.063', '2040/238.2', '2101/218.2'],
  ['PBKS', 5, 0, 10, '-0.353', '2487/274.3', '2612/277.3'],
  ['MI', 4, 0, 8, '-0.318', '2568/268.5', '2660/269.3'],
];
const realRow = ([
  code,
  won,
  nr,
  points,
  ,
  forS,
  againstS,
]: (typeof IPL_2024)[number]): StandingRow => {
  const [rf = '0', of = '0'] = forS.split('/');
  const [ra = '0', oa = '0'] = againstS.split('/');
  return {
    franchiseId: idOf(code),
    played: 14,
    won,
    lost: 14 - won - nr,
    noResult: nr,
    points,
    runsFor: Number(rf),
    ballsFor: balls(of),
    runsAgainst: Number(ra),
    ballsAgainst: balls(oa),
    // Not published; never reached below because NRR separates every tie in this table.
    wicketsTaken: 0,
    fairBallsBowled: 1,
  };
};

describe('net run rate on the real IPL 2024 table', () => {
  it('matches the published NRR of every team to 3 decimals', () => {
    for (const r of IPL_2024) expect([r[0], formatNrr(realRow(r))]).toEqual([r[0], r[4]]);
  });

  it('orders the table as published: points, then wins, then NRR', () => {
    const rows = IPL_2024.map(realRow);
    const shuffled = [...rows].reverse();
    expect(shuffled.sort(compareRows).map((r) => r.franchiseId)).toEqual(
      rows.map((r) => r.franchiseId),
    );
    // The fourth step (wickets per fair ball) is never needed here.
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1] as StandingRow, rows[i] as StandingRow];
      expect(a.points === b.points && a.won === b.won && formatNrr(a) === formatNrr(b)).toBe(false);
    }
  });
});

const inn = (runs: number, ballsFaced: number, wickets: number): Innings => ({
  runs,
  balls: ballsFaced,
  wickets,
});

describe('standings from match results', () => {
  const csk = idOf('CSK');
  const mi = idOf('MI');

  it('counts an all-out side as facing 20 overs, for both teams (README)', () => {
    // CSK 150 all out in 100 balls; MI chase 151/4 in 90 balls.
    const r: MatchResult = {
      home: csk,
      away: mi,
      homeBatting: inn(150, 100, 10),
      awayBatting: inn(151, 90, 4),
      winner: mi,
    };
    const [first, second] = standings([csk, mi], [r], 1);
    expect(first?.franchiseId).toBe(mi);
    expect(first).toMatchObject({
      points: 2,
      won: 1,
      runsFor: 151,
      ballsFor: 90,
      runsAgainst: 150,
      ballsAgainst: 120,
    });
    expect(second).toMatchObject({
      points: 0,
      lost: 1,
      runsFor: 150,
      ballsFor: 120,
      runsAgainst: 151,
      ballsAgainst: 90,
    });
    // Wickets per fair ball uses the balls actually bowled.
    expect(first).toMatchObject({ wicketsTaken: 10, fairBallsBowled: 100 });
  });

  it('uses the real balls for a successful chase with 9 wickets down, which is not all out', () => {
    const r: MatchResult = {
      home: csk,
      away: mi,
      homeBatting: inn(180, 120, 6),
      awayBatting: inn(181, 118, 9),
      winner: mi,
    };
    const rows = standings([csk, mi], [r], 1);
    expect(rows.find((x) => x.franchiseId === mi)).toMatchObject({ ballsFor: 118 });
  });

  it('ranks more wins above a better net run rate when points are level', () => {
    const [rr, kkr, gt] = [idOf('RR'), idOf('KKR'), idOf('GT')];
    const results: MatchResult[] = [
      // CSK: two narrow wins, 4 points.
      {
        home: csk,
        away: rr,
        homeBatting: inn(151, 120, 7),
        awayBatting: inn(150, 120, 8),
        winner: csk,
      },
      {
        home: csk,
        away: kkr,
        homeBatting: inn(141, 120, 9),
        awayBatting: inn(140, 120, 6),
        winner: csk,
      },
      // MI: one big win and two washouts, also 4 points.
      {
        home: mi,
        away: gt,
        homeBatting: inn(230, 120, 2),
        awayBatting: inn(90, 80, 10),
        winner: mi,
      },
      { home: mi, away: rr, noResult: true },
      { home: mi, away: kkr, noResult: true },
    ];
    const rows = standings([csk, mi, rr, kkr, gt], results, 1);
    const [first, second] = rows;
    expect([first?.franchiseId, first?.points, first?.won]).toEqual([csk, 4, 2]);
    expect([second?.franchiseId, second?.points, second?.won]).toEqual([mi, 4, 1]);
    expect(Number(formatNrr(second as StandingRow))).toBeGreaterThan(
      Number(formatNrr(first as StandingRow)),
    );
  });

  it('gives a no-result 1 point each and leaves it out of NRR', () => {
    const rows = standings([csk, mi], [{ home: csk, away: mi, noResult: true }], 1);
    for (const row of rows)
      expect(row).toMatchObject({
        played: 1,
        noResult: 1,
        points: 1,
        ballsFor: 0,
        ballsAgainst: 0,
      });
    expect(formatNrr(rows[0] as StandingRow)).toBe('0.000');
  });

  it('refuses a result whose winner did not play or whose scores contradict it', () => {
    const bad: MatchResult = {
      home: csk,
      away: mi,
      homeBatting: inn(180, 120, 6),
      awayBatting: inn(150, 120, 8),
      winner: mi,
    };
    expect(() => standings([csk, mi], [bad], 1)).toThrow(RangeError);
    expect(() =>
      standings(
        [csk, mi],
        [
          {
            home: csk,
            away: mi,
            homeBatting: inn(1, 6, 0),
            awayBatting: inn(0, 6, 0),
            winner: idOf('RR'),
          },
        ],
        1,
      ),
    ).toThrow(RangeError);
  });
});

/** A result the simulator could produce for one fixture. */
const resultArb = (home: number, away: number): fc.Arbitrary<MatchResult> =>
  fc
    .record({
      noResult: fc.integer({ min: 0, max: 19 }).map((x) => x === 0),
      homeBatsFirst: fc.boolean(),
      r1: fc.integer({ min: 40, max: 280 }),
      w1: fc.integer({ min: 0, max: 10 }),
      b1: fc.integer({ min: 30, max: 120 }),
      r2: fc.integer({ min: 30, max: 290 }),
      w2: fc.integer({ min: 0, max: 10 }),
      b2: fc.integer({ min: 30, max: 120 }),
      superOverHome: fc.boolean(),
    })
    .map((g): MatchResult => {
      if (g.noResult) return { home, away, noResult: true };
      const first = inn(g.r1, g.w1 === 10 ? g.b1 : 120, g.w1);
      const chased = g.r2 > g.r1;
      const second = chased
        ? inn(g.r2, g.b2, Math.min(g.w2, 9))
        : inn(g.r2, g.w2 === 10 ? g.b2 : 120, g.w2);
      const [bat1, bat2] = g.homeBatsFirst ? [home, away] : [away, home];
      const winner = g.r2 > g.r1 ? bat2 : g.r2 < g.r1 ? bat1 : g.superOverHome ? home : away;
      return g.homeBatsFirst
        ? { home, away, homeBatting: first, awayBatting: second, winner }
        : { home, away, homeBatting: second, awayBatting: first, winner };
    });

const tableResultsArb = (seed: number) => {
  const { A } = drawTables(TEAM_IDS, seed);
  const fixtures = tableFixtures(A, 'A');
  return fc.tuple(fc.constant(A), fc.tuple(...fixtures.map((f) => resultArb(f.home, f.away))));
};
const seedArb = fc.integer({ min: 0, max: 2 ** 32 - 1 });

describe('standings properties (game results on the real franchises)', () => {
  it('hand out 2 points per match, ordered by points, the same for any order of results', () => {
    fc.assert(
      fc.property(
        seedArb.chain((s) => fc.tuple(fc.constant(s), tableResultsArb(s))),
        ([seed, [teams, results]]) => {
          const rows = standings(teams, results, seed);
          expect(rows.reduce((s, r) => s + r.points, 0)).toBe(2 * results.length);
          expect(rows.every((r) => r.played === 4 && r.won + r.lost + r.noResult === 4)).toBe(true);
          for (let i = 1; i < rows.length; i++) {
            expect((rows[i - 1] as StandingRow).points).toBeGreaterThanOrEqual(
              (rows[i] as StandingRow).points,
            );
          }
          expect(standings(teams, [...results].reverse(), seed)).toEqual(rows);
        },
      ),
    );
  });

  it('settles a complete tie by a seeded draw of lots', () => {
    const { A } = drawTables(TEAM_IDS, 11);
    const allWashedOut = tableFixtures(A, 'A').map(
      (f): MatchResult => ({ home: f.home, away: f.away, noResult: true }),
    );
    const orders = new Set(
      [1, 2, 3, 4, 5, 6].map((seed) =>
        standings(A, allWashedOut, seed)
          .map((r) => r.franchiseId)
          .join(','),
      ),
    );
    expect(standings(A, allWashedOut, 1)).toEqual(standings(A, allWashedOut, 1));
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe('playoffs', () => {
  it('seeds table winners 1 and 2 and runners-up 3 and 4; Q1 and the Eliminator never pair teams from one table', () => {
    fc.assert(
      fc.property(
        seedArb.chain((s) => {
          const tables = drawTables(TEAM_IDS, s);
          const arbs = (['A', 'B'] as const).map((t) =>
            fc.tuple(...tableFixtures(tables[t], t).map((f) => resultArb(f.home, f.away))),
          );
          return fc.tuple(
            fc.constant(s),
            fc.constant(tables),
            arbs[0] as fc.Arbitrary<MatchResult[]>,
            arbs[1] as fc.Arbitrary<MatchResult[]>,
          );
        }),
        ([seed, tables, resA, resB]) => {
          const a = standings(tables.A, resA, seed);
          const b = standings(tables.B, resB, seed);
          const seeds = playoffSeeds(a, b, seed);
          expect(new Set(seeds.slice(0, 2))).toEqual(
            new Set([a[0]?.franchiseId, b[0]?.franchiseId]),
          );
          expect(new Set(seeds.slice(2))).toEqual(new Set([a[1]?.franchiseId, b[1]?.franchiseId]));
          const tableOf = (id: number) => (tables.A.includes(id) ? 'A' : 'B');
          const [s1, s2, s3, s4] = seeds;
          expect(tableOf(s1)).not.toBe(tableOf(s2)); // Qualifier 1
          expect(tableOf(s3)).not.toBe(tableOf(s4)); // Eliminator
          const first = compareRows(a[0] as StandingRow, b[0] as StandingRow);
          if (first !== 0) expect(s1).toBe((first < 0 ? a[0] : b[0])?.franchiseId);
        },
      ),
    );
  });

  it('runs Qualifier 1, Eliminator, Qualifier 2 and the Final as in the IPL', () => {
    const [s1, s2, s3, s4] = [idOf('KKR'), idOf('SRH'), idOf('RR'), idOf('RCB')];
    const start = nextPlayoffs([s1, s2, s3, s4], {});
    expect(start).toEqual({ qualifier1: [s1, s2], eliminator: [s3, s4] });
    // As in 2024: KKR beat SRH in Q1, RR beat RCB in the Eliminator, SRH beat RR in Q2.
    expect(nextPlayoffs([s1, s2, s3, s4], { qualifier1: s1, eliminator: s3 })).toEqual({
      qualifier2: [s2, s3],
    });
    expect(
      nextPlayoffs([s1, s2, s3, s4], { qualifier1: s1, eliminator: s3, qualifier2: s2 }),
    ).toEqual({ final: [s1, s2] });
  });
});

describe('a shorter match in the table (docs/adr/0110)', () => {
  const [a, b] = TEAM_IDS as [number, number];
  const one = (overs: number | undefined, balls: number): MatchResult => ({
    home: a,
    away: b,
    homeBatting: { runs: 60, balls, wickets: 3 },
    awayBatting: { runs: 30, balls: 20, wickets: 10 },
    winner: a,
    ...(overs ? { overs } : {}),
  });
  it('all out counts as its own overs, not as 20', () => {
    const [top, last] = standings([a, b], [one(5, 30)], 1);
    expect([top?.ballsFor, top?.ballsAgainst]).toEqual([30, 30]);
    expect([formatNrr(top as StandingRow), formatNrr(last as StandingRow)]).toEqual([
      '6.000',
      '-6.000',
    ]);
    expect(standings([a, b], [one(undefined, 120)], 1)[0]?.ballsAgainst).toBe(120);
  });
  it('nobody faces more balls than the match has', () => {
    expect(() => standings([a, b], [one(5, 31)], 1)).toThrow('impossible innings');
  });
});
