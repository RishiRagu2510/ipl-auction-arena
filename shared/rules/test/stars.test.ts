import { describe, expect, it } from 'vitest';
import type { Role } from '../src/bots';
import { starsOf } from '../src/stars';

const p = (playerId: number, lastPrice: number, role: Role = 'BAT') => ({
  playerId,
  lastPrice,
  role,
});
const squad = [
  p(1, 1400),
  p(2, 900, 'SPIN'),
  p(3, 900, 'AR'),
  p(4, 900),
  p(5, 30, 'SPIN'),
  p(6, 50),
  p(7, 60, 'WK'),
];
const ids = (s: ReturnType<typeof starsOf>, kind: string) =>
  s.filter((x) => x.kind === kind).map((x) => x.playerId);
const runs = (...xs: number[]) => xs.map((r) => ({ runs: r, wickets: 0 }));
const wkts = (...xs: number[]) => xs.map((w) => ({ runs: 0, wickets: w }));

describe('a team’s stars', () => {
  it('are its 3 dearest players before anybody has form; equal prices: the lower id', () => {
    expect(starsOf(squad)).toEqual([
      { playerId: 1, kind: 'PRICE', bonus: 'BAT' },
      { playerId: 2, kind: 'PRICE', bonus: 'BOWL' },
      { playerId: 3, kind: 'PRICE', bonus: 'BOTH' },
    ]);
  });
  it('and a cheap player in form: 3 wickets, then 2; not after two matches without', () => {
    expect(ids(starsOf(squad, new Map([[5, wkts(2, 3)]])), 'FORM')).toEqual([5]);
    expect(ids(starsOf(squad, new Map([[5, wkts(0, 0, 2)]])), 'FORM')).toEqual([]);
    expect(ids(starsOf(squad, new Map([[5, wkts(5)]])), 'FORM')).toEqual([]); // one match is not form
  });
  it('at most 2 in form, the best first, never a price star twice', () => {
    const latest = new Map([
      [1, runs(90, 90)],
      [5, wkts(2, 2)],
      [6, runs(80, 70)],
      [7, runs(40, 40, 40)],
    ]);
    const s = starsOf(squad, latest);
    expect(ids(s, 'PRICE')).toEqual([1, 2, 3]);
    expect(ids(s, 'FORM')).toEqual([6, 7]); // 75 and 40 a match beat exactly 2 wickets
  });
});
