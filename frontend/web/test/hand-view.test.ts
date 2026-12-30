// The live hand cricket card's bowlers (owner request, 26 December 2026).
import type { HandView } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  awayLine,
  ballCue,
  bowlersNow,
  chaseLine,
  moved,
  playerOfMatchLine,
  prompt,
  starLine,
  swapNotice,
} from '../src/season/hand-view';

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

describe('the chase line', () => {
  const inn = (franchiseId: number, runs: number, wickets: number, legalBalls: number) => ({
    franchiseId,
    runs,
    wickets,
    legalBalls,
  });
  const say = (...innings: ReturnType<typeof inn>[]) =>
    chaseLine({ status: 'PLAYING', innings } as unknown as HandView, (id) => `Team ${id}`);

  it('runs and balls left, in the second innings only', () => {
    expect(say(inn(1, 150, 4, 90))).toBeNull();
    expect(say(inn(1, 150, 4, 120), inn(2, 0, 0, 0))).toBe('Team 2 need 151 runs from 120 balls');
    expect(say(inn(1, 150, 4, 120), inn(2, 127, 5, 102))).toBe('Team 2 need 24 runs from 18 balls');
    expect(say(inn(1, 150, 4, 120), inn(2, 150, 5, 119))).toBe('Team 2 need 1 run from 1 ball');
  });
  it('a Super Over is not a chase of the 20 overs', () => {
    expect(say(inn(1, 150, 4, 120), inn(2, 150, 5, 120))).toBe('Scores level: Super Over.');
    expect(say(inn(1, 150, 4, 120), inn(2, 150, 10, 100))).toBe('Scores level: Super Over.');
  });
});

describe('an owner away', () => {
  const v = (myFranchise: number) =>
    ({
      status: 'PLAYING',
      paused: false,
      myTurn: 'BAT',
      myPick: null,
      myFranchise,
      computerFor: [2],
    }) as unknown as HandView;
  const name = (id: number) => `Team ${id}`;
  it('the other owner is told who the computer plays for; he is told how to come back', () => {
    expect(awayLine(v(1), name)).toBe('The computer is playing for Team 2.');
    expect(awayLine(v(2), name)).toBeNull();
    expect(prompt(v(2), name)).toMatch(/computer is playing for you/);
    expect(prompt(v(1), name)).toBe('Pick 1, 2, 3, 4 or 6 to bat.');
  });
});

describe('player of the match and sounds', () => {
  it('his batting, his bowling, or both', () => {
    const p = {
      playerId: 1,
      name: 'A',
      franchiseId: 1,
      batted: true,
      runs: 64,
      balls: 31,
      out: false,
      ballsBowled: 24,
      runsConceded: 18,
      wickets: 2,
    };
    expect(playerOfMatchLine(p)).toBe('64* (31) and 2/18');
    expect(playerOfMatchLine({ ...p, out: true, ballsBowled: 0 })).toBe('64 (31)');
    expect(playerOfMatchLine({ ...p, batted: false })).toBe('2/18');
  });
  it('a sound for a wicket, a four and a six only', () => {
    expect(['OUT', '4', '6', '1', '0', 'No-ball'].map(ballCue)).toEqual([
      'wicket',
      'four',
      'six',
      null,
      null,
      null,
    ]);
  });
});

describe('my team during the match', () => {
  it('moves a batter one place, and not past the ends', () => {
    expect(moved([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(moved([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
    expect(moved([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
  it('says when the Impact Player can come on, and who came on', () => {
    const [a, b] = ['A', 'B'].map((name, i) => ({ playerId: i + 1, name, bowls: false }));
    if (!a || !b) return;
    const team = (used: { in: typeof a; out: typeof a } | null, now: boolean) => ({
      waiting: [],
      impact: { used, options: now ? [{ in: a, outs: [b] }] : [] },
    });
    expect(swapNotice(team(null, false))).toContain('right after a wicket');
    expect(swapNotice(team(null, true))).toContain('now');
    expect(swapNotice(team({ in: a, out: b }, false))).toBe('A came on for B. One a match.');
  });
});

describe('what a star did on the last ball', () => {
  const ball = (x: object) => starLine({ bat: 2, bowl: 3, text: '0', ...x });
  it('says it once, and nothing on other balls', () => {
    expect(ball({})).toBeNull();
    expect(starLine(null)).toBeNull();
    expect(ball({ dropped: { playerId: 1, name: 'Asha' } })).toContain('Dropped! Asha stays in');
    expect(ball({ danger: true, text: 'OUT' })).toBe('Danger ball! Out.');
    expect(ball({ danger: true, text: '6' })).toContain('got away');
    expect(ball({ danger: true, dropped: { playerId: 1, name: 'Asha' } })).toMatch(
      /^Danger ball! Dropped!/,
    );
  });
});
