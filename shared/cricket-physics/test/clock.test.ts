// The client's server-clock estimate (P6-01).
import { describe, expect, it } from 'vitest';
import { clockOffset } from '../src/index';

describe('clockOffset', () => {
  it('a server 5 s ahead, an even 80 ms round trip: offset 5000', () => {
    expect(clockOffset([{ sentAt: 1000, serverAt: 6040, receivedAt: 1080 }])).toEqual({
      offsetMs: 5000,
      rttMs: 80,
    });
  });
  it('uses the quickest sample: a queued one would skew the estimate', () => {
    const r = clockOffset([
      { sentAt: 0, serverAt: 5300, receivedAt: 400 }, // held up on the way back
      { sentAt: 1000, serverAt: 6040, receivedAt: 1080 },
      { sentAt: 2000, serverAt: 7200, receivedAt: 2300 },
    ]);
    expect(r).toEqual({ offsetMs: 5000, rttMs: 80 });
  });
  it('refuses no samples', () => {
    expect(() => clockOffset([])).toThrow();
  });
});
