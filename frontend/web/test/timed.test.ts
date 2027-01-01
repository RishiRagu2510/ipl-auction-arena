// The timing match in words (docs/adr/0086).
import { readFileSync } from 'node:fs';
import type { FranchisesResponse, Role, SquadsResponse } from '@arena/contracts';
import {
  type BowlStyle,
  isLefty,
  kindsOf,
  playTimed,
  styleOf,
  type TimedBall,
  type TimedInput,
} from '@arena/cricket-physics';
import { describe, expect, it } from 'vitest';
import { boardOf, matchBoard } from '../src/timed/board';
import { fromMap, onMap, planOf, savedField } from '../src/timed/field-editor';
import { buildOf, kitOf, meet, surname } from '../src/timed/squads';
import { FLICK, isUp, strokeOf, swipeOf, type Touch, tapOf } from '../src/timed/swipe';
import {
  ballLine,
  ballMark,
  chase,
  dialAt,
  does,
  KIND_WORDS,
  score,
  spotWords,
  zone,
} from '../src/timed/words';

const ball = (b: Partial<TimedBall>): TimedBall => ({
  innings: 1,
  over: 0,
  batting: 'YOU',
  delivery: { kind: 'SLOWER', length: 'GOOD' },
  shot: 'BIG',
  way: 'RIGHT',
  timing: 'PERFECT',
  runs: 6,
  wide: false,
  out: null,
  ...b,
});

describe('the timing match in words', () => {
  it('says what happened and why', () => {
    expect(ballLine(ball({}))).toBe('SIX! Perfect timing! It was a good length slower ball.');
    expect(ballLine(ball({ runs: 0, out: 'CAUGHT', timing: 'EARLY' }))).toContain(
      'Caught! Too early.',
    );
    expect(ballLine(ball({ runs: 0, shot: null, timing: 'MISSED' }))).toContain('No run. No shot.');
    expect(
      ballLine(ball({ delivery: { kind: 'FAST', length: 'FULL', line: 'LEFT' }, runs: 1 })),
    ).toContain('It was on the left side.');
    expect(
      ballLine(ball({ batting: 'COMPUTER', runs: 1, wide: true, shot: null, meter: 'RED' })),
    ).toBe('Wide, 1 run. It slipped! 104 km/h.');
    expect([ball({}), ball({ out: 'BOWLED' }), ball({ wide: true })].map(ballMark)).toEqual([
      '6',
      'W',
      'wd',
    ]);
  });
  it('a block, and a ball sent to the other side', () => {
    expect(ballLine(ball({ shot: 'BLOCK', runs: 0 }))).toContain('Blocked.');
    const d = { kind: 'FAST', length: 'FULL', line: 'LEFT' } as const;
    expect(ballLine(ball({ shot: 'ACROSS', delivery: d }))).not.toContain('It was on the');
    expect(ballLine(ball({ shot: 'ACROSS', way: 'LEFT', delivery: d }))).toContain('left side');
  });
  it('an edge to the keeper is caught behind', () => {
    const late = ball({ shot: 'GROUND', runs: 0, out: 'CAUGHT', timing: 'LATE' });
    expect(ballLine(late)).toContain('Caught behind!');
    expect(ballLine({ ...late, shot: 'BIG' })).toContain('Caught! Too late.');
  });
  it('the score, and nothing to chase in the first innings', () => {
    expect(score({ batting: 'YOU', runs: 14, wickets: 1, balls: 7 })).toBe('14/1 (1.1)');
    expect(chase(playTimed(1, 'YOU', []))).toBeNull();
  });
  it('a no-ball and a free hit, in words and in the row of the over (docs/adr/0112)', () => {
    const no = ball({ runs: 2, noball: true });
    expect(ballLine(no)).toMatch(/^No-ball, his foot was over the line: 1 run more\. 2 runs/);
    expect(ballMark(no)).toBe('2nb');
    expect(ballMark(ball({ runs: 0, noball: true }))).toBe('nb');
    const free = ball({ runs: 0, free: true, saved: 'CAUGHT' });
    expect(ballLine(free)).toMatch(/^Free hit\. Caught, but not out\./);
  });
  it('the needle runs to the far end and back', () => {
    expect([0, 250, 500, 1000, 1500, 2000].map((ms) => dialAt(ms, 1000))).toEqual([
      0, 0.25, 0.5, 1, 0.5, 0,
    ]);
  });
});

describe('the ball put on a spot (docs/adr/0099)', () => {
  const at = (kind: TimedBall['delivery']['kind'], x: number, len: number) =>
    spotWords({ kind, length: 'GOOD', at: { x, len } });
  it('says where it pitches, and warns of a wide', () => {
    expect(at('FAST', 0, 600)).toBe('Good length, on the stumps');
    expect(at('FAST', 40, 1050)).toContain('Bouncer');
    expect(at('INSWING', 0, 200)).toBe('Yorker, on the stumps');
    expect(at('LEG_BREAK', 0, 200)).toBe('Full, on the stumps');
    expect(at('INSWING', -80, 500)).toContain('that would be a wide');
  });
  it('each bowler bowls as the list with the sources says', () => {
    const rows = readFileSync(
      new URL('../../../data/input/bowling_types.csv', import.meta.url),
      'utf8',
    )
      .trim()
      .split('\n')
      .slice(1);
    const names = new Map(csv('players').map((c) => [c[0], c[1]]));
    expect(rows.length).toBeGreaterThan(100);
    for (const row of rows) {
      const [id, name, type] = row.split(',');
      expect(names.get(id)).toBe(name);
      expect(styleOf(name as string, 'AR')).toBe(type);
      expect(row).toMatch(/,https:\/\/\S+$/);
    }
    // Real ones: an off spinner and a leg spinner.
    const ball = (name: string) => {
      const c = csv('players').find((x) => x[1] === name);
      const style = styleOf(name, c?.[5] as string) as BowlStyle;
      return kindsOf({ id: 1, role: 'SPIN', style }).map((k) => KIND_WORDS[k][0]);
    };
    expect(ball('Sunil Narine')).toEqual(['Off break', 'Carrom ball', 'Arm ball']);
    expect(ball('Rashid Khan')).toEqual(['Leg break', 'Googly', 'Flipper']);
  });
  it('who is not on it is a pace bowler or a spinner, as the player list says', () => {
    const sourced = new Set(['OFF', 'LEG', 'LEFT_ORTHODOX', 'LEFT_WRIST']);
    for (const c of csv('players')) {
      if (c[5] !== 'PACE' && c[5] !== 'SPIN' && c[5] !== 'AR') continue;
      const style = styleOf(c[1] as string, c[5]);
      if (c[6])
        expect(style === 'LEFT_PACE' ? 'PACE' : style && sourced.has(style) ? 'SPIN' : style).toBe(
          c[6],
        );
    }
  });
});

describe('batting with a swipe (docs/adr/0101)', () => {
  /** A finger from one place, `px` a step of 8 ms, after resting there for a while. */
  const finger = (dx: number, dy: number, px = 12, rest = 0): Touch[] => {
    const l = Math.hypot(dx, dy);
    const still = Array.from({ length: rest / 8 }, (_, i) => ({ x: 100, y: 300, t: i * 8 }));
    return [
      ...still,
      ...Array.from({ length: 8 }, (_, i) => ({
        x: 100 + (dx / l) * px * i,
        y: 300 + (dy / l) * px * i,
        t: rest + i * 8,
      })),
    ];
  };
  const fast = { kind: 'FAST', length: 'GOOD', line: 'RIGHT' } as const;
  const shot = (aim: number, d: TimedBall['delivery'] = fast, low = false) => {
    const w = strokeOf(aim, d, low);
    return [w.shot, w.way];
  };

  it('the ball goes where the finger goes, all the way round', () => {
    const aims = [
      [0, -1],
      [1, -1],
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
    ].map(([x, y]) => swipeOf(finger(x as number, y as number))?.aim);
    expect(aims.map((a) => (a === -180 ? 180 : a))).toEqual([0, 45, 90, 135, 180, -135, -90, -45]);
  });
  it('and he plays the shot for it', () => {
    expect(shot(45)).toEqual(['BIG', 'RIGHT']);
    expect(shot(45, fast, true)).toEqual(['GROUND', 'RIGHT']);
    expect(shot(-45)).toEqual(['ACROSS', 'LEFT']);
    expect(shot(-45, { ...fast, length: 'SHORT' })).toEqual(['BIG', 'LEFT']);
    expect(shot(90, { ...fast, kind: 'GOOGLY' })).toEqual(['SWEEP', 'RIGHT']);
    expect(shot(90)).toEqual(['BIG', 'RIGHT']);
    expect(shot(135)).toEqual(['BEHIND', 'RIGHT']);
    // Straight back or straight behind, the ball decides the side.
    expect(shot(-5)).toEqual(['BIG', 'RIGHT']);
    expect(shot(178)).toEqual(['BEHIND', 'LEFT']);
    expect(shot(-178, { ...fast, length: 'SHORT' })).toEqual(['BEHIND', 'RIGHT']);
  });
  it('a mouse needs a real flick; looking about with it is none', () => {
    expect(swipeOf(finger(1, 0, 6), FLICK)).toBeNull();
    expect(swipeOf(finger(1, 0, 14), FLICK)?.aim).toBe(90);
  });
  it('up the pitch bowls, sideways or down does not', () => {
    const up = (x: number, y: number) => {
      const w = swipeOf(finger(x, y));
      return w ? isUp(w) : null;
    };
    expect([up(0, -1), up(0.6, -1), up(1, 0), up(0, 1)]).toEqual([true, true, false, false]);
  });
  it('a touch is a block', () => {
    const down = { x: 100, y: 300, t: 50 };
    expect(tapOf([down, { ...down, t: 140 }])).toBe(50);
    expect(tapOf([down, { ...down, t: 900 }])).toBeNull();
    expect(tapOf(finger(1, 0))).toBeNull();
  });
  it('for a left-hander in and away change places, and so do left and right', () => {
    expect(does('OFF_BREAK', false)).toBe('Turns in to the batter.');
    expect(does('OFF_BREAK', true)).toBe('Turns away from the batter.');
    expect(does('LEG_BREAK', true)).toBe('Turns in to the batter.');
    expect(does('GOOGLY', true)).toBe('Looks like a leg break, but turns away.');
    expect(does('WRIST_GOOGLY', true)).toBe('Looks like his other one, but turns in.');
    expect(does('INSWING', true)).toBe(does('INSWING', false));
    const d = { kind: 'FAST', length: 'FULL', line: 'LEFT' } as const;
    expect(ballLine(ball({ delivery: { ...d, flip: true } }))).toContain('on the right side');
  });
  it('the new ways to be out, and what a review did', () => {
    const lbw = {
      given: true,
      pitched: 'LINE',
      impact: 'LINE',
      stumps: 'HITTING',
      may: 'YOU',
      review: null,
    } as const;
    const missed = { shot: null, timing: 'MISSED', runs: 0 } as const;
    expect(ballLine(ball({ out: 'RUN_OUT', runs: 1 }))).toMatch(/^Run out! One run first\./);
    expect(ballLine(ball({ out: 'CAUGHT', own: true }))).toMatch(/^Caught and bowled!/);
    expect(ballLine(ball({ ...missed, out: 'LBW', lbw }))).toMatch(/^LBW!/);
    const saved = {
      ...lbw,
      stumps: 'MISSING',
      review: { by: 'YOU', out: false, kept: true },
    } as const;
    expect(ballLine(ball({ ...missed, lbw: saved }))).toMatch(/^Not out! Saved by the review/);
    expect(ballLine(ball({ ...missed, lbw: { ...lbw, given: false } }))).toMatch(/^Not out\./);
    expect(ballMark(ball({ out: 'RUN_OUT', runs: 1 }))).toBe('1W');
    expect(ballMark(ball({ out: 'BOWLED', runs: 0 }))).toBe('W');
  });
  it('the field on the map: a man stays where he is put, and changes sides for a left-hander', () => {
    for (const f of planOf('ATTACK')) {
      const [x, y] = onMap(f, false);
      const [z, w] = onMap(f, true);
      expect([z, w]).toEqual([-x || expect.closeTo(0), y]);
      for (const flip of [false, true]) {
        const back = fromMap(...onMap(f, flip), flip);
        expect(Math.abs(back.aim - f.aim)).toBeLessThan(3);
        expect(Math.abs(back.far - f.far)).toBeLessThan(2);
      }
    }
    expect(savedField()).toBeNull();
  });
  it('says where it went', () => {
    expect([0, 45, 90, 130, 180, -50, -90].map(zone)).toEqual([
      'straight back',
      'to cover',
      'to point',
      'to third man',
      'over the keeper',
      'to midwicket',
      'to square leg',
    ]);
  });
  it('the moment is when the finger sets off, however long it has rested there', () => {
    expect(swipeOf(finger(1, 0))?.at).toBe(0);
    expect(swipeOf(finger(1, 0, 12, 80))?.at).toBe(80);
    expect(swipeOf(finger(1, 0, 12, 800))?.at).toBe(800);
  });
  it('a tap, or a finger that creeps, is no swipe', () => {
    expect(swipeOf([{ x: 1, y: 1, t: 0 }])).toBeNull();
    expect(swipeOf(finger(1, 0, 1))).toBeNull();
    const slow = Array.from({ length: 60 }, (_, i) => ({ x: i * 2, y: 0, t: i * 30 }));
    expect(slow.some((_, i) => swipeOf(slow.slice(0, i + 1)))).toBe(false);
  });
});

const csv = (name: string) =>
  readFileSync(new URL(`../../../data/input/${name}.csv`, import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(','));

describe('the score strip (docs/adr/0103)', () => {
  const ids = csv('players')
    .slice(0, 20)
    .map((c) => Number(c[0]));
  const team = (from: number) => ({
    bat: ids.slice(from, from + 4).map((id) => ({ id, role: 'BAT' as const, star: false })),
    bowl: ids.slice(from + 4, from + 7).map((id) => ({ id, role: 'PACE' as const, star: false })),
  });
  const teams = { YOU: team(0), COMPUTER: team(10) };
  const hits = (n: number) =>
    Array.from({ length: n }, () => ({
      bat: { shot: 'GROUND' as const, way: 'LEFT' as const, deltaMs: 0 },
    }));

  it('adds up to the ball, all through a match', () => {
    for (let seed = 1; seed <= 40; seed++)
      for (let n = 0; n <= 12; n++) {
        const s = playTimed(seed, 'YOU', hits(n), 'NORMAL', teams);
        if (s.next?.innings !== 1) break;
        const b = boardOf(s, null, s.next.bowler ?? null);
        const [now] = s.innings;
        expect([b.runs, b.wickets, b.batting]).toEqual([now?.runs, now?.wickets, 'YOU']);
        expect(b.overs).toBe(`${Math.floor(n / 6)}.${n % 6}`);
        expect(b.men.map((m) => m.strike)).toEqual([true, false]);
        expect(b.men[0]?.id).toBe(s.next.striker);
        expect(b.balls).toHaveLength(n % 6);
        expect(b.tab).toBe(`Run rate ${n ? (((now?.runs ?? 0) * 6) / n).toFixed(2) : '0.00'}`);
      }
  });
  it('the last ball of an over, and of an innings, stays until the next one', () => {
    const six = playTimed(3, 'YOU', hits(6), 'NORMAL', teams);
    expect(boardOf(six, six.log.at(-1) ?? null, null).balls).toHaveLength(6);
    expect(boardOf(six, null, null).balls).toHaveLength(0);
    let n = 0;
    while (playTimed(3, 'YOU', hits(n), 'NORMAL', teams).next?.innings === 1) n++;
    const end = playTimed(3, 'YOU', hits(n), 'NORMAL', teams);
    const was = boardOf(end, end.log.at(-1) ?? null, null);
    expect([was.batting, was.runs]).toEqual(['YOU', end.innings[0]?.runs]);
    const next = boardOf(end, null, null);
    expect([next.batting, next.runs, next.overs]).toEqual(['COMPUTER', 0, '0.0']);
    expect(next.tab).toBe(`They need ${(end.innings[0]?.runs ?? 0) + 1} from 12 balls`);
  });
});

describe('two squads meet (docs/adr/0098)', () => {
  // Real players; the prices are made for the sums.
  const real = csv('players');
  const squad = (from: number, n: number) =>
    // From all over the list, so that every role is there.
    real
      .filter((_, i) => i % 9 === from)
      .slice(0, n)
      .map((c, i) => ({
        playerId: Number(c[0]),
        name: c[1] as string,
        role: c[5] as Role,
        isOverseas: c[3] === 'Y',
        price: 100 + i * 5,
        source: 'AUCTION' as const,
      }));
  const squads = (a: number, b: number): SquadsResponse => ({
    seasonNo: 1,
    franchises: Array.from({ length: 10 }, (_, i) => ({
      franchiseId: i + 1,
      players: i === 0 ? squad(0, a) : i === 1 ? squad(4, b) : [],
    })),
  });
  it('bats in order of price, bowls with those who can; the 3 dearest are stars', () => {
    const m = meet(squads(25, 25), [], 1, 2);
    for (const side of ['YOU', 'COMPUTER'] as const) {
      const t = m?.teams[side];
      expect(t?.bat).toHaveLength(4);
      expect(t?.bowl.length).toBeGreaterThanOrEqual(2);
      for (const p of t?.bowl ?? []) expect(['PACE', 'SPIN', 'AR']).toContain(p.role);
    }
    expect([...(m?.people.values() ?? [])].filter((p) => p.star)).toHaveLength(6);
  });
  it('left-handers bat left-handed, as the player list says; no two builds are far apart', () => {
    const hand = new Map(real.map((c) => [c[1] as string, c[7]]));
    for (const [name, h] of hand) expect(isLefty(name)).toBe(h === 'L');
    expect([...hand.values()].filter((h) => h === 'L').length).toBeGreaterThan(100);
    for (const c of real) {
      const [tall, broad] = buildOf({ playerId: Number(c[0]), role: c[5] as string });
      expect(Math.abs(tall - 1)).toBeLessThan(0.04);
      expect(Math.abs(broad - 1)).toBeLessThan(0.08);
    }
  });
  it('a room made with the older numbers has the right bowlers all the same', () => {
    // Kyle Jamieson was number 168 before the list was numbered anew; 168 is a spinner now.
    const all = squads(25, 25);
    const first = all.franchises[0];
    const jamieson = real.find((c) => c[1] === 'Kyle Jamieson');
    expect(jamieson?.[5]).toBe('PACE');
    first?.players.push({
      ...(first.players[0] as (typeof first.players)[number]),
      playerId: 168,
      name: 'Kyle Jamieson',
      role: 'PACE',
      price: 2500,
    });
    const man = meet(all, [], 1, 2)?.teams.YOU.bowl.find((p) => p.id === 168);
    expect(man?.style).toBe('PACE');
    expect(kindsOf(man)).toContain('OUTSWING');
  });
  it('the scorecard adds up, and says how each was out', () => {
    const m = meet(squads(25, 25), [], 1, 2);
    if (!m) throw new Error('no meeting');
    for (let seed = 1; seed < 40; seed++) {
      const inputs: TimedInput[] = [];
      let state = playTimed(seed, 'YOU', inputs, 'EASY', m.teams);
      while (state.next) {
        inputs.push(
          state.next.batting === 'YOU'
            ? {
                bat: {
                  shot: 'BIG',
                  way: 'RIGHT',
                  deltaMs: ((seed * 37 + inputs.length * 53) % 260) - 130,
                },
              }
            : { bowl: { kind: 'SPIN', length: 'GOOD' } },
        );
        state = playTimed(seed, 'YOU', inputs, 'EASY', m.teams);
      }
      const card = matchBoard(state, m, { title: '', result: '' });
      for (const [no, side] of card.sides.entries()) {
        const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
        expect(sum(side.batting.map((b) => b.runs)) + (side.extras ?? 0)).toBe(side.runs);
        expect(side.batting.filter((b) => b.out).length).toBe(side.wickets);
        expect(side.batting.length + (side.didNotBat?.length ?? 0)).toBe(4);
        const other = card.sides[1 - no];
        expect(sum(side.bowling.map((b) => b.runs))).toBe(other?.runs);
        expect(sum(side.bowling.map((b) => b.balls))).toBe(other?.balls);
        for (const b of side.batting)
          if (b.out) expect(b.out).toMatch(/^(run out|(c |lbw )?b \S+|c & b \S+)/);
      }
    }
  });
  it('is nothing while a squad is too small', () => {
    expect(meet(squads(25, 0), [], 1, 2)).toBeNull();
  });
  it('every two teams can be told apart by their shirts', () => {
    const all = csv('team_colours').map((c, i) => ({
      franchiseId: i + 1,
      name: `Team ${i + 1}`,
      shortCode: 'T',
      primaryColour: (c.find((x) => /^#/.test(x)) ?? '').toUpperCase(),
      secondaryColour: (c.filter((x) => /^#/.test(x))[1] ?? '').toUpperCase() || null,
    })) as FranchisesResponse['franchises'];
    expect(all).toHaveLength(10);
    const rgb = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
    for (const a of all)
      for (const b of all) {
        if (a === b) continue;
        const mine = kitOf(a)?.shirt ?? '';
        const [x, y] = [rgb(mine), rgb(kitOf(b, mine)?.shirt ?? '')];
        expect(Math.hypot(...x.map((v, i) => v - (y[i] ?? 0)))).toBeGreaterThan(100);
      }
  });
  it('the last word of a name is on the shirt', () => {
    expect(surname('Mayank Agarwal')).toBe('Agarwal');
  });
});
