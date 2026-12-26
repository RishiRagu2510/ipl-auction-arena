// The live hand cricket card's bowlers (owner request, 26 December 2026).
import type { HandView } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { bowlersNow } from '../src/season/hand-view';

const line = (playerId: number, legalBalls: number) => ({
  playerId,
  name: `Bowler ${playerId}`,
  legalBalls,
  runs: 5,
  wickets: 0,
});
const view = (over: number, bowler: number, bowling: ReturnType<typeof line>[]) =>
  ({
    innings: [{ bowling }],
    next: { innings: 1, over, bowler: bowling.find((b) => b.playerId === bowler) },
  }) as unknown as HandView;
const shown = (v: HandView) => bowlersNow(v).map((b) => [b.playerId, b.current]);

describe('bowlersNow', () => {
  it('the last over’s bowler, then the one just chosen, before he has bowled a ball', () => {
    // The server sends the last over's bowler (1) last.
    expect(shown(view(3, 3, [line(2, 6), line(3, 0), line(1, 12)]))).toEqual([
      [1, false],
      [3, true],
    ]);
  });
  it('only the current bowler in the first over', () => {
    expect(shown(view(0, 1, [line(1, 2)]))).toEqual([[1, true]]);
  });
});
