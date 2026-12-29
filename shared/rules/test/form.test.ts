// Who is in form (docs/adr/0077).
import { describe, expect, it } from 'vitest';
import { inForm } from '../src/index';

const m = (runs: number, wickets = 0) => ({ runs, wickets });
describe('in form', () => {
  it('needs two matches, averaging 35 runs or 2 wickets', () => {
    expect(inForm([])).toBe(false);
    expect(inForm([m(120)])).toBe(false);
    expect(inForm([m(70), m(0)])).toBe(true);
    expect(inForm([m(69), m(0)])).toBe(false);
    expect(inForm([m(0, 3), m(0, 0), m(0, 3)])).toBe(true);
    expect(inForm([m(0, 3), m(0, 0), m(0, 2)])).toBe(false);
  });
});
