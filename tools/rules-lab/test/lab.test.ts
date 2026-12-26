// The rules lab (ROADMAP P0-09). Real players, teams, base rates and approved role values.
import { rtmCards, type StandingRow, seasonKind } from '@arena/rules';
import { describe, expect, it } from 'vitest';
import { lotOrder } from '../src/auction';
import { loadData } from '../src/data';
import { decider, runLeague } from '../src/league';
import { buildReport, formatReport } from '../src/report';
import { mixSeed } from '../src/seeds';

const DATA = loadData();

describe('lotOrder', () => {
  it('goes set by set, shuffles within a set by seed, and keeps every player once', () => {
    const order = lotOrder(DATA.players, 42);
    expect(order.map((p) => p.playerId).sort((a, b) => a - b)).toEqual(
      DATA.players.map((p) => p.playerId).sort((a, b) => a - b),
    );
    for (let i = 1; i < order.length; i++)
      expect((order[i] as { auctionSet: number }).auctionSet).toBeGreaterThanOrEqual(
        (order[i - 1] as { auctionSet: number }).auctionSet,
      );
    expect(lotOrder(DATA.players, 42)).toEqual(order);
    expect(lotOrder(DATA.players, 43)).not.toEqual(order);
  });
});

describe('decider (what separates 2nd from 3rd)', () => {
  // Rows built from game results (runs and balls the simulator could produce).
  const row = (over: Partial<StandingRow>): StandingRow => ({
    franchiseId: 1,
    played: 4,
    won: 2,
    lost: 2,
    noResult: 0,
    points: 4,
    runsFor: 720,
    ballsFor: 480,
    runsAgainst: 720,
    ballsAgainst: 480,
    wicketsTaken: 24,
    fairBallsBowled: 480,
    ...over,
  });
  it('names each step of the table order', () => {
    expect(decider(row({ points: 6, won: 3 }), row({}))).toBe('POINTS');
    expect(decider(row({ points: 4, won: 2 }), row({ points: 4, won: 1, noResult: 2 }))).toBe(
      'WINS',
    );
    expect(decider(row({ runsFor: 760 }), row({}))).toBe('NRR');
    expect(decider(row({ wicketsTaken: 30 }), row({}))).toBe('WICKETS_PER_BALL');
    expect(decider(row({ franchiseId: 2 }), row({}))).toBe('LOTS');
  });
});

describe('a league over 4 seasons', () => {
  const leagues = [1, 2, 3].map((i) => runLeague(DATA, mixSeed(7, i), 4));

  it('breaks no rule', () => {
    for (const l of leagues) for (const r of l) expect(r.violations).toEqual([]);
  });

  it('follows the season cycle, keeps nobody in season 1 and gives 6 minus kept RTM cards in mini seasons', () => {
    for (const l of leagues) {
      expect(l.map((r) => r.kind)).toEqual([1, 2, 3, 4].map((n) => seasonKind(n)));
      expect(l[0]?.retained.every((n) => n === 0)).toBe(true);
      for (const r of l) {
        r.retained.forEach((kept, i) => {
          const expected = rtmCards(r.kind, kept, {
            miniMaxRetentions: 6,
            hasPriorSquads: true,
            rtmInMini: true,
            purse: 0,
          });
          expect(r.rtmCards[i]).toBe(expected);
        });
        expect(r.retained.every((n) => n <= (r.kind === 'MEGA' ? 6 : 5))).toBe(true);
      }
    }
  });

  it('gives every franchise a legal squad and spends no more than it has', () => {
    for (const l of leagues)
      for (const r of l) {
        expect(r.squadSizes.every((n) => n >= 18 && n <= 25)).toBe(true);
        expect(r.purse.every((p) => p.spent >= 0 && p.spent <= p.available)).toBe(true);
      }
  });

  it('crowns a champion and a different runner-up every season', () => {
    for (const l of leagues) for (const r of l) expect(r.champion).not.toBe(r.runnerUp);
  });
});

describe('determinism (P0-09 "done when")', () => {
  it('the same seed gives identical output', () => {
    const run = () =>
      formatReport(
        buildReport(
          DATA,
          [0, 1, 2].map((i) => runLeague(DATA, mixSeed(42, i), 3)),
          42,
        ),
      );
    expect(run()).toBe(run());
  });

  it('a different seed gives a different league', () => {
    expect(JSON.stringify(runLeague(DATA, 1, 2))).not.toBe(JSON.stringify(runLeague(DATA, 2, 2)));
  });
});
