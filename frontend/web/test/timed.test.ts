// The timing match in words (docs/adr/0086).
import { playTimed, type TimedBall } from '@arena/cricket-physics';
import { describe, expect, it } from 'vitest';
import { ballLine, ballMark, chase, meterAt, score } from '../src/timed/words';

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
    ).toBe('Wide, 1 run. It slipped!');
    expect([ball({}), ball({ out: 'BOWLED' }), ball({ wide: true })].map(ballMark)).toEqual([
      '6',
      'W',
      'wd',
    ]);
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
  it('the marker runs to the far end and back', () => {
    expect([0, 250, 500, 1000, 1500, 2000].map((ms) => meterAt(ms, 1000))).toEqual([
      -100, -50, 0, 100, 0, -100,
    ]);
  });
});
