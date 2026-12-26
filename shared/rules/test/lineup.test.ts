// Lineups (ROADMAP P4-03; docs/adr/0043): the checks, the AI's pick and the bowlers for the engine.
// Squads are real players (players.csv) at the approved role values, prices their real base prices.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  aiLineup,
  canFieldXi,
  type Lineup,
  type LineupPlayer,
  lineupBowlers,
  lineupErrors,
  type RoleRatings,
  seededRandom,
} from '../src/index';
import { REAL_PLAYERS, type RealPlayer } from './real-players';

const ROLES: RoleRatings = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
const asLineupPlayer = (p: RealPlayer): LineupPlayer => ({
  playerId: p.playerId,
  role: p.role as LineupPlayer['role'],
  isOverseas: p.isOverseas,
  ...ROLES[p.role as LineupPlayer['role']],
  lastPrice: p.basePrice,
});
const ALL = REAL_PLAYERS.map(asLineupPlayer);
const bowls = (p: LineupPlayer) => p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN';

/** A legal squad (18 to 25 players, at most 8 overseas) drawn by seed. */
function squad(seed: number, size: number): LineupPlayer[] {
  const out: LineupPlayer[] = [];
  for (const p of seededRandom(seed).shuffle(ALL)) {
    if (out.length === size) break;
    if (p.isOverseas && out.filter((x) => x.isOverseas).length >= 8) continue;
    out.push(p);
  }
  return out;
}
const sq = fc.record({
  seed: fc.integer({ min: 0, max: 2 ** 31 }),
  size: fc.integer({ min: 18, max: 25 }),
});

describe('aiLineup', () => {
  it('always picks a legal lineup, deterministically, with a WK keeping when there is one', () => {
    fc.assert(
      fc.property(sq, ({ seed, size }) => {
        const s = squad(seed, size);
        const l = aiLineup(s);
        expect(lineupErrors(s, l)).toEqual([]);
        expect(aiLineup(s)).toEqual(l);
        expect(l.substitutes).toHaveLength(5);
        const byId = new Map(s.map((p) => [p.playerId, p]));
        if (s.some((p) => p.role === 'WK')) expect(byId.get(l.keeperId)?.role).toBe('WK');
        // At least 5 bowlers when the squad can field them within the overseas limit.
        const domesticBowlers = s.filter((p) => bowls(p) && !p.isOverseas).length;
        if (domesticBowlers >= 5)
          expect(
            l.battingOrder.filter((id) => bowls(byId.get(id) as LineupPlayer)).length,
          ).toBeGreaterThanOrEqual(5);
        // Batting order by batting rating.
        const bats = l.battingOrder.map((id) => (byId.get(id) as LineupPlayer).bat);
        expect([...bats].sort((a, b) => b - a)).toEqual(bats);
      }),
      { numRuns: 300 },
    );
  });

  it('prefers the player bought for more when ratings are equal', () => {
    const s = squad(7, 22);
    const l = aiLineup(s);
    const byId = new Map(s.map((p) => [p.playerId, p]));
    const left = s.filter((p) => !l.battingOrder.includes(p.playerId));
    for (const id of l.battingOrder) {
      const p = byId.get(id) as LineupPlayer;
      for (const q of left)
        if (q.role === p.role && q.isOverseas === p.isOverseas && p.role !== 'WK')
          expect(p.lastPrice).toBeGreaterThanOrEqual(q.lastPrice);
    }
  });

  it('fields a squad of batters only, and the engine still gets 5 bowlers', () => {
    const batters = ALL.filter((p) => p.role === 'BAT' && !p.isOverseas).slice(0, 18);
    const l = aiLineup(batters);
    expect(lineupErrors(batters, l)).toEqual([]);
    const b = lineupBowlers(batters, l);
    expect(b.filter((id) => l.battingOrder.includes(id))).toHaveLength(5);
  });
});

describe('lineupErrors', () => {
  const s = squad(3, 20);
  const good = aiLineup(s);
  const outsider = ALL.find((p) => !s.includes(p)) as LineupPlayer;
  const cases: Array<[string, Lineup, string]> = [
    ['10 players', { ...good, battingOrder: good.battingOrder.slice(0, 10) }, 'LINEUP_SIZE'],
    [
      '6 substitutes',
      {
        ...good,
        substitutes: [
          ...good.substitutes,
          ...s
            .filter((p) => ![...good.battingOrder, ...good.substitutes].includes(p.playerId))
            .slice(0, 1)
            .map((p) => p.playerId),
        ],
      },
      'TOO_MANY_SUBSTITUTES',
    ],
    [
      'a player twice',
      { ...good, substitutes: [good.battingOrder[0] as number] },
      'DUPLICATE_PLAYER',
    ],
    ['a player from outside', { ...good, substitutes: [outsider.playerId] }, 'NOT_IN_SQUAD'],
    [
      'captain on the bench',
      { ...good, captainId: good.substitutes[0] as number },
      'CAPTAIN_NOT_IN_XI',
    ],
    [
      'keeper on the bench',
      { ...good, keeperId: good.substitutes[0] as number },
      'KEEPER_NOT_IN_XI',
    ],
  ];
  it.each(cases)('refuses %s', (_, l, code) => {
    expect(lineupErrors(s, l)).toContain(code);
  });
  it('refuses a fifth overseas player in the XI, but allows overseas substitutes', () => {
    // A real squad with overseas players to spare (six or more).
    const big = Array.from({ length: 50 }, (_, seed) => squad(seed, 25)).find(
      (s) => s.filter((p) => p.isOverseas).length >= 6,
    ) as LineupPlayer[];
    const overseas = big.filter((p) => p.isOverseas);
    expect(overseas.length).toBeGreaterThanOrEqual(6);
    const domestic = big.filter((p) => !p.isOverseas);
    const five: Lineup = {
      battingOrder: [...overseas.slice(0, 5), ...domestic.slice(0, 6)].map((p) => p.playerId),
      substitutes: [],
      captainId: domestic[0]?.playerId as number,
      keeperId: domestic[0]?.playerId as number,
    };
    expect(lineupErrors(big, five)).toEqual(['TOO_MANY_OVERSEAS']);
    const four: Lineup = {
      ...five,
      battingOrder: [...overseas.slice(0, 4), ...domestic.slice(0, 7)].map((p) => p.playerId),
      substitutes: overseas.slice(4, 6).map((p) => p.playerId),
    };
    expect(lineupErrors(big, four)).toEqual([]);
  });
});

describe('lineupBowlers', () => {
  it('names the role bowlers in the XI and among the substitutes, and at least 5 in the XI', () => {
    fc.assert(
      fc.property(sq, ({ seed, size }) => {
        const s = squad(seed, size);
        const l = aiLineup(s);
        const b = lineupBowlers(s, l);
        const byId = new Map(s.map((p) => [p.playerId, p]));
        expect(b.filter((id) => l.battingOrder.includes(id)).length).toBeGreaterThanOrEqual(5);
        for (const id of [...l.battingOrder, ...l.substitutes])
          if (bowls(byId.get(id) as LineupPlayer)) expect(b).toContain(id);
        expect(new Set(b).size).toBe(b.length);
      }),
      { numRuns: 200 },
    );
  });
});

describe('canFieldXi (a squad left short after the auction; decision D1, 20 Dec 2026)', () => {
  const domestic = ALL.filter((p) => !p.isOverseas);
  const overseas = ALL.filter((p) => p.isOverseas);
  it('needs 11 players, counting at most 4 overseas', () => {
    expect(canFieldXi(domestic.slice(0, 11))).toBe(true);
    expect(canFieldXi(domestic.slice(0, 10))).toBe(false);
    expect(canFieldXi([...domestic.slice(0, 7), ...overseas.slice(0, 4)])).toBe(true);
    // 6 Indians and 8 overseas: 14 players, but only 10 may play.
    expect(canFieldXi([...domestic.slice(0, 6), ...overseas.slice(0, 8)])).toBe(false);
    expect(canFieldXi([])).toBe(false);
  });
  it('agrees with the AI lineup on every short squad (11 to 17 players)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.integer({ min: 8, max: 17 }),
        (seed, size) => {
          const s = squad(seed, size);
          const fields = (() => {
            try {
              aiLineup(s);
              return true;
            } catch {
              return false;
            }
          })();
          expect(canFieldXi(s)).toBe(fields);
        },
      ),
    );
  });
});
