// Shot timing judged by the server (README "A live 3D match between two owners, fair despite
// network lag"; ROADMAP P6-01). The README's cases: honest players at several latencies, a late
// packet dropped, a stamp 500 ms early clamped to the cap, a stamp in the future clamped, the edges.
import { describe, expect, it } from 'vitest';
import { judgeShot, SPIKE_TIMING } from '../src/index';

const C = 100_000; // contact time, server ms
describe('judgeShot', () => {
  it('judges an honest press the same at every round trip from 0 to 280 ms', () => {
    for (const rtt of [0, 30, 80, 150, 220, 280]) {
      // He pressed exactly at contact (by his synced clock); the message arrives half a trip later.
      expect(judgeShot(C, C + rtt / 2, C, SPIKE_TIMING)).toEqual({
        judgement: 'PERFECT',
        deltaMs: 0,
      });
      expect(judgeShot(C - 70, C - 70 + rtt / 2, C, SPIKE_TIMING).judgement).toBe('GOOD');
    }
  });
  it('a late press needs its message to arrive within the grace: with a long trip it is dropped', () => {
    // 120 ms late: still LATE at 60 ms round trip (arrives at +150), dropped at 80 ms (+160).
    expect(judgeShot(C + 120, C + 150, C, SPIKE_TIMING).judgement).toBe('LATE');
    expect(judgeShot(C + 120, C + 160, C, SPIKE_TIMING).judgement).toBe('MISSED');
    // So at 280 ms (140 ms each way) only presses up to 10 ms late survive: the PERFECT window
    // narrows on its late side. The fairness harness (P6-01) measures what this does.
    expect(judgeShot(C + 10, C + 150, C, SPIKE_TIMING).judgement).toBe('PERFECT');
    expect(judgeShot(C + 30, C + 170, C, SPIKE_TIMING).judgement).toBe('MISSED');
  });
  it('drops a press that arrives more than the grace after contact', () => {
    expect(judgeShot(C, C + 151, C, SPIKE_TIMING).judgement).toBe('MISSED');
    expect(judgeShot(C, C + 150, C, SPIKE_TIMING).judgement).toBe('PERFECT');
  });
  it('gives a client that lies about its stamp at most the cap', () => {
    // Arrives 100 ms late but claims 500 ms earlier: trusted only 150 ms back.
    expect(judgeShot(C - 400, C + 100, C, SPIKE_TIMING)).toEqual({
      judgement: 'GOOD',
      deltaMs: -50,
    });
    // A stamp in the future is clamped to the arrival.
    expect(judgeShot(C + 5_000, C + 10, C, SPIKE_TIMING)).toEqual({
      judgement: 'PERFECT',
      deltaMs: 10,
    });
  });
  it('the window edges', () => {
    expect(judgeShot(C + 40, C + 40, C, SPIKE_TIMING).judgement).toBe('PERFECT');
    expect(judgeShot(C + 41, C + 41, C, SPIKE_TIMING).judgement).toBe('GOOD');
    expect(judgeShot(C - 100, C - 100, C, SPIKE_TIMING).judgement).toBe('GOOD');
    expect(judgeShot(C - 101, C - 101, C, SPIKE_TIMING).judgement).toBe('EARLY');
    expect(judgeShot(C + 101, C + 101, C, SPIKE_TIMING).judgement).toBe('LATE');
  });
});
