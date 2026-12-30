import { describe, expect, it } from 'vitest';
import type { Role } from '../src/bots';
import { positionNeeds, positionOf } from '../src/positions';

const of = (role: Role, n: number) => Array<Role>(n).fill(role);

describe('positions in a side', () => {
  it('covers places 1 to 11 once each', () => {
    const places = positionNeeds([]).flatMap((p) =>
      Array.from({ length: p.places }, (_, i) => p.from + i),
    );
    expect(places).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it('is open, then filled, then covered as well', () => {
    expect(positionOf('BAT', of('BAT', 3))).toMatchObject({ have: 3, places: 4, state: 'OPEN' });
    expect(positionOf('BAT', of('BAT', 4)).state).toBe('COVER');
    expect(positionOf('BAT', of('BAT', 5)).state).toBe('FULL');
    expect(positionOf('WK', []).state).toBe('OPEN');
    expect(positionOf('WK', of('WK', 1)).state).toBe('COVER');
  });
  it('counts pace and spin together: four bowlers play', () => {
    expect(positionOf('SPIN', [...of('PACE', 3), ...of('SPIN', 1)])).toMatchObject({
      have: 4,
      state: 'COVER',
      from: 8,
      to: 11,
    });
  });
});
