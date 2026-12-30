// When the tour opens by itself (docs/adr/0083).
import { afterEach, expect, it } from 'vitest';
import { STEPS, tourOpens, tourSeen, wantTour } from '../src/tour/steps';

afterEach(tourSeen);

it('opens for somebody who has just signed up, until seen', () => {
  expect(tourOpens('/home', true)).toBe(false); // everybody else
  wantTour();
  expect(tourOpens('/home', true)).toBe(true);
  tourSeen();
  expect(tourOpens('/home', true)).toBe(false);
});
it('never while signing up or over the live room', () => {
  wantTour();
  expect(tourOpens('/welcome', true)).toBe(false);
  expect(tourOpens('/home', false)).toBe(false);
  expect(tourOpens('/league/x/room', true)).toBe(false);
  expect(tourOpens('/league/x', true)).toBe(true);
});
it('has one step for each picture', () => {
  expect(new Set(STEPS.map((s) => s.scene)).size).toBe(STEPS.length);
});
