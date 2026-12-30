// The finished auction stays on show for 10 minutes (docs/adr/0082).
import { describe, expect, it } from 'vitest';
import { clock, heldView } from '../src/auction/after';
import type { AuctionView } from '../src/auction/state';

const view = (phase: AuctionView['phase']) => ({ phase, finished: false }) as AuctionView;

describe('the finished auction stays', () => {
  it('while the time runs and the trade window is what comes next', () => {
    expect(heldView(view('TRADES'), 1000, 999)).toMatchObject({ phase: 'AUCTION', finished: true });
  });
  it('not once the time is up, after Continue, or for somebody who was not there', () => {
    for (const until of [1000, 0, null])
      expect(heldView(view('TRADES'), until, 1000)?.phase).toBe('TRADES');
  });
  it('and not once the season has started', () => {
    expect(heldView(view('LEAGUE_STAGE'), 1000, 1)?.phase).toBe('LEAGUE_STAGE');
  });
  it('counts down in minutes and seconds', () => {
    expect([clock(600_000), clock(59_400), clock(-5)]).toEqual(['10:00', '1:00', '0:00']);
  });
});
