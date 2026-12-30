import type { Highlights, Scorecard } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  bestStand,
  landmark,
  partnerships,
  raceLine,
  teamsInXi,
  turningLine,
  turningPoint,
  wicketsInARow,
  xiFigures,
} from '../src/season/story';

type Innings = Scorecard['innings'][number];
const who = (playerId: number) => ({ playerId, name: `P${playerId}` });
const innings = (franchiseId: number, o: Partial<Innings>): Innings => ({
  franchiseId,
  runs: 0,
  wickets: 0,
  balls: 0,
  extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
  batting: [1, 2, 3, 4].map((id) => ({
    ...who(id),
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: null,
  })),
  didNotBat: [],
  bowling: [],
  fallOfWickets: [],
  overs: [],
  ...o,
});
const over = (n: number, runs: number, balls: string[] = []) => ({
  over: n,
  bowler: who(90 + n),
  runs,
  balls,
});
const card = (
  winner: number | null,
  a: Innings,
  b: Innings,
  superOvers: Scorecard['superOvers'] = [],
) => ({
  innings: [a, b],
  summary: { winner } as Scorecard['summary'],
  superOvers,
});

describe('partnerships', () => {
  const inn = innings(1, {
    runs: 80,
    balls: 60,
    fallOfWickets: [
      { wicket: 1, runs: 10, balls: 9, player: who(2) },
      { wicket: 2, runs: 55, balls: 40, player: who(1) },
    ],
  });
  it('follows who is in, wicket by wicket, to the one not broken', () => {
    expect(partnerships(inn)).toEqual([
      { names: ['P1', 'P2'], runs: 10, balls: 9, wicket: 1, unbroken: false },
      { names: ['P1', 'P3'], runs: 45, balls: 31, wicket: 2, unbroken: false },
      { names: ['P4', 'P3'], runs: 25, balls: 20, wicket: 3, unbroken: true },
    ]);
    expect(bestStand(inn)?.runs).toBe(45);
    expect(bestStand(innings(1, { batting: [] }))).toBeNull();
  });
});

describe('turningPoint', () => {
  it('is the over that did most for the winners, with bat or ball', () => {
    const a = innings(1, { overs: [over(0, 8), over(1, 20, ['6', '6', '6', '2', '0', '0'])] });
    const b = innings(2, { overs: [over(0, 7), over(1, 1, ['W', 'W', 'W', '1', '0', '0'])] });
    const t = turningPoint(card(1, a, b));
    expect(t).toMatchObject({ innings: 2, over: 2, wickets: 3, won: 'BOWL' });
    expect(turningLine(t as NonNullable<typeof t>, (id) => `Team ${id}`)).toBe(
      'P91 gave 1 run and took 3 wickets in over 2 against Team 2.',
    );
    const bat = turningPoint(card(1, a, innings(2, { overs: [over(0, 7), over(1, 9)] })));
    expect(turningLine(bat as NonNullable<typeof bat>, (id) => `Team ${id}`)).toBe(
      'Team 1 took 20 runs off P91 in over 2.',
    );
  });
  it('is not named without a winner or after a Super Over', () => {
    const a = innings(1, { overs: [over(0, 8)] });
    expect(turningPoint(card(null, a, a))).toBeNull();
    expect(turningPoint(card(1, a, a, [{ innings: [] }]))).toBeNull();
  });
});

describe('raceLine', () => {
  const r = (o: Partial<Highlights['race'][number]>): Highlights['race'][number] => ({
    franchiseId: 1,
    table: 'A',
    status: 'RACE',
    left: 2,
    winsNeeded: 1,
    canLose: 1,
    ...o,
  });
  it.each([
    [{ status: 'THROUGH' }, 'Through to the playoffs.'],
    [{ status: 'OUT' }, 'Out of the playoffs.'],
    [{}, 'Win 1 more match and you are in.'],
    [{ left: 1, canLose: 0 }, 'Win the last match and you are in.'],
    [
      { winsNeeded: 2, canLose: 0 },
      'Win all 2 matches left to be sure of a place. One defeat and you are out.',
    ],
    [{ left: 4, winsNeeded: 3, canLose: 2 }, 'Win 3 of the 4 matches left to be sure of a place.'],
    [
      { left: 1, winsNeeded: null, canLose: 0 },
      'Must win the last match, and then other results or net run rate must go your way.',
    ],
    [{ left: 0, winsNeeded: null, canLose: 0 }, 'All played: waiting for the other results.'],
  ] as const)('%o', (o, line) => {
    expect(raceLine(r(o))).toBe(line);
  });
});

describe('landmark', () => {
  const runs = (n: number) => ({ a: { name: 'Asha', kind: 'RUNS' as const, n } });
  it('speaks once, as 50, 100 or 5 wickets is passed, each with its sound', () => {
    expect(landmark(runs(48), runs(52))).toEqual({ line: 'Fifty for Asha!', cue: 'fifty' });
    expect(landmark(runs(52), runs(58))).toBeNull();
    expect(landmark(runs(98), runs(102))).toEqual({ line: 'Hundred for Asha!', cue: 'hundred' });
    const w = (n: number) => ({ b: { name: 'Bala', kind: 'WICKETS' as const, n } });
    expect(landmark(w(4), w(5))).toEqual({ line: 'Five wickets for Bala!', cue: 'fiveWickets' });
    expect(landmark({}, runs(20))).toBeNull();
  });

  /** Plays Bala's balls one by one from his figures so far; what was said after each. */
  const play = (balls: string[], from = 0) => {
    const f = (n: number, legal: number, given: number) => ({
      b: { name: 'Bala', kind: 'WICKETS' as const, n, bowled: { balls: legal, runs: given } },
    });
    let [n, legal, given] = [from, from * 2, 0];
    let before = f(n, legal, given);
    let row = {};
    return balls.map((x) => {
      if (x === 'W') n++;
      else if (x === 'nb') given++;
      else if (x !== 'other') given += Number(x);
      if (x !== 'nb' && x !== 'other') legal++;
      const now = f(n, legal, given);
      const next = wicketsInARow(before, now, row);
      const said = landmark(before, now, row, next);
      before = now;
      row = next;
      return said?.line ?? null;
    });
  };
  it('knows a hat-trick, also across two of his overs', () => {
    expect(play(['W', 'W', 'other', 'other', 'W', 'W'])).toEqual([
      null,
      null,
      null,
      null,
      'Hat-trick for Bala!',
      null, // the fourth in four is the same hat-trick
    ]);
  });
  it('a run, a dot or a no-ball between ends it', () => {
    for (const x of ['1', '0', 'nb']) expect(play(['W', 'W', x, 'W']).filter(Boolean)).toEqual([]);
  });
  it('says both when the hat-trick brings his fifth', () => {
    expect(play(['W', 'W', 'W'], 2)).toEqual([null, null, 'Hat-trick and five wickets for Bala!']);
  });
});

describe('the team of the season', () => {
  it('counts the players by team, the most first', () => {
    const team = [4, 6, 4, 2].map((franchiseId) => ({ franchiseId })) as Highlights['team'];
    expect(teamsInXi(team)).toEqual([
      { franchiseId: 4, players: 2 },
      { franchiseId: 2, players: 1 },
      { franchiseId: 6, players: 1 },
    ]);
  });

  it('shows a bowler’s wickets first and everyone else’s runs first', () => {
    const words = (role: 'BAT' | 'AR' | 'PACE', runs: number, wickets: number) =>
      xiFigures({ role, runs, wickets }).map((f) => `${f.value} ${f.unit}`);
    expect(words('PACE', 92, 14)).toEqual(['14 wickets', '92 runs']);
    expect(words('PACE', 0, 1)).toEqual(['1 wicket']);
    expect(words('BAT', 266, 0)).toEqual(['266 runs']);
    expect(words('AR', 150, 0)).toEqual(['150 runs', '0 wickets']);
  });
});
