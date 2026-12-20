// Auction sounds (P1-12 sounds; owner request 20 December 2026): which bid sound plays, and which
// of the timer's last seconds click.
import { describe, expect, it } from 'vitest';
import { bidCue, countdownCue } from '../src/auction/sound';

describe('bid sounds', () => {
  it('a plain ping for any bid, yours included', () => {
    expect(bidCue(null, 3, 8)).toBe('bid'); // the first bid on a lot
    expect(bidCue(3, 5, 8)).toBe('bid'); // two others
    expect(bidCue(3, 8, 8)).toBe('bid'); // your own bid
    expect(bidCue(3, 5, null)).toBe('bid'); // watching, not in the league
  });

  it('the outbid note when you were leading and someone else bids', () => {
    expect(bidCue(8, 5, 8)).toBe('outbid');
  });
});

describe('the timer', () => {
  it('clicks at 5, 4, 2 and 1 seconds left; 1 is the last click', () => {
    const cues = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((s) => [s, countdownCue(s)]);
    expect(cues.filter(([, c]) => c !== null)).toEqual([
      [5, 'tick'],
      [4, 'tick'],
      [2, 'tick'],
      [1, 'last'],
    ]);
  });

  it('stays quiet at 6 and 3, where "going once" and "going twice" already sound', () => {
    expect(countdownCue(6)).toBeNull();
    expect(countdownCue(3)).toBeNull();
  });
});
