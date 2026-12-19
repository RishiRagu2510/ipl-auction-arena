// Players' lines (P4-04): they add up to the innings, Super Overs are left out, and each player is
// credited to his own side. Real players (players.csv) at the approved role values.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { matchLines, simulateMatch } from '../src/index';
import { RATES, realTeams } from './real-data';

const [home, away] = realTeams();
describe('matchLines', () => {
  it('adds up to every innings (no Super Over ball) for many seeds', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        const m = simulateMatch({ seed, home, away, rates: RATES });
        const lines = matchLines(m);
        for (const [i, inn] of m.innings.entries()) {
          const bat = lines.filter((l) => l.franchiseId === inn.franchiseId);
          const bowl = lines.filter((l) => l.franchiseId === m.innings[1 - i]?.franchiseId);
          const ex = inn.extras;
          expect(bat.reduce((s, l) => s + l.runs, 0)).toBe(
            inn.runs - ex.wides - ex.noballs - ex.byes - ex.legbyes,
          );
          expect(bat.filter((l) => l.out).length).toBe(inn.wickets);
          expect(bowl.reduce((s, l) => s + l.ballsBowled, 0)).toBe(inn.legalBalls);
          expect(bowl.reduce((s, l) => s + l.runsConceded, 0)).toBe(
            inn.runs - ex.byes - ex.legbyes,
          );
        }
        expect(new Set(lines.map((l) => l.playerId)).size).toBe(lines.length);
        // Maidens: every 6-ball over in which the bowler conceded nothing.
        let maidens = 0;
        for (const o of new Set(m.events.map((e) => `${e.innings}:${e.over}`))) {
          const balls = m.events.filter((e) => `${e.innings}:${e.over}` === o);
          if (
            balls.filter((e) => e.kind === 'LEGAL').length === 6 &&
            balls.every((e) => e.batRuns + e.extras.wides + e.extras.noballs === 0)
          )
            maidens++;
        }
        expect(lines.reduce((t, l) => t + l.maidens, 0)).toBe(maidens);
        expect(lines.reduce((t, l) => t + l.dots, 0)).toBe(
          m.events.filter((e) => e.kind === 'LEGAL' && e.batRuns === 0).length,
        );
      }),
      { numRuns: 300 },
    );
  });
  it('a no result counts nothing', () => {
    const m = simulateMatch({ seed: 1, home, away, rates: RATES });
    expect(matchLines({ ...m, result: { kind: 'NO_RESULT' } })).toEqual([]);
  });
});
