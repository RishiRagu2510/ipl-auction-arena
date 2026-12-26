// Orange and Purple Caps (ROADMAP P4-04; docs/adr/0044): runs then strike rate, wickets then
// economy, then shared. Player ids are real (players.csv); the figures are ones a T20 season gives.
import { describe, expect, it } from 'vitest';
import {
  mostSixes,
  mvp,
  mvpTenths,
  orangeCap,
  type PlayerTotals,
  playerOfMatch,
  purpleCap,
} from '../src/index';
import { REAL_PLAYERS } from './real-players';

const [a, b, c, d] = REAL_PLAYERS.slice(0, 4).map((p) => p.playerId) as [
  number,
  number,
  number,
  number,
];
const line = (playerId: number, over: Partial<PlayerTotals>): PlayerTotals => ({
  playerId,
  franchiseId: 1,
  innings: 5,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  ballsBowled: 0,
  runsConceded: 0,
  wickets: 0,
  dots: 0,
  ...over,
});

describe('Orange Cap', () => {
  it('most runs; equal runs to the higher strike rate; still level, shared', () => {
    expect(
      orangeCap([line(a, { runs: 210, balls: 150 }), line(b, { runs: 230, balls: 190 })]).holders,
    ).toEqual([b]);
    expect(
      orangeCap([line(a, { runs: 230, balls: 150 }), line(b, { runs: 230, balls: 160 })]).holders,
    ).toEqual([a]);
    const shared = orangeCap([
      line(c, { runs: 230, balls: 150 }),
      line(a, { runs: 230, balls: 150 }),
      line(b, { runs: 100, balls: 80 }),
    ]);
    expect(shared.holders.sort((x, y) => x - y)).toEqual([a, c].sort((x, y) => x - y));
    expect(shared.leaders.map((p) => p.playerId)).toEqual([Math.min(a, c), Math.max(a, c), b]);
  });
  it('nobody holds it before a run is scored; leaders are capped at the top 5', () => {
    expect(orangeCap([line(a, { balls: 3 })])).toEqual({ leaders: [], holders: [] });
    const many = REAL_PLAYERS.slice(0, 8).map((p, i) =>
      line(p.playerId, { runs: 10 + i, balls: 10 }),
    );
    expect(orangeCap(many).leaders).toHaveLength(5);
    expect(orangeCap(many).leaders[0]?.runs).toBe(17);
  });
});

describe('Purple Cap', () => {
  it('most wickets; equal wickets to the better economy, compared exactly; still level, shared', () => {
    expect(
      purpleCap([
        line(a, { wickets: 9, ballsBowled: 96, runsConceded: 120 }),
        line(b, { wickets: 10, ballsBowled: 120, runsConceded: 200 }),
      ]).holders,
    ).toEqual([b]);
    // 7.5 an over v 7.4 an over.
    expect(
      purpleCap([
        line(a, { wickets: 10, ballsBowled: 96, runsConceded: 120 }),
        line(b, { wickets: 10, ballsBowled: 120, runsConceded: 148 }),
      ]).holders,
    ).toEqual([b]);
    // The same economy over different overs: 8 an over each.
    const shared = purpleCap([
      line(c, { wickets: 8, ballsBowled: 72, runsConceded: 96 }),
      line(d, { wickets: 8, ballsBowled: 90, runsConceded: 120 }),
    ]);
    expect(shared.holders.sort((x, y) => x - y)).toEqual([c, d].sort((x, y) => x - y));
    expect(purpleCap([line(a, { ballsBowled: 24, runsConceded: 30 })]).holders).toEqual([]);
  });
});

describe('Most Sixes and MVP (P4-06)', () => {
  it('most sixes; equal sixes to fewer balls faced; still level, shared', () => {
    expect(
      mostSixes([line(a, { sixes: 12, balls: 140 }), line(b, { sixes: 12, balls: 120 })]).holders,
    ).toEqual([b]);
    expect(
      mostSixes([
        line(a, { sixes: 12, balls: 120 }),
        line(b, { sixes: 12, balls: 120 }),
      ]).holders.sort((x, y) => x - y),
    ).toEqual([a, b].sort((x, y) => x - y));
    expect(mostSixes([line(a, { runs: 40, balls: 30 })]).holders).toEqual([]);
  });
  it('MVP on the IPL weights, in tenths: 3.5 a wicket or six, 2.5 a four, 1 a dot ball', () => {
    expect(mvpTenths(line(a, { wickets: 2, sixes: 3, fours: 4, dots: 10 }))).toBe(
      70 + 105 + 100 + 100,
    );
    // 8 wickets and 40 dot balls (68.0 points) beat 20 fours and 4 sixes (64.0).
    const allRounder = line(a, { wickets: 8, dots: 40 });
    const batter = line(b, { fours: 20, sixes: 4 });
    expect(mvp([allRounder, batter]).holders).toEqual([a]);
    expect(mvpTenths(allRounder)).toBe(680);
    expect(mvpTenths(batter)).toBe(640);
    expect(
      mvp([line(c, { wickets: 2 }), line(d, { sixes: 2 })]).holders.sort((x, y) => x - y),
    ).toEqual([c, d].sort((x, y) => x - y));
  });
});

describe('player of the match', () => {
  it('the most MVP points, even on the losing side', () => {
    const bat = line(a, { runs: 60, fours: 4, sixes: 4 }); // 24 points
    const bowl = line(b, { wickets: 5, dots: 9, franchiseId: 2 }); // 26.5 points
    expect(playerOfMatch([bat, bowl], 1)?.playerId).toBe(b);
  });
  it('equal points: the winning side, then more runs', () => {
    const lose = line(a, { sixes: 2, runs: 40, franchiseId: 2 });
    const win = line(b, { wickets: 2 });
    const winRuns = line(c, { sixes: 2, runs: 12 });
    expect(playerOfMatch([lose, win], 1)?.playerId).toBe(b);
    expect(playerOfMatch([lose, win, winRuns], 1)?.playerId).toBe(c);
  });
  it('nobody when nobody has a point', () => {
    expect(playerOfMatch([line(a, { runs: 3 })], 1)).toBeNull();
    expect(playerOfMatch([], null)).toBeNull();
  });
});
