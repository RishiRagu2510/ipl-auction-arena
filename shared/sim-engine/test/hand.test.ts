import { describe, expect, it } from 'vitest';
import {
  coinToss,
  type HandBall,
  type HandInput,
  type HandPick,
  handAway,
  handBack,
  handPick,
  playHand,
  scorecardProblems,
  type TeamSheet,
} from '../src/index';
import { REAL_PLAYERS, realTeams } from './real-data';

const [home, away] = realTeams();
const HOME = home.franchiseId;
const AWAY = away.franchiseId;
const base = (balls: HandBall[], over: Partial<HandInput> = {}): HandInput => ({
  seed: 7,
  home,
  away,
  toss: { winner: HOME, choseTo: 'BAT' },
  balls,
  ...over,
});

function fill(
  input: HandInput,
  choose: (n: number, a: { bat: HandPick[]; bowl: HandPick[] }) => HandBall,
) {
  const balls = [...input.balls];
  for (let n = 0; n < 600; n++) {
    const s = playHand({ ...input, balls });
    if (s.done) return s;
    const next = s.next;
    if (!next) break;
    balls.push(choose(n, { bat: next.batAllowed, bowl: next.bowlAllowed }));
  }
  throw new Error('the match did not finish');
}

describe('hand cricket', () => {
  it('different numbers score; same number is out except on a free hit', () => {
    const s1 = playHand(base([{ bat: 4, bowl: 2 }]));
    expect(s1.innings[0]?.runs).toBe(4);
    expect(s1.innings[0]?.wickets).toBe(0);

    const s2 = playHand(base([{ bat: 3, bowl: 3 }]));
    expect(s2.innings[0]?.wickets).toBe(1);

    // No-ball -> free hit -> same number scores instead of out
    const s3 = playHand(
      base([
        { bat: 2, bowl: null },
        { bat: 6, bowl: 6 },
      ]),
    );
    expect(s3.innings[0]?.runs).toBe(9);
    expect(s3.innings[0]?.wickets).toBe(0);
  });

  it('batter miss deducts 5 (floor 0) and counts the ball', () => {
    const s = playHand(
      base([
        { bat: 2, bowl: 1 },
        { bat: null, bowl: 4 },
      ]),
    );
    expect(s.innings[0]?.runs).toBe(0);
    expect(s.innings[0]?.legalBalls).toBe(2);
  });

  it('4 and 6 can each be used at most twice per over per owner', () => {
    const s = playHand(
      base([
        { bat: 4, bowl: 1 },
        { bat: 4, bowl: 2 },
        { bat: 6, bowl: 1 },
        { bat: 6, bowl: 2 },
      ]),
    );
    expect(s.next?.batAllowed).toEqual([1, 2, 3]);
    expect(s.next?.bowlAllowed).toEqual([1, 2, 3, 4, 6]);
  });

  it('completes a full match with sound scorecard', () => {
    const r = fill(base([]), (n, a) => ({
      bat: handPick(11, 2 * n, a.bat),
      bowl: handPick(11, 2 * n + 1, a.bowl),
    }));
    expect(r.done).toBe(true);
    expect(r.result).toBeDefined();
    if (r.result) expect(scorecardProblems(r.result)).toEqual([]);
  });

  it('tied match after 3 Super Overs is decided by coin toss', () => {
    const same = (_n: number, a: { bat: HandPick[]; bowl: HandPick[] }): HandBall => {
      const x = a.bat.find((v) => a.bowl.includes(v)) ?? 1;
      return { bat: x, bowl: x };
    };
    const r = fill(base([]), same);
    expect(r.done).toBe(true);
    expect(r.result?.result.kind).toBe('TIE');
    if (r.result?.result.kind === 'TIE') {
      expect(r.result.result.decidedBy).toBe('COIN');
    }
    expect(coinToss(7)).toMatch(/HEADS|TAILS/);
  });

  it('every finished match passes the scorecard checks: missed balls, penalties, Super Overs', () => {
    let penalties = 0;
    let superOvers = 0;
    for (let seed = 1; seed <= 400; seed++) {
      let streak = 0;
      const s = fill(base([], { seed }), (n, a) => {
        const bat = handPick(seed, n * 2, a.bat);
        const bowl = handPick(seed, n * 2 + 1, a.bowl);
        const missBowl = streak < 2 && (seed * 7 + n) % 19 === 0;
        streak = missBowl ? streak + 1 : 0;
        return { bat: (seed + n) % 9 === 0 ? null : bat, bowl: missBowl ? null : bowl };
      });
      const m = s.result;
      if (!m) throw new Error('no result');
      expect(scorecardProblems(m)).toEqual([]);
      if (m.innings.some((i) => i.penalty)) penalties++;
      if (m.superOvers.length) superOvers++;
    }
    expect(penalties).toBeGreaterThan(0);
    expect(superOvers).toBeGreaterThan(0);
  });
});

describe('an owner who stops answering', () => {
  const played: HandBall = { bat: 1, bowl: 2 };
  const missed = (...ids: number[]): HandBall => ({ bat: null, bowl: 2, missed: ids });

  it('is away after two missed balls in a row, and back with the next one he plays', () => {
    expect(handAway([], HOME)).toBe(false);
    expect(handAway([played, missed(HOME)], HOME)).toBe(false);
    expect(handAway([missed(HOME), played], HOME)).toBe(false);
    expect(handAway([missed(HOME), missed(HOME)], HOME)).toBe(true);
    expect(handAway([missed(HOME), missed(HOME)], AWAY)).toBe(false);
    expect(handAway([missed(HOME), missed(HOME), played], HOME)).toBe(false);
  });

  it('coming back changes no ball, and nothing for the other owner', () => {
    const balls = [missed(HOME, AWAY), missed(HOME, AWAY)];
    const back = handBack(balls, HOME);
    expect(handAway(back, HOME)).toBe(false);
    expect(handAway(back, AWAY)).toBe(true);
    expect(playHand(base(back)).innings).toEqual(playHand(base(balls)).innings);
  });
});

describe('a quick match (docs/adr/0072)', () => {
  it('5 overs a side, and nobody bowls more than one', () => {
    const s = fill(base([], { overs: 5, seed: 11 }), (n, a) => ({
      bat: handPick(3, n * 2, a.bat),
      bowl: handPick(3, n * 2 + 1, a.bowl),
    }));
    const long = fill(base([], { overs: 5 }), () => ({ bat: 1, bowl: 2 }));
    for (const inn of [...(s.result?.innings ?? []), ...(long.result?.innings ?? [])]) {
      expect(inn.legalBalls).toBeLessThanOrEqual(30);
      for (const b of inn.bowling) expect(b.legalBalls).toBeLessThanOrEqual(6);
    }
    expect(long.innings[0]?.legalBalls).toBe(30);
    expect(long.innings[0]?.runs).toBe(30);
  });
});

describe('changes during a hand cricket match (docs/adr/0081)', () => {
  const dot: HandBall = { bat: 2, bowl: 1 };
  const out: HandBall = { bat: 1, bowl: 1 };
  const order = home.battingOrder.map((p) => p.playerId);
  // Both real sides with five more real players as substitutes: a batter, a keeper, an all-rounder and
  // two who bowl; one of them from overseas.
  const abroad = REAL_PLAYERS.filter((p) => p.isOverseas && p.role === 'PACE');
  const bench = (t: TeamSheet, k: number): TeamSheet => {
    const more = realTeams(2)[k] as TeamSheet;
    const at = (i: number) => more.battingOrder[i] as TeamSheet['battingOrder'][number];
    const o = { playerId: abroad[k]?.playerId as number, bat: 50, bowl: 50, isOverseas: true };
    return {
      ...t,
      substitutes: [at(0), at(4), at(5), at(9), o],
      bowlers: [...t.bowlers, at(5).playerId, at(9).playerId, o.playerId],
    };
  };
  const both = [bench(home, 0), bench(away, 1)] as const;
  const withSubs = both[0];
  const xi = withSubs.battingOrder.map((p) => p.playerId);
  const team = (s: ReturnType<typeof playHand>, id = HOME) =>
    s.next?.teams.find((t) => t.franchiseId === id);
  const play = (balls: HandBall[], over: Partial<HandInput> = {}) =>
    playHand(base(balls, { home: withSubs, ...over }));

  it('the owner chooses who comes in next, also after the wicket', () => {
    const last = order.at(-1) as number;
    const early = playHand(
      base([dot, out], { changes: [{ ball: 1, franchiseId: HOME, order: [last] }] }),
    );
    expect(early.next?.striker).toBe(last);
    const late = playHand(
      base([dot, out], { changes: [{ ball: 2, franchiseId: HOME, order: [last] }] }),
    );
    expect(late.next?.striker).toBe(last);
    // Once he has faced a ball he stays.
    const tooLate = playHand(
      base([dot, out, dot], { changes: [{ ball: 3, franchiseId: HOME, order: [last] }] }),
    );
    expect(tooLate.next?.striker).toBe(order[2]);
    expect(team(tooLate)?.waiting[0]).toBe(last);
  });

  it('nobody else can be put in, and nobody is lost', () => {
    const s = playHand(
      base([dot, dot], {
        changes: [{ ball: 1, franchiseId: HOME, order: [order[0] as number, 999_999] }],
      }),
    );
    expect(team(s)?.waiting).toEqual(order.slice(2));
  });

  it('the side to bat second may change its openers until its first ball', () => {
    const theirs = away.battingOrder.map((p) => p.playerId);
    const s = playHand(base([dot], { overs: 1 }));
    expect(team(s, AWAY)?.waiting).toEqual(theirs);
    const balls = Array<HandBall>(6).fill(dot);
    const second = playHand(
      base(balls, {
        overs: 5,
        changes: [{ ball: 2, franchiseId: AWAY, order: [...theirs].reverse() }],
        toss: { winner: HOME, choseTo: 'BAT' },
      }),
    );
    expect(team(second, AWAY)?.waiting[0]).toBe(theirs.at(-1));
  });

  it('the Impact Player comes on at an over start or after a wicket, never in mid-over', () => {
    expect(team(play([]))?.impact.options.length).toBeGreaterThan(0);
    expect(team(play([dot]))?.impact.options).toEqual([]);
    const afterWicket = team(play([dot, out]))?.impact.options ?? [];
    expect(afterWicket.length).toBeGreaterThan(0);
    // The batter still in cannot be replaced; the one just out can.
    expect(afterWicket[0]?.outs).not.toContain(xi[1]);
    expect(afterWicket[0]?.outs).toContain(xi[0]);
  });

  it('he takes the place of a batter still to come, or goes in last for one who is out', () => {
    const o = team(play([dot, out]))?.impact.options[0] as { in: number; outs: number[] };
    const change = (goes: number) => [
      { ball: 2, franchiseId: HOME, impact: { in: o.in, out: goes } },
    ];
    const next = play([dot, out], { changes: change(xi[2] as number) });
    expect(next.next?.striker).toBe(o.in);
    expect(team(next)?.impact).toEqual({ used: { in: o.in, out: xi[2] }, options: [] });
    const last = play([dot, out], { changes: change(xi[0] as number) });
    expect(last.next?.striker).toBe(xi[2]);
    expect(team(last)?.waiting.at(-1)).toBe(o.in);
  });

  it('only one Impact Player a side, and a swap at the wrong moment does nothing', () => {
    const [one, two] = team(play([]))?.impact.options ?? [];
    const s = play([dot], {
      changes: [
        { ball: 0, franchiseId: HOME, impact: { in: one?.in as number, out: xi[10] as number } },
        { ball: 0, franchiseId: HOME, impact: { in: two?.in as number, out: xi[9] as number } },
      ],
    });
    expect(team(s)?.impact.used?.in).toBe(one?.in);
    const mid = play([dot], {
      changes: [
        { ball: 1, franchiseId: HOME, impact: { in: one?.in as number, out: xi[10] as number } },
      ],
    });
    expect(team(mid)?.impact.used).toBeNull();
  });

  it('whole matches with random legal changes keep to the rules, the same every time', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const changes: HandInput['changes'] = [];
      const balls: HandBall[] = [];
      const input: HandInput = {
        seed,
        home: both[0],
        away: both[1],
        toss: { winner: HOME, choseTo: seed % 2 ? 'BAT' : 'BOWL' },
        balls,
        changes,
        overs: seed % 3 ? 5 : 20,
      };
      const rng = (n: number, k: number) => ((seed * 7919 + n * 104_729 + k * 31) >>> 3) % 97;
      for (let n = 0; n < 700; n++) {
        let s = playHand(input);
        if (s.done) break;
        for (const t of s.next?.teams ?? []) {
          const o = t.impact.options[rng(n, 1) % Math.max(1, t.impact.options.length)];
          if (o && rng(n, t.franchiseId) < 20) {
            const swap = { in: o.in, out: o.outs[rng(n, 2) % o.outs.length] as number };
            changes.push({ ball: balls.length, franchiseId: t.franchiseId, impact: swap });
            // What the owner was offered is what happens.
            const now = playHand(input).next?.teams.find((x) => x.franchiseId === t.franchiseId);
            expect(now?.impact.used).toEqual(swap);
          }
          if (rng(n, 5) < 10)
            changes.push({
              ball: balls.length,
              franchiseId: t.franchiseId,
              order: [...t.waiting].reverse(),
            });
        }
        s = playHand(input);
        const next = s.next as NonNullable<typeof s.next>;
        expect(next.striker).not.toBe(next.nonStriker);
        balls.push({
          bat: next.batAllowed[rng(n, 3) % next.batAllowed.length] as HandPick,
          bowl: next.bowlAllowed[rng(n, 4) % next.bowlAllowed.length] as HandPick,
        });
      }
      const done = playHand(input);
      expect(done.done).toBe(true);
      expect(
        scorecardProblems(done.result as NonNullable<typeof done.result>).filter(
          (p) => input.overs === 20 || !/ended early/.test(p),
        ),
      ).toEqual([]);
      const lines = done.result?.innings.flatMap((i) => i.batting.map((b) => b.playerId)) ?? [];
      expect(new Set(lines).size).toBe(lines.length);
      expect(playHand(input)).toEqual(done);
    }
  });
});

describe('stars (docs/adr/0085)', () => {
  const striker = home.battingOrder[0]?.playerId as number;
  const bowler = playHand(base([])).next?.bowler as number;
  const star = (playerId: number, bonus: 'BAT' | 'BOWL' | 'BOTH') => ({
    stars: [{ playerId, bonus }],
  });

  it('a star batter’s first out does not count, his second does', () => {
    const out: HandBall = { bat: 3, bowl: 3 };
    const one = playHand(base([out], star(striker, 'BAT')));
    expect(one.innings[0]).toMatchObject({ runs: 0, wickets: 0, legalBalls: 1 });
    expect(one.next?.striker).toBe(striker);
    expect(one.lastEvent?.dropped).toBe(true);
    expect(one.starsUsed).toEqual([striker]);
    expect(playHand(base([out, out], star(striker, 'BAT'))).innings[0]?.wickets).toBe(1);
  });

  it('a danger ball: his number and the ones beside it are out, once', () => {
    const at = (bat: HandPick, bowl: HandPick, extra: Partial<HandBall> = { danger: true }) =>
      playHand(base([{ bat, bowl, ...extra }], star(bowler, 'BOWL')));
    const outOn = (bowl: HandPick) =>
      ([1, 2, 3, 4, 6] as const).filter((bat) => at(bat, bowl).innings[0]?.wickets === 1);
    expect([outOn(1), outOn(3), outOn(4), outOn(6)]).toEqual([
      [1, 2],
      [2, 3, 4],
      [3, 4, 6],
      [4, 6],
    ]);
    expect(at(2, 3, {}).innings[0]).toMatchObject({ wickets: 0, runs: 2 });
    const ball: HandBall = { bat: 6, bowl: 1, danger: true };
    const twice = playHand(base([ball, { bat: 2, bowl: 3, danger: true }], star(bowler, 'BOWL')));
    expect(twice.innings[0]).toMatchObject({ wickets: 0, runs: 8 });
    expect(twice.next?.danger).toBe(false);
  });

  it('nobody else has one, and not on a free hit', () => {
    const free = (extra: Partial<HandInput>) =>
      playHand(
        base(
          [
            { bat: 1, bowl: null },
            { bat: 2, bowl: 3, danger: true },
          ],
          extra,
        ),
      );
    expect(playHand(base([{ bat: 2, bowl: 3, danger: true }])).innings[0]?.wickets).toBe(0);
    expect(free(star(bowler, 'BOWL')).innings[0]?.wickets).toBe(0);
    expect(free(star(bowler, 'BOWL')).starsUsed).toEqual([]);
    expect(playHand(base([], star(bowler, 'BAT'))).next?.danger).toBe(false);
  });

  it('a star batter survives a danger ball; both bonuses are gone', () => {
    const s = playHand(
      base([{ bat: 2, bowl: 3, danger: true }], {
        stars: [
          { playerId: striker, bonus: 'BOTH' },
          { playerId: bowler, bonus: 'BOTH' },
        ],
      }),
    );
    expect(s.innings[0]?.wickets).toBe(0);
    expect([...s.starsUsed].sort()).toEqual([striker, bowler].sort());
  });

  it('whole matches with stars on both sides keep to the scorecard’s rules', () => {
    const three = (t: TeamSheet): NonNullable<HandInput['stars']> => [
      { playerId: t.battingOrder[0]?.playerId as number, bonus: 'BAT' },
      { playerId: t.battingOrder[5]?.playerId as number, bonus: 'BOTH' },
      { playerId: t.battingOrder[9]?.playerId as number, bonus: 'BOWL' },
    ];
    for (let seed = 1; seed <= 30; seed++) {
      const s = fill(base([], { seed, stars: [...three(home), ...three(away)] }), (n, a) => ({
        bat: handPick(seed, 2 * n, a.bat),
        bowl: handPick(seed, 2 * n + 1, a.bowl),
        danger: n % 7 === 0,
      }));
      expect(scorecardProblems(s.result as NonNullable<typeof s.result>)).toEqual([]);
      expect(new Set(s.starsUsed).size).toBe(s.starsUsed.length);
    }
  });
});
