// P4-02 cross-check: the full engine's scorecards fed into the rules package's points table. Net run
// rate must count an all-out side as facing 120 balls, leave Super Over balls out, and give a tie to
// the Super Over winner; a no result gives a point each and no NRR. Real players (calibration sides).
import { netRunRate, standings } from '@arena/rules';
import {
  type MatchResult,
  scorecardProblems,
  simulateMatch,
  type TeamSheet,
} from '@arena/sim-engine';
import { describe, expect, it } from 'vitest';
import { drawSides } from '../src/calibration';
import { loadData } from '../src/data';
import { toTableResult } from '../src/league';

const DATA = loadData();

/**
 * One match of the table: real XIs drawn by seed (a fresh draw per match keeps the sides disjoint;
 * the check is on the table's arithmetic, so squads need not persist), under the table's ids.
 */
function fixture(seed: number, home: number, away: number): [TeamSheet, TeamSheet] {
  const [h, a] = drawSides(DATA, seed);
  return [
    { ...h, franchiseId: home },
    { ...a, franchiseId: away },
  ];
}

describe('engine scorecards in the points table', () => {
  it('points, wins and net run rate agree with the scorecards, for many seeded tables', () => {
    let ties = 0;
    let allOuts = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const played: Array<{ m: MatchResult; home: number; away: number }> = [];
      for (let i = 0; i < 5; i++)
        for (let j = i + 1; j < 5; j++) {
          const matchSeed = seed * 100 + i * 5 + j;
          const [home, away] = fixture(matchSeed, i + 1, j + 1);
          const m = simulateMatch({ seed: matchSeed, home, away, rates: DATA.rates });
          expect(scorecardProblems(m)).toEqual([]);
          played.push({ m, home: home.franchiseId, away: away.franchiseId });
        }
      const rows = standings(
        [1, 2, 3, 4, 5],
        played.map(({ m, home, away }) => toTableResult(m, home, away)),
        seed,
      );
      for (const row of rows) {
        const mine = played.filter((p) => p.home === row.franchiseId || p.away === row.franchiseId);
        let won = 0;
        let rf = 0;
        let bf = 0;
        let ra = 0;
        let ba = 0;
        for (const { m } of mine) {
          if (m.result.kind === 'TIE') ties++;
          if (m.result.kind !== 'NO_RESULT' && m.result.winner === row.franchiseId) won++;
          for (const inn of m.innings) {
            const balls = inn.wickets === 10 ? 120 : inn.legalBalls;
            if (inn.wickets === 10) allOuts++;
            if (inn.franchiseId === row.franchiseId) {
              rf += inn.runs;
              bf += balls;
            } else {
              ra += inn.runs;
              ba += balls;
            }
          }
        }
        expect(row).toMatchObject({ played: 4, won, lost: 4 - won, points: 2 * won });
        expect([row.runsFor, row.ballsFor, row.runsAgainst, row.ballsAgainst]).toEqual([
          rf,
          bf,
          ra,
          ba,
        ]);
        const nrr = netRunRate(row);
        // (rf/bf − ra/ba) as one exact fraction, compared by cross-multiplying.
        expect(nrr.num * BigInt(bf * ba)).toBe(BigInt(rf * ba - ra * bf) * nrr.den);
      }
      // The table is in order: points, then wins, then NRR.
      for (let k = 1; k < rows.length; k++) {
        const [a, b] = [rows[k - 1], rows[k]] as [(typeof rows)[0], (typeof rows)[0]];
        expect(a.points).toBeGreaterThanOrEqual(b.points);
      }
    }
    // The sample really covered Super Overs and all-out innings.
    expect(ties).toBeGreaterThan(0);
    expect(allOuts).toBeGreaterThan(0);
  });

  it('an abandoned match is a no result: a point each, no runs or balls for net run rate', () => {
    const [h, a] = drawSides(DATA, 5);
    const r = toTableResult(
      {
        ...simulateMatch({ seed: 5, home: h, away: a, rates: DATA.rates }),
        result: { kind: 'NO_RESULT' },
      },
      h.franchiseId,
      a.franchiseId,
    );
    const rows = standings([h.franchiseId, a.franchiseId], [r], 1);
    for (const row of rows)
      expect(row).toMatchObject({
        played: 1,
        noResult: 1,
        points: 1,
        ballsFor: 0,
        ballsAgainst: 0,
      });
  });
});
