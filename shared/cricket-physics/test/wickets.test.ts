// Run out, caught and bowled, LBW and its review, the pitch, and the player's own field (docs/adr/0106).
import { describe, expect, it } from 'vitest';
import {
  atStumps,
  BALL_KINDS,
  ballPath,
  comesTo,
  type Delivery,
  FIELD_PLANS,
  FIELDERS,
  fieldProblem,
  greenOf,
  kphOf,
  pickOf,
  placedAt,
  placeName,
  playTimed,
  playTimedMatch,
  SURFACES,
  type Surface,
  speedsOf,
  TIMED,
  type TimedBall,
  type TimedInput,
  type TimedTeams,
  timedCard,
  track,
  verdict,
} from '../src/index';

const man = (id: number, role: 'BAT' | 'PACE' | 'SPIN') => ({ id, role, star: false });
const teams: TimedTeams = {
  YOU: { bat: [1, 2, 3, 4].map((n) => man(n, 'BAT')), bowl: [man(5, 'PACE'), man(6, 'SPIN')] },
  COMPUTER: {
    bat: [11, 12, 13, 14].map((n) => man(n, 'BAT')),
    bowl: [man(15, 'PACE'), man(16, 'SPIN')],
  },
};
/** Plays on, and calls `see` after every ball with the inputs so far. */
function matches(
  n: number,
  see: (b: TimedBall, inputs: readonly TimedInput[], seed: number) => void,
  extra: { surface?: Surface; field?: readonly { aim: number; far: number }[]; review?: true } = {},
) {
  const { surface = 'NORMAL', field, review } = extra;
  for (let seed = 1; seed <= n; seed++) {
    const inputs: TimedInput[] = [];
    for (let k = 0; k < 60; k++) {
      const s = playTimed(seed * 7919, 'YOU', inputs, 'NORMAL', teams, surface);
      if (s.log.length) see(s.log.at(-1) as TimedBall, inputs, seed * 7919);
      if (!s.next) break;
      const r = (k * 131 + seed * 37) % 100;
      inputs.push({
        ...(review ? { review } : {}),
        ...(s.next.batting === 'YOU'
          ? {
              bat:
                r < 25
                  ? null
                  : {
                      shot: r % 2 ? ('BIG' as const) : ('GROUND' as const),
                      way: s.next.delivery?.line ?? ('RIGHT' as const),
                      aim: (r % 3) * 15 - 15,
                      deltaMs: r * 5 - 250,
                    },
            }
          : {
              bowl: {
                kind: BALL_KINDS[k % 4] ?? 'FAST',
                length: 'GOOD' as const,
                meter: 5,
                at: { x: (k % 24) - 22, len: 250 + r * 5 },
                ...(field ? { field } : {}),
              },
            }),
      });
    }
  }
}

describe('the ways to be out', () => {
  it('all of them happen, and only a missed ball is an appeal for LBW', () => {
    const seen = new Map<string, number>();
    matches(250, (b) => {
      const k = b.out ? `${b.out}${b.own ? ' own' : ''}` : 'no';
      seen.set(k, (seen.get(k) ?? 0) + 1);
      if (b.lbw) {
        expect(b.shot === null || b.timing === 'MISSED').toBe(true);
        expect(b.runs).toBe(0);
        expect(b.delivery.length).not.toBe('SHORT');
      }
      if (b.out === 'LBW') expect(b.lbw).toBeDefined();
      if (b.own) expect(Math.abs(b.aim ?? 99)).toBeLessThanOrEqual(20);
      if (b.out === 'RUN_OUT') expect([0, 1]).toContain(b.runs);
    });
    for (const how of ['BOWLED', 'CAUGHT', 'CAUGHT own', 'LBW', 'RUN_OUT'])
      expect(seen.get(how) ?? 0, how).toBeGreaterThan(8);
    // A run out is rare next to a catch.
    expect(seen.get('RUN_OUT') ?? 0).toBeLessThan((seen.get('CAUGHT') ?? 0) / 3);
  });

  it('a run out: not the bowler’s wicket; going for the first his partner faces, for the second the new man', () => {
    let [first, second] = [0, 0];
    matches(250, (b, inputs, seed) => {
      if (b.out !== 'RUN_OUT' || b.innings !== 1) return;
      const s = playTimed(seed, 'YOU', inputs, 'NORMAL', teams);
      const card = timedCard(s.log, 1);
      const own = s.log.filter((x) => x.innings === 1 && x.out && x.out !== 'RUN_OUT').length;
      expect([...card.bowl.values()].reduce((n, x) => n + x.wickets, 0)).toBe(own);
      expect(card.bat.get(b.batter as number)?.out).toBe(true);
      const over = s.log.filter((x) => x.innings === 1 && !x.wide).length % 6 === 0;
      if (s.next?.innings !== 1 || over) return;
      const known = new Set(s.log.map((x) => x.batter));
      const isNew = !known.has(s.next.striker) && s.next.striker !== 2;
      if (b.runs === 0) first++;
      else second++;
      expect(s.next.striker).not.toBe(b.batter);
      if (b.runs === 1) expect(isNew || !known.has(s.next.striker)).toBe(true);
    });
    expect(first).toBeGreaterThan(3);
    expect(second).toBeGreaterThan(3);
  });
});

describe('leg before, and the review', () => {
  it('pitched outside leg or missing the stumps is never out; hitting them in line is', () => {
    const t = { pitched: 'LINE', impact: 'LINE', stumps: 'HITTING' } as const;
    expect(verdict(t)).toBe('OUT');
    expect(verdict({ ...t, pitched: 'OFF' })).toBe('OUT');
    expect(verdict({ ...t, pitched: 'LEG' })).toBe('NOT_OUT');
    expect(verdict({ ...t, impact: 'OFF' })).toBe('NOT_OUT');
    expect(verdict({ ...t, stumps: 'MISSING' })).toBe('NOT_OUT');
    expect(verdict({ ...t, stumps: 'CALL' })).toBe('CALL');
    // Outside off and no shot offered counts as in line.
    const wide = { kind: 'FAST', length: 'GOOD', at: { x: 2, len: 500 } } as const;
    expect(track(wide, true).impact).toBe('LINE');
    const wider = { ...wide, at: { x: 26, len: 600 } };
    expect(track(wider, true).impact).toBe('OFF');
    expect(track(wider, false).impact).toBe('LINE');
  });

  it('follows the ball on: straight on from the bat, down from its height', () => {
    const p = pickOf({ kind: 'FAST', length: 'GOOD', at: { x: -8, len: 500 } });
    const end = atStumps(p);
    expect(Math.abs(end.x)).toBeLessThan(15);
    expect(end.y).toBeGreaterThan(20);
    expect(atStumps({ ...p, lengthM: 9 }).y).toBeGreaterThan(end.y);
  });

  it('asking turns a wrong decision round and keeps the review; an umpire’s call stays; one a side is all', () => {
    let [turned, kept, lost, theirs] = [0, 0, 0, 0];
    const left = new Map<string, number>();
    matches(
      250,
      (b, _inputs, seed) => {
        const x = b.lbw;
        if (!x) return;
        const key = `${seed} ${b.innings} `;
        if (x.may) expect(left.get(key + x.may) ?? 1).toBe(1);
        if (x.may === 'YOU') expect(x.review?.by).toBe('YOU');
        if (!x.review) {
          expect(b.out === 'LBW').toBe(x.given);
          return;
        }
        if (x.review.by === 'COMPUTER') theirs++;
        const v = verdict(x);
        expect(x.review.out).toBe(v === 'CALL' ? x.given : v === 'OUT');
        expect(b.out === 'LBW').toBe(x.review.out);
        expect(x.review.kept).toBe(v === 'CALL' || x.review.out !== x.given);
        if (x.review.out !== x.given) turned++;
        else if (v === 'CALL') kept++;
        else {
          lost++;
          left.set(key + x.review.by, 0);
        }
      },
      { review: true },
    );
    for (const n of [turned, kept, lost, theirs]) expect(n).toBeGreaterThan(0);
  });

  it('not asking leaves it as the umpire said, and moves no later ball', () => {
    matches(60, (b, inputs, seed) => {
      if (b.lbw?.may !== 'YOU') return;
      const before = playTimed(seed, 'YOU', inputs, 'NORMAL', teams);
      const asked = playTimed(
        seed,
        'YOU',
        [...inputs.slice(0, -1), { ...(inputs.at(-1) as TimedInput), review: true }],
        'NORMAL',
        teams,
      );
      expect(asked.log.length).toBe(before.log.length);
      expect(asked.log.slice(0, -1)).toEqual(before.log.slice(0, -1));
      expect(asked.log.at(-1)?.lbw?.review).not.toBeNull();
    });
  });
});

describe('the pitch', () => {
  it('green swings and seams more, dry turns more, flat does less of both', () => {
    const move = (kind: 'FAST' | 'LEG_BREAK', on?: Exclude<Surface, 'NORMAL'>) =>
      Math.abs(
        pickOf({ kind, length: 'GOOD', at: { x: 0, len: 600 }, ...(on ? { on } : {}) }).movementCm,
      );
    expect(move('FAST', 'GREEN')).toBeGreaterThan(move('FAST') + 3);
    expect(move('FAST', 'FLAT')).toBeLessThan(move('FAST'));
    expect(move('LEG_BREAK', 'DRY')).toBeGreaterThan(move('LEG_BREAK') + 5);
    expect(move('LEG_BREAK', 'FLAT')).toBeLessThan(move('LEG_BREAK') - 5);
    // A ball at the stumps can still be bowled on all of them.
    for (const on of ['FLAT', 'GREEN', 'DRY'] as const)
      expect(comesTo({ kind: 'FAST', length: 'GOOD', at: { x: 0, len: 600 }, on })).not.toBeNull();
  });
  it('more runs on a flat one than on any other', () => {
    const runs = SURFACES.map((surface) => {
      let [r, n] = [0, 0];
      matches(
        200,
        (b) => {
          r += b.runs;
          n++;
          expect(b.delivery.on).toBe(surface === 'NORMAL' ? undefined : surface);
        },
        { surface },
      );
      return r / n;
    });
    const [normal, flat, green] = runs as [number, number, number, number];
    expect(flat).toBe(Math.max(...runs));
    expect(green).toBeLessThan(normal);
  });
});

describe('the player’s own field', () => {
  it('ready-made ones are allowed; ten men, six deep or somebody in the stands are not', () => {
    for (const plan of Object.values(FIELD_PLANS)) expect(fieldProblem(plan)).toBeNull();
    expect(fieldProblem([...FIELDERS, { aim: 0, far: 30 }])).toMatch(/Nine/);
    expect(fieldProblem(FIELDERS.map((f, i) => (i === 0 ? { ...f, far: 50 } : f)))).toMatch(/deep/);
    expect(fieldProblem(FIELDERS.map((f, i) => (i === 0 ? { ...f, far: 90 } : f)))).toMatch(/rope/);
    expect(
      fieldProblem(FIELDERS.map((f, i) => (i < 3 ? { aim: -110 - i * 9, far: 22 } : f))),
    ).toMatch(/behind square/);
  });
  it('a man dropped anywhere ends inside the rope and off the pitch, and his place has a name', () => {
    for (let x = -90; x <= 90; x += 9)
      for (let y = -90; y <= 100; y += 10) {
        const p = placedAt(x, y);
        expect(
          fieldProblem([p, ...FIELDERS.slice(0, 3), ...FIELDERS.slice(0, 5)]) ?? '',
        ).not.toMatch(/rope|Whole/);
        expect(placeName(p.aim, p.far)).not.toBe('');
      }
    expect(placeName(160, 13)).toBe('Slip');
    expect(placeName(-62, 24)).toBe('Midwicket');
    expect(placeName(10, 63)).toBe('Long-off');
  });
  it('it is where they stand, it stays for the innings, and a forbidden one is not set', () => {
    const play = (field: readonly { aim: number; far: number }[]) => {
      const inputs: TimedInput[] = [];
      for (let k = 0; k < 2; k++)
        inputs.push({
          bowl: { kind: 'FAST', length: 'GOOD', meter: 0, ...(k ? {} : { field }) },
        });
      return playTimed(5, 'COMPUTER', inputs, 'NORMAL', teams).next?.field;
    };
    expect(play(FIELD_PLANS.ATTACK)).toEqual(FIELD_PLANS.ATTACK);
    expect(play(FIELD_PLANS.ATTACK.slice(1))).toEqual(FIELDERS);
  });
  it('slips take edges; five on the rope save runs', () => {
    const of = (field: readonly { aim: number; far: number }[]) => {
      let [slips, runs] = [0, 0];
      matches(
        250,
        (b) => {
          if (b.batting !== 'COMPUTER') return;
          runs += b.runs;
          if (b.edge && b.out === 'CAUGHT') slips++;
        },
        { field },
      );
      return { slips, runs };
    };
    const [attack, defend] = [of(FIELD_PLANS.ATTACK), of(FIELD_PLANS.DEFEND)];
    expect(attack.slips).toBeGreaterThan(defend.slips + 10);
    expect(defend.runs).toBeLessThan(attack.runs);
  });
});

describe('the bowler’s speed, and how much it swings or spins', () => {
  const at = { x: 0, len: 600 };
  it('left alone it is the ball as before', () => {
    for (const kind of BALL_KINDS) {
      const d = { kind, length: 'GOOD', at } as const;
      expect(pickOf({ ...d, kph: kphOf(d), much: 100 })).toEqual(pickOf(d));
      expect(greenOf(kind)).toBe(TIMED.green);
    }
  });
  it('more on it moves more, none of it goes straight; a slower spinner turns it more', () => {
    const swing = (much: number) =>
      pickOf({ kind: 'OUTSWING', length: 'GOOD', at, much }).swingCm ?? 0;
    expect(swing(150)).toBeGreaterThan(swing(100));
    expect(swing(50)).toBeLessThan(swing(100));
    expect(swing(0)).toBe(0);
    const spin = (kph: number) =>
      Math.abs(pickOf({ kind: 'LEG_BREAK', length: 'GOOD', at, kph, much: 80 }).movementCm);
    expect(spin(74)).toBeGreaterThan(spin(92));
    expect(pickOf({ kind: 'FAST', length: 'GOOD', at, kph: 150 }).paceKph).toBe(150);
  });
  it('every setting is a ball that can be bowled; past the limits it is held at them', () => {
    const play = (kph: number, much: number) =>
      playTimed(3, 'COMPUTER', [
        { bowl: { kind: 'SPIN', length: 'GOOD', meter: 0, at, kph, much } },
      ]).log[0]?.delivery;
    for (const kind of [
      'FAST',
      'SLOWER',
      'OUTSWING',
      'FLIGHTED',
      'LEG_BREAK',
      'QUICKER',
    ] as const) {
      const [lo, hi] = speedsOf(kind);
      expect(lo).toBeGreaterThanOrEqual(70);
      expect(hi).toBeLessThanOrEqual(150);
      for (const kph of [lo, hi])
        for (const much of [0, 150]) {
          const p = pickOf({ kind, length: 'GOOD', at, kph, much });
          expect(Math.abs(p.movementCm)).toBeLessThanOrEqual(40);
          expect(greenOf(kind, kph, much)).toBeGreaterThanOrEqual(6);
          expect(greenOf(kind, kph, much)).toBeLessThan(TIMED.yellow);
        }
    }
    expect(play(200, 900)).toMatchObject({ kph: 94, much: 150 });
    expect(play(10, -5)).toMatchObject({ kph: 76, much: 0 });
  });
  it('the green narrows for more pace and more swing: a stop that was green is only yellow', () => {
    const meter = (kph?: number, much?: number) =>
      playTimed(3, 'COMPUTER', [
        {
          bowl: {
            kind: 'FAST',
            length: 'GOOD',
            meter: 16,
            at,
            ...(kph ? { kph } : {}),
            ...(much ? { much } : {}),
          },
        },
      ]).log[0]?.meter;
    expect(meter()).toBe('GREEN');
    expect(meter(150)).toBe('YELLOW');
    expect(greenOf('OUTSWING', 134, 150)).toBeLessThan(greenOf('OUTSWING', 134, 100));
    expect(greenOf('OUTSWING', 134, 0)).toBeGreaterThan(greenOf('OUTSWING', 134, 100));
  });
  it('on the spot, quicker costs him runs, and a change of pace more than one pace all the time', () => {
    const runs = (kph: (n: number) => number, meter = 0) => {
      let [r, n] = [0, 0];
      for (let seed = 1; seed <= 500; seed++) {
        const inputs: TimedInput[] = [];
        for (let k = 0; k < 14; k++) {
          const s = playTimed(seed * 7919, 'COMPUTER', inputs);
          if (s.next?.innings !== 1) break;
          inputs.push({ bowl: { kind: 'FAST', length: 'GOOD', meter, at, kph: kph(k) } });
        }
        const first = playTimed(seed * 7919, 'COMPUTER', inputs).innings[0];
        r += first?.runs ?? 0;
        n += first?.balls ?? 0;
      }
      return r / n;
    };
    const usual = runs(() => 140);
    expect(runs(() => 150)).toBeLessThan(usual);
    expect(runs((k) => (k % 2 ? 150 : 130))).toBeLessThan(usual);
    // Off green because he tried too much, it is no gain.
    expect(runs(() => 150, 16)).toBeGreaterThan(runs(() => 150));
  });
  it('nobody says how near it came: the more he tries the oftener it misses its spot', () => {
    const on = (kph: number, much: number) => {
      let green = 0;
      for (let seed = 1; seed <= 600; seed++)
        green += Number(
          playTimed(seed * 7919, 'COMPUTER', [
            { bowl: { kind: 'OUTSWING', length: 'GOOD', at, kph, much } },
          ]).log[0]?.meter === 'GREEN',
        );
      return green / 600;
    };
    const [least, usual, most] = [on(122, 0), on(134, 100), on(146, 150)];
    expect(least).toBeGreaterThan(usual);
    expect(usual).toBeGreaterThan(0.8);
    expect(most).toBeLessThan(usual - 0.12);
    expect(most).toBeGreaterThan(0.5);
  });
});

describe('over and around the wicket', () => {
  const at = { x: 0, len: 600 };
  const start = (d: Partial<Delivery>) =>
    Math.sign(ballPath(pickOf({ kind: 'FAST', length: 'GOOD', at, ...d }))[0]?.[0] ?? 0);
  it('comes from the other side of the stumps, for either arm and either batter, to the same spot', () => {
    for (const how of [{}, { left: true }, { flip: true }, { left: true, flip: true }]) {
      expect(start({ ...how, round: true })).toBe(-start(how));
      const path = ballPath(pickOf({ kind: 'FAST', length: 'GOOD', at, ...how, round: true }));
      const low = path.reduce((a, b) => (b[1] < a[1] ? b : a));
      expect(Math.abs(low[0])).toBeLessThan(0.06);
    }
  });
  it('is the ball he asked for, and another angle is not the same ball again', () => {
    const one = { bowl: { kind: 'FAST', length: 'GOOD', meter: 0, at, round: true } } as const;
    expect(playTimed(3, 'COMPUTER', [one]).log[0]?.delivery.round).toBe(true);
    const wickets = (turns: boolean) => {
      let w = 0;
      for (let seed = 1; seed <= 500; seed++) {
        const inputs: TimedInput[] = [];
        for (let k = 0; k < 14; k++) {
          if (playTimed(seed * 7919, 'COMPUTER', inputs).next?.innings !== 1) break;
          inputs.push({
            bowl: {
              kind: 'FAST',
              length: 'GOOD',
              meter: 0,
              at,
              ...(turns && k % 2 ? { round: true } : {}),
            },
          });
        }
        w += playTimed(seed * 7919, 'COMPUTER', inputs).innings[0]?.wickets ?? 0;
      }
      return w;
    };
    expect(wickets(true)).toBeGreaterThan(wickets(false));
  });
});

describe('longer matches, and two people (docs/adr/0110)', () => {
  const eleven = (from: number): TimedTeams['YOU'] => {
    const bat = Array.from({ length: 11 }, (_, i) => man(from + i, i < 6 ? 'BAT' : 'PACE'));
    return { bat, bowl: bat.slice(6) };
  };
  const sides = { YOU: eleven(100), COMPUTER: eleven(200) };
  const ball = (n: number): TimedInput => ({
    bowl:
      n % 9 === 4
        ? 'COMPUTER'
        : {
            kind: n % 2 ? 'OUTSWING' : 'FAST',
            length: 'GOOD',
            at: { x: 10, len: 560 + (n % 3) * 60 },
            bowler: 106 + (n % 5),
            ...(n === 3 ? { field: FIELD_PLANS.ATTACK } : {}),
          },
    bat:
      n % 7 === 5
        ? 'COMPUTER'
        : { shot: 'BIG', way: 'RIGHT', deltaMs: ((n * 31) % 200) - 100, aim: (n * 17) % 90 },
    ...(n % 2 ? { review: true } : {}),
  });
  it('looks the same from both ends: each owner is YOU on his own screen', () => {
    const swap = (x: unknown): unknown =>
      JSON.parse(
        JSON.stringify(x).replaceAll(/"(YOU|COMPUTER)"/g, (_, w) =>
          w === 'YOU' ? '"COMPUTER"' : '"YOU"',
        ),
      );
    for (let seed = 1; seed < 60; seed++) {
      const inputs = Array.from({ length: 90 }, (_, n) => ball(n + seed));
      const one = { seed, inputs, rules: { overs: 5, wickets: 10, both: true } };
      const a = playTimedMatch({ ...one, batsFirst: 'YOU', teams: sides });
      const b = playTimedMatch({
        ...one,
        batsFirst: 'COMPUTER',
        teams: { YOU: sides.COMPUTER, COMPUTER: sides.YOU },
      });
      expect(a.winner).not.toBeNull();
      // Words in capitals in the state are sides (the bats and balls sent are not in it).
      expect(swap(b.parts.map((p) => [p.innings, p.log, p.result]))).toEqual(
        a.parts.map((p) => JSON.parse(JSON.stringify([p.innings, p.log, p.result]))),
      );
    }
  });
  it('nobody bowls more than a fifth of the overs, nor two running', () => {
    const inputs = Array.from({ length: 90 }, (_, n) => ball(n));
    const { parts } = playTimedMatch({
      seed: 4,
      batsFirst: 'YOU',
      inputs,
      teams: sides,
      rules: { overs: 5, wickets: 10, both: true },
    });
    for (const no of [1, 2]) {
      const log = (parts[0]?.log ?? []).filter((b) => b.innings === no);
      const by = new Map(log.map((b) => [b.over, b.bowler]));
      expect(new Set(by.values()).size).toBe(by.size);
    }
  });
});

describe('who opens, and who comes in next (docs/adr/0111)', () => {
  const bat = Array.from({ length: 11 }, (_, i) => man(101 + i, i < 6 ? 'BAT' : 'PACE'));
  const sides = { YOU: { bat, bowl: bat.slice(6) }, COMPUTER: { bat, bowl: bat.slice(6) } };
  const rules = { overs: 5, wickets: 10 };
  const play = (inputs: TimedInput[], seed = 9) =>
    playTimed(seed, 'YOU', inputs, 'NORMAL', sides, 'NORMAL', rules);
  it('the openers named, with the first ball only; without a word the first two', () => {
    expect(play([]).next).toMatchObject({ striker: 101, partner: 102 });
    // Known before he has done anything: for the picture.
    const chosen = play([{ openers: [105, 103] }]);
    expect(chosen.next).toMatchObject({ striker: 105, partner: 103 });
    expect(chosen.next?.waiting?.slice(0, 3)).toEqual([101, 102, 104]);
    expect(play([{ openers: [105, 103], bat: null }]).log[0]).toMatchObject({
      batter: 105,
      partner: 103,
    });
    for (const openers of [[105, 105], [105, 999], [105]])
      expect(play([{ openers }]).next).toMatchObject({ striker: 101, partner: 102 });
    const late = play([{ bat: null }, { openers: [105, 103], bat: null }]);
    expect(late.log[1]?.batter).toBeLessThan(105);
  });
  it('the one named comes in at the next wicket, nobody bats twice, and the rest keep their order', () => {
    let wickets = 0;
    for (let seed = 1; seed < 60; seed++) {
      const inputs: TimedInput[] = [];
      for (let n = 0; n < 40; n++) {
        const s = play(inputs, seed);
        if (s.next?.innings !== 1) break;
        const waiting = s.next.waiting ?? [];
        const next = waiting.at(-1);
        inputs.push({ bat: null, ...(next === undefined ? {} : { next }) });
        const now = play(inputs, seed);
        if (now.next?.innings !== 1 || !now.log.at(-1)?.out || next === undefined) continue;
        wickets++;
        expect([now.next.striker, now.next.partner]).toContain(next);
        expect(now.next.waiting).toEqual(waiting.slice(0, -1));
      }
      const card = timedCard(play(inputs, seed).log, 1);
      expect([...card.bat.values()].filter((b) => b.out).length).toBeLessThanOrEqual(10);
    }
    expect(wickets).toBeGreaterThan(50);
  });
  it('somebody who is in or out already cannot come in', () => {
    const plain: TimedInput[] = Array.from({ length: 25 }, () => ({ bat: null }));
    const same = plain.map((x) => ({ ...x, next: 101 }));
    expect(play(same).log).toEqual(play(plain).log);
  });
});

describe('no-balls, free hits, the new man and the Impact Player (docs/adr/0112)', () => {
  const eleven = (from: number): TimedTeams['YOU'] => {
    const bat = Array.from({ length: 11 }, (_, i) => ({
      ...man(from + i, i < 5 ? 'BAT' : i < 8 ? 'SPIN' : 'PACE'),
      ...(i < 3 ? { overseas: true } : {}),
    }));
    return {
      bat,
      bowl: bat.slice(5),
      subs: [man(from + 20, 'PACE'), { ...man(from + 21, 'BAT'), overseas: true }],
    };
  };
  const sides = { YOU: eleven(100), COMPUTER: eleven(200) };
  const rules = { overs: 5, wickets: 10, noBalls: true };
  const play = (inputs: TimedInput[], seed = 9, first: 'YOU' | 'COMPUTER' = 'COMPUTER') =>
    playTimed(seed, first, inputs, 'NORMAL', sides, 'NORMAL', rules);
  const ball = (over = {}): TimedInput => ({
    bowl: { kind: 'FAST', length: 'GOOD', at: { x: 5, len: 600 }, kph: 140, ...over },
  });
  it('over the line: a run, the ball again, and the next one is a free hit', () => {
    let saved = 0;
    for (let seed = 1; seed < 300; seed++) {
      const one = play([ball({ overstep: true })], seed);
      const b = one.log[0] as TimedBall;
      expect(b.noball).toBe(true);
      expect(one.innings[0]).toMatchObject({ balls: 0, runs: b.runs + 1 });
      expect(one.next?.free).toBe(true);
      expect([null, 'RUN_OUT']).toContain(b.out);
      const two = play([ball({ overstep: true }), ball()], seed);
      const free = two.log[1] as TimedBall;
      expect(free.free).toBe(true);
      expect([null, 'RUN_OUT']).toContain(free.out);
      if (free.saved) saved++;
      // A wide does not use it up; a fair ball does.
      expect(two.next?.free).toBe(free.wide ? true : undefined);
      const card = timedCard(two.log, 1);
      const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
      expect(sum([...card.bowl.values()].map((x) => x.runs))).toBe(two.innings[0]?.runs);
    }
    expect(saved).toBeGreaterThan(20);
  });
  it('the computer oversteps now and then, if the match has it', () => {
    const count = (noBalls: boolean) => {
      let n = 0;
      for (let seed = 1; seed < 80; seed++) {
        const inputs: TimedInput[] = Array.from({ length: 25 }, () => ({ bat: null }));
        const s = playTimed(seed, 'YOU', inputs, 'NORMAL', sides, 'NORMAL', { ...rules, noBalls });
        n += s.log.filter((b) => b.noball).length;
      }
      return n;
    };
    expect(count(false)).toBe(0);
    expect(count(true)).toBeGreaterThan(20);
    expect(count(true)).toBeLessThan(110);
  });
  it('after a wicket, and only then, he who comes in is chosen', () => {
    let wickets = 0;
    for (let seed = 1; seed < 60; seed++) {
      const inputs: TimedInput[] = [];
      for (let n = 0; n < 30; n++) {
        const s = play(inputs, seed, 'YOU');
        if (s.next?.innings !== 1) break;
        const last = s.log.at(-1);
        expect(Boolean(s.next.choose)).toBe(Boolean(last?.out) && s.innings[0]?.wickets !== 9);
        const comes = s.next.choose?.at(-1);
        if (comes !== undefined) {
          wickets++;
          const now = play([...inputs, { comes }], seed, 'YOU').next;
          expect([now?.striker, now?.partner]).toContain(comes);
          expect(now?.choose).toBeUndefined();
        }
        inputs.push({ bat: null, ...(comes === undefined ? {} : { comes }) });
      }
    }
    expect(wickets).toBeGreaterThan(100);
    // Nobody of that name: the next in the order, and he is not asked again.
    const upTo = Array.from({ length: 30 }, (_, n) => n).find(
      (n) => play(Array(n).fill({ bat: null }), 3, 'YOU').next?.choose,
    ) as number;
    const so: TimedInput[] = Array(upTo).fill({ bat: null });
    expect(play([...so, { comes: 0 }], 3, 'YOU').next?.choose).toBeUndefined();
  });
  it('the Impact Player: once a side, between overs or after a wicket, within the limits', () => {
    const start = play([]);
    expect(start.next?.impact?.YOU?.map((o) => o.in)).toEqual([120, 121]);
    // Six bowlers for five overs: a batter for one bowler is right, for two it would not be.
    const swap = { in: 121, out: 110 };
    const now = play([{ impact: [swap] }]);
    expect(now.teams?.YOU.bowl.map((p) => p.id)).toEqual([105, 106, 107, 108, 109]);
    expect(now.teams?.YOU.bat.at(-1)?.id).toBe(121);
    expect(now.swaps).toEqual([{ side: 'YOU', ...swap, innings: 1, over: 0 }]);
    expect(now.next?.impact?.YOU).toBeUndefined();
    expect(now.next?.impact?.COMPUTER).toBeDefined();
    // In the middle of an over: nobody.
    const mid = play([ball()], 9);
    if (!mid.log[0]?.out) expect(mid.next?.impact).toBeUndefined();
    const late = play([ball(), { ...ball(), impact: [swap] }], 9);
    if (!mid.log[0]?.out) expect(late.swaps).toEqual([]);
    // A fourth man from overseas is the last there may be.
    const full = {
      YOU: { ...sides.YOU, bat: sides.YOU.bat.map((p, i) => ({ ...p, overseas: i < 4 })) },
      COMPUTER: sides.COMPUTER,
    };
    const next = playTimed(9, 'COMPUTER', [], 'NORMAL', full, 'NORMAL', rules).next;
    expect(next?.impact?.YOU?.map((o) => o.in)).toEqual([120]);
  });
  it('whoever is replaced takes no part any more, and whole matches add up', () => {
    let made = 0;
    for (let seed = 1; seed < 120; seed++) {
      const inputs: TimedInput[] = [];
      const gone = new Map<number, number>();
      for (let n = 0; n < 150; n++) {
        const s = play(inputs, seed);
        if (!s.next) break;
        const mine = s.next.impact?.YOU;
        const his = s.next.impact?.COMPUTER;
        const impact = [mine, his].flatMap((o, i) => {
          const pick = o?.[(seed + i) % o.length];
          const out = pick?.outs[(seed * 7 + n) % pick.outs.length];
          if (!pick || out === undefined || (seed + n + i) % 9) return [];
          gone.set(out, n);
          made++;
          return [{ in: pick.in, out }];
        });
        inputs.push({
          ...(impact.length ? { impact } : {}),
          ...(s.next.batting === 'YOU'
            ? { bat: { shot: 'BIG', way: 'RIGHT', deltaMs: ((n * 37) % 300) - 150 } }
            : ball({ bowler: s.next.mayBowl?.at(-1), ...(n % 11 ? {} : { overstep: true }) })),
        });
      }
      const s = play(inputs, seed);
      expect(s.next).toBeNull();
      expect(s.swaps).toHaveLength(gone.size);
      for (const [i, b] of s.log.entries())
        for (const id of [b.batter, b.partner, b.bowler])
          expect(i).toBeLessThan(gone.get(id as number) ?? 999);
      for (const no of [1, 2] as const) {
        const over = new Map(
          s.log.filter((b) => b.innings === no).map((b) => [b.over, b.bowler] as const),
        );
        expect(new Set(over.values()).size).toBe(over.size);
      }
    }
    expect(made).toBeGreaterThan(100);
  });
});
