// The pointer tour (docs/adr/0084): which part shows, where its box goes; and the tour in pictures.
import { afterEach, describe, expect, it } from 'vitest';
import {
  guideSeen,
  place,
  SCREENS,
  screenFor,
  screenSeen,
  startGuide,
  stopGuide,
} from '../src/tour/guide-steps';
import { STEPS } from '../src/tour/steps';

afterEach(stopGuide);
const page =
  (...on: string[]) =>
  (at: string) =>
    on.includes(at);

describe('which part of the tour shows', () => {
  it('nothing for an account from before, or once skipped', () => {
    expect(screenFor(guideSeen(), page('create'))).toBeNull();
    startGuide();
    expect(screenFor(guideSeen(), page('create'))?.id).toBe('HOME');
    stopGuide();
    expect(screenFor(guideSeen(), page('create'))).toBeNull();
  });
  it('each screen once, and the tour ends after the last', () => {
    startGuide();
    screenSeen('HOME');
    expect(screenFor(guideSeen(), page('create'))).toBeNull();
    expect(screenFor(guideSeen(), page('invite', 'enter'))?.id).toBe('LEAGUE');
    for (const s of SCREENS) screenSeen(s.id);
    expect(guideSeen()).toBeNull();
  });
  it('the auction only with a player to bid for; a friend who cannot start sees the tabs', () => {
    startGuide();
    expect(screenFor(guideSeen(), page('squads'))).toBeNull();
    expect(screenFor(guideSeen(), page('squads', 'bid'))?.id).toBe('AUCTION');
    expect(screenFor(guideSeen(), page('tabs'))?.id).toBe('SEASON');
  });
});

describe('where the box goes', () => {
  const size = { width: 320, height: 160 };
  const view = { width: 1280, height: 800 };
  const hits = (
    p: { left: number; top: number },
    b: { left: number; top: number; width: number; height: number },
  ) =>
    p.left < b.left + b.width &&
    b.left < p.left + size.width &&
    p.top < b.top + b.height &&
    b.top < p.top + size.height;

  it('below, or above when there is no room below', () => {
    expect(place({ left: 500, top: 100, width: 100, height: 40 }, size, view).top).toBe(154);
    expect(place({ left: 500, top: 700, width: 100, height: 40 }, size, view).top).toBe(526);
  });
  it('inside the screen, and never over the Bid button', () => {
    const bid = { left: 160, top: 520, width: 540, height: 56 };
    for (const v of [view, { width: 375, height: 667 }])
      for (let top = 0; top < v.height; top += 40)
        for (const height of [40, 200, 900]) {
          const b = v.width < 400 ? { ...bid, left: 12, width: 351, top: 600 } : bid;
          const p = place({ left: 20, top, width: 300, height }, size, v, [b]);
          expect(p.left).toBeGreaterThanOrEqual(12);
          expect(p.left + size.width).toBeLessThanOrEqual(v.width - 12);
          expect(p.top).toBeGreaterThanOrEqual(12);
          expect(p.top + size.height).toBeLessThanOrEqual(v.height - 12);
          expect(hits(p, b)).toBe(false);
        }
  });
});

it('the tour in pictures has one step for each picture', () => {
  expect(new Set(STEPS.map((s) => s.scene)).size).toBe(STEPS.length);
});
