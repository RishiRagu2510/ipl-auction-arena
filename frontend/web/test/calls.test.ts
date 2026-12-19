// The tactical match center's calls (P4-05): only the caller's side's choices go to the server,
// anything left to the AI stays out, and HOLD only at the innings break. Real player ids.
import { readFileSync } from 'node:fs';
import type { LiveView } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { callOf, defaultChoice, isBreak, scoreLines, windowLabel } from '../src/season/calls';

const ids = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1, 8)
  .map((l) => Number(l.split(',')[0]));
const [a, b, c, d] = ids as [number, number, number, number];
const view = (over: Partial<LiveView> = {}): LiveView => ({
  matchNo: 3,
  stage: 'LEAGUE',
  home: 1,
  away: 2,
  tactical: [1],
  status: 'LIVE',
  innings: [{ franchiseId: 1, runs: 45, wickets: 1, balls: 30 }],
  target: null,
  window: { innings: 1, over: 5, deadline: 1_766_000_000_000, batting: 1, fielding: 2 },
  atCrease: [],
  recent: [],
  me: {
    franchiseId: 1,
    role: 'BAT',
    confirmed: false,
    bowlers: [],
    aiBowler: null,
    impact: {
      used: false,
      substitutes: [{ playerId: a, name: 'A' }],
      replaceable: [{ playerId: b, name: 'B' }],
    },
  },
  result: null,
  ...over,
});

describe('callOf', () => {
  it('the batting side sends its intent; NORMAL and the AI choices are left out', () => {
    expect(callOf(view(), defaultChoice())).toEqual({ innings: 1, over: 5 });
    expect(callOf(view(), { ...defaultChoice(), intent: 'ATTACK', bowler: c })).toEqual({
      innings: 1,
      over: 5,
      intent: 'ATTACK',
    });
  });
  it('the bowling side sends its bowler; a swap goes with either', () => {
    const bowling = view({ me: { ...(view().me as NonNullable<LiveView['me']>), role: 'BOWL' } });
    expect(callOf(bowling, { intent: 'ATTACK', bowler: d, impact: { in: a, out: b } })).toEqual({
      innings: 1,
      over: 5,
      bowler: d,
      impact: { in: a, out: b },
    });
  });
  it('HOLD only at the innings break', () => {
    const brk = view({ window: { innings: 2, over: 0, deadline: 1, batting: 1, fielding: 2 } });
    expect(isBreak(brk)).toBe(true);
    expect(callOf(brk, { ...defaultChoice(), impact: 'HOLD' })).toEqual({
      innings: 2,
      over: 0,
      impact: 'HOLD',
    });
    expect(callOf(view(), { ...defaultChoice(), impact: 'HOLD' })).toEqual({ innings: 1, over: 5 });
    expect(windowLabel(brk)).toMatch(/Innings break/);
  });
  it('nothing to send for someone watching or after the match', () => {
    expect(callOf(view({ me: null }), defaultChoice())).toBeNull();
    expect(callOf(view({ window: null }), defaultChoice())).toBeNull();
    expect(scoreLines(view(), (id) => `Team ${id}`)).toEqual(['Team 1 45/1 (5)']);
    expect(windowLabel(view())).toBe('First innings · over 6 of 20');
  });
});
