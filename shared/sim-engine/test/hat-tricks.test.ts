import { describe, expect, it } from 'vitest';
import { hatTricks, simulateMatch } from '../src/index';
import { RATES, realTeams } from './real-data';

const [home, away] = realTeams();
const m = simulateMatch({ seed: 7, home, away, rates: RATES });
const [first] = m.events;
const [a, b] = [...new Set(m.events.map((e) => e.bowler))] as [number, number];
/** Balls by a or b: W a wicket of his, R a run out, . nothing. */
const balls = (text: string) => ({
  events: text.split(' ').map((t) => {
    const { wicket: _, ...e } = first as (typeof m.events)[number];
    const wicket = { kind: 'bowled', playerOut: 0, bowlerCredited: t[1] === 'W' };
    return { ...e, bowler: t[0] === 'a' ? a : b, ...(t[1] === '.' ? {} : { wicket }) };
  }),
});

describe('hatTricks (docs/adr/0075)', () => {
  it('needs 3 of his own balls in a row, over a break by another bowler too', () => {
    expect(hatTricks(balls('aW aW b. b. aW'))).toEqual([{ playerId: a, count: 1 }]);
    expect(hatTricks(balls('aW aW a. aW'))).toEqual([]);
    expect(hatTricks(balls('aW bW aW bW'))).toEqual([]);
  });
  it('gives no credit for a run out, and counts 4 in 4 once and 6 in 6 twice', () => {
    expect(hatTricks(balls('aW aR aW aW'))).toEqual([]);
    expect(hatTricks(balls('aW aW aW aW'))).toEqual([{ playerId: a, count: 1 }]);
    expect(hatTricks(balls('aW aW aW aW aW aW'))).toEqual([{ playerId: a, count: 2 }]);
  });
});
