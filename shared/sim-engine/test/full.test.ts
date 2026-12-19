// The full engine (ROADMAP P4-02; docs/adr/0042): Impact Player, overseas limits, Super Overs,
// no result, game situation, and the engine's own scorecard checks on many seeds. Real players
// from players.csv with the approved role starting values (data/out/role-ratings-v1.json).
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GAME_SITUATION,
  intent,
  type MatchResult,
  NO_SITUATION,
  type Player,
  scorecardProblems,
  seededRandom,
  simulateMatch,
  type TeamSheet,
} from '../src/index';
import { RATES, REAL_PLAYERS } from './real-data';

type Role = 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
const ROLES: Record<Role, { bat: number; bowl: number }> = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
const asPlayer = (p: (typeof REAL_PLAYERS)[number]): Player & { role: Role } => ({
  playerId: p.playerId,
  isOverseas: p.isOverseas,
  role: p.role as Role,
  ...ROLES[p.role as Role],
});
const bowls = (p: { role: Role }) => p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN';

/** Two sides of real players drawn by seed: XI (4 BAT, WK, 2 AR, 2 SPIN, 2 PACE) and 5 substitutes. */
function sides(
  seed: number,
  overseasInXI = 4,
  impact: TeamSheet['impact'] = 'AUTO',
): [TeamSheet, TeamSheet] {
  const pool = seededRandom(seed).shuffle(REAL_PLAYERS.map(asPlayer));
  const used = new Set<number>();
  const side = (franchiseId: number): TeamSheet => {
    let overseas = 0;
    const take = (role: Role, limit: boolean) => {
      const p = pool.find(
        (x) =>
          x.role === role &&
          !used.has(x.playerId) &&
          (!limit || !x.isOverseas || overseas < overseasInXI),
      );
      if (!p) throw new Error(`no ${role}`);
      used.add(p.playerId);
      if (limit && p.isOverseas) overseas++;
      return p;
    };
    const xi = (
      [
        ['BAT', 4],
        ['WK', 1],
        ['AR', 2],
        ['SPIN', 2],
        ['PACE', 2],
      ] as Array<[Role, number]>
    ).flatMap(([r, n]) => Array.from({ length: n }, () => take(r, true)));
    const subs = (['BAT', 'AR', 'PACE', 'SPIN', 'WK'] as Role[]).map((r) => take(r, false));
    return {
      franchiseId,
      battingOrder: xi,
      bowlers: [...xi, ...subs].filter(bowls).map((p) => p.playerId),
      substitutes: subs,
      impact,
    };
  };
  return [side(1), side(2)];
}
const play = (seed: number, s = sides(seed)) =>
  simulateMatch({ seed, home: s[0], away: s[1], rates: RATES });

describe('the engine’s checks (P4-02 "done when")', () => {
  it('every match keeps the laws and its numbers agree with its balls, Super Overs and swaps included', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        expect(scorecardProblems(play(seed))).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });
  it('the same seed gives the same match', () => {
    expect(JSON.stringify(play(77))).toBe(JSON.stringify(play(77)));
  });
});

describe('Impact Player', () => {
  it('AI cover swaps at the innings break: a bowler in for the side batting first, a batter in for the chase', () => {
    const m = play(5);
    expect(m.impact).toHaveLength(2);
    const [first, second] = [m.innings[0].franchiseId, m.innings[1].franchiseId];
    const s = sides(5);
    const sheet = (id: number) => s.find((x) => x.franchiseId === id) as TeamSheet;
    const players = (id: number) =>
      new Map(
        [...sheet(id).battingOrder, ...(sheet(id).substitutes ?? [])].map((p) => [p.playerId, p]),
      );
    const firstSwap = m.impact.find((x) => x.franchiseId === first);
    const secondSwap = m.impact.find((x) => x.franchiseId === second);
    expect(firstSwap).toMatchObject({ innings: 2, over: 0 });
    expect(players(first).get(firstSwap?.in as number)?.bowl).toBeGreaterThan(
      players(first).get(firstSwap?.out as number)?.bowl as number,
    );
    expect(players(second).get(secondSwap?.in as number)?.bat).toBeGreaterThan(
      players(second).get(secondSwap?.out as number)?.bat as number,
    );
    // The substitute bowls in the second innings; the batting substitute can bat in the chase.
    const bowlersAfter = new Set(m.events.filter((e) => e.innings === 2).map((e) => e.bowler));
    expect(bowlersAfter.has(firstSwap?.out as number)).toBe(false);
    expect(m.innings[1].batting.some((l) => l.playerId === secondSwap?.out)).toBe(false);
  });

  it('a planned swap at an over end; the replaced player never returns; the substitute bowls at most 4', () => {
    const [h, a] = sides(9, 4, 'NONE');
    const subBowler = (h.substitutes ?? []).find(
      (p) => p.playerId && h.bowlers.includes(p.playerId) && p.bowl === 55,
    ) as Player;
    const outBowler = h.battingOrder.find((p) => p.bowl === 55) as Player;
    const plan = (innings: 1 | 2) => ({
      in: subBowler.playerId,
      out: outBowler.playerId,
      at: { innings, over: 10 },
    });
    // Home fields in whichever innings its opponent bats; try both and keep the one that applied.
    for (const innings of [1, 2] as const) {
      const m = simulateMatch({
        seed: 9,
        home: { ...h, impact: plan(innings) },
        away: a,
        rates: RATES,
      });
      expect(scorecardProblems(m)).toEqual([]);
      const swap = m.impact.find((x) => x.franchiseId === h.franchiseId);
      expect(swap).toMatchObject({
        in: subBowler.playerId,
        out: outBowler.playerId,
        innings,
        over: 10,
      });
      const later = m.events.filter(
        (e) => e.innings > innings || (e.innings === innings && e.over >= 10),
      );
      expect(
        later.some((e) => e.bowler === outBowler.playerId || e.batter === outBowler.playerId),
      ).toBe(false);
      const subOvers = new Set(
        m.events
          .filter((e) => e.bowler === subBowler.playerId)
          .map((e) => `${e.innings}-${e.over}`),
      );
      expect(subOvers.size).toBeLessThanOrEqual(4);
    }
  });

  it('an overseas substitute only if the starting XI has 3 or fewer overseas; plans that break the rules are refused', () => {
    const overseasSub = REAL_PLAYERS.map(asPlayer).find(
      (p) => p.isOverseas && p.role === 'PACE',
    ) as Player & { role: Role };
    /** The first seed whose home XI has exactly `n` overseas players and which does not use overseasSub. */
    const withOverseas = (n: number) => {
      for (let seed = 1; seed < 5000; seed++) {
        const s = sides(seed, 4, 'NONE');
        const ids = s
          .flatMap((t) => [...t.battingOrder, ...(t.substitutes ?? [])])
          .map((p) => p.playerId);
        if (
          s[0].battingOrder.filter((p) => p.isOverseas).length === n &&
          !ids.includes(overseasSub.playerId)
        )
          return { seed, s };
      }
      throw new Error(`no XI with ${n} overseas`);
    };
    const withSub = (h: TeamSheet, plan: NonNullable<TeamSheet['impact']>): TeamSheet => {
      const subs = [...(h.substitutes ?? []).slice(0, 4), overseasSub];
      const named = new Set([...h.battingOrder, ...subs].map((p) => p.playerId));
      return {
        ...h,
        substitutes: subs,
        bowlers: [...h.bowlers.filter((id) => named.has(id)), overseasSub.playerId],
        impact: plan,
      };
    };
    const four = withOverseas(4);
    const [h4, a4] = four.s;
    const domestic4 = h4.battingOrder.find((p) => !p.isOverseas && p.bowl === 55) as Player;
    expect(() =>
      simulateMatch({
        seed: four.seed,
        home: withSub(h4, {
          in: overseasSub.playerId,
          out: domestic4.playerId,
          at: 'INNINGS_BREAK',
        }),
        away: a4,
        rates: RATES,
      }),
    ).toThrow(/3 or fewer overseas/);
    const three = withOverseas(3);
    const [h3, a3] = three.s;
    const domestic3 = h3.battingOrder.find((p) => !p.isOverseas && p.bowl === 55) as Player;
    const ok = simulateMatch({
      seed: three.seed,
      home: withSub(h3, { in: overseasSub.playerId, out: domestic3.playerId, at: 'INNINGS_BREAK' }),
      away: a3,
      rates: RATES,
    });
    expect(scorecardProblems(ok)).toEqual([]);
    expect(ok.impact.find((x) => x.franchiseId === h3.franchiseId)).toMatchObject({
      in: overseasSub.playerId,
      out: domestic3.playerId,
    });
    // Not a named substitute: refused before the match. More than 4 overseas in an XI: refused.
    expect(() =>
      simulateMatch({
        seed: 1,
        home: {
          ...h3,
          impact: { in: domestic3.playerId, out: domestic3.playerId, at: 'INNINGS_BREAK' },
        },
        away: a3,
        rates: RATES,
      }),
    ).toThrow(/named substitute/);
    expect(() =>
      simulateMatch({
        seed: 1,
        home: { ...h3, battingOrder: h3.battingOrder.map((p) => ({ ...p, isOverseas: true })) },
        away: a3,
        rates: RATES,
      }),
    ).toThrow(/overseas/);
  });

  it('a side without substitutes, or set to NONE, never swaps', () => {
    const [h, a] = sides(13, 4, 'NONE');
    expect(
      simulateMatch({
        seed: 13,
        home: h,
        away: {
          ...a,
          substitutes: [],
          impact: 'AUTO',
          bowlers: a.bowlers.filter((id) => a.battingOrder.some((p) => p.playerId === id)),
        },
        rates: RATES,
      }).impact,
    ).toEqual([]);
  });
});

describe('Super Overs', () => {
  const ties: MatchResult[] = [];
  for (let seed = 0; ties.length < 12 && seed < 4000; seed++) {
    const m = play(seed);
    if (m.result.kind === 'TIE') ties.push(m);
  }
  it('a tie is decided by Super Overs: the side batting second bats first; 3 batters and 1 bowler each', () => {
    expect(ties.length).toBeGreaterThanOrEqual(10);
    for (const m of ties) {
      expect(scorecardProblems(m)).toEqual([]);
      const first = m.superOvers[0]?.innings[0];
      expect(first?.franchiseId).toBe(m.innings[1].franchiseId);
      if (m.result.kind !== 'TIE') throw new Error('tie expected');
      expect(m.result.winner).toBe(m.result.superOverWinner);
      // Super Over balls are not part of the match's balls (nor of any statistic).
      expect(m.events.every((e) => e.over < 20)).toBe(true);
    }
  });
  it('repeated Super Overs: the side that batted second bats first next; no dismissed batter or the same bowler again', () => {
    // Force repeats: two identical all-50 sides with the neutral situation give many ties; look for a repeat.
    const flat = (franchiseId: number, base: number): TeamSheet => {
      const xi = Array.from({ length: 11 }, (_, i) => ({ playerId: base + i, bat: 50, bowl: 50 }));
      return { franchiseId, battingOrder: xi, bowlers: xi.slice(5).map((p) => p.playerId) };
    };
    let repeat: MatchResult | undefined;
    for (let seed = 0; !repeat && seed < 200_000; seed++) {
      const m = simulateMatch({
        seed,
        home: flat(1, 100),
        away: flat(2, 200),
        rates: RATES,
        situation: NO_SITUATION,
      });
      if (m.superOvers.length >= 2) repeat = m;
    }
    if (!repeat) throw new Error('no repeated Super Over found');
    expect(scorecardProblems(repeat)).toEqual([]);
    const [so1, so2] = repeat.superOvers as [
      MatchResult['superOvers'][number],
      MatchResult['superOvers'][number],
    ];
    expect(so2.innings[0].franchiseId).toBe(so1.innings[1].franchiseId);
    for (const side of [1, 2]) {
      const inns = (so: typeof so1) =>
        so.innings.find((i) => i.franchiseId === side) as (typeof so1)['innings'][0];
      const out1 = inns(so1)
        .batting.filter((l) => l.out)
        .map((l) => l.playerId);
      expect(inns(so2).batting.some((l) => out1.includes(l.playerId))).toBe(false);
      const bowler = (so: typeof so1) =>
        so.innings.find((i) => i.franchiseId !== side)?.bowling[0]?.playerId;
      expect(bowler(so2)).not.toBe(bowler(so1));
    }
  });
});

describe('game situation', () => {
  it('protects wickets with the tail in and overs left, accelerates late with wickets in hand, chases harder above par', () => {
    const at = (wickets: number, legal: number, need: number | null = null) =>
      intent({ wickets, legal, length: 120, need }, GAME_SITUATION);
    expect(at(2, 30)).toBe(0);
    expect(at(7, 30)).toBeLessThan(at(5, 30));
    expect(at(7, 30)).toBeLessThan(0);
    expect(at(2, 110)).toBeGreaterThan(0);
    expect(at(2, 60, 120)).toBeGreaterThan(at(2, 60, 50));
    expect(at(2, 60, 30)).toBeLessThan(0);
    expect(intent({ wickets: 7, legal: 30, length: 120, need: null }, NO_SITUATION)).toBe(0);
  });
  it('makes first innings all out far less often than without it (real 2023-2026: 7.7%)', () => {
    const N = 1500;
    const allOut = (situation: typeof GAME_SITUATION) => {
      let n = 0;
      for (let seed = 1; seed <= N; seed++) {
        const [h, a] = sides(seed);
        if (
          simulateMatch({ seed, home: h, away: a, rates: RATES, situation }).innings[0].wickets ===
          10
        )
          n++;
      }
      return (100 * n) / N;
    };
    const withIt = allOut(GAME_SITUATION);
    expect(withIt).toBeGreaterThanOrEqual(6);
    expect(withIt).toBeLessThanOrEqual(10);
    expect(allOut(NO_SITUATION)).toBeGreaterThan(withIt + 3);
  });
});
