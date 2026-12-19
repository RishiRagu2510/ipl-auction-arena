// Scheduled sessions on screen (P3-03; docs/adr/0039): the local time a person picks becomes the
// start the server stores, and how a session reads in that person's time zone.
import { describe, expect, it } from 'vitest';
import { localInputValue, sessionWhen, startsAtFrom, urlBase64ToBytes } from '../src/sessions/time';

describe('session times', () => {
  it('a datetime-local value is the person’s own time zone', () => {
    const ms = startsAtFrom('2026-12-24T20:30');
    expect(ms).toBe(new Date(2026, 11, 24, 20, 30).getTime());
    expect(localInputValue(ms as number)).toBe('2026-12-24T20:30');
    expect(startsAtFrom('')).toBeNull();
    expect(startsAtFrom('not a time')).toBeNull();
  });
  it('reads relative to now', () => {
    const now = new Date(2026, 11, 24, 20, 0).getTime();
    expect(sessionWhen(now + 15 * 60_000, now)).toMatch(/in 15 minutes$/);
    expect(sessionWhen(now + 3 * 60 * 60_000, now)).toMatch(/in 3 hours$/);
    expect(sessionWhen(now + 3 * 24 * 60 * 60_000, now)).toMatch(/in 3 days$/);
  });
  it('decodes the push key the server publishes', () => {
    expect([...urlBase64ToBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
  });
});
