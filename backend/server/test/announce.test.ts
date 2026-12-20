// Room announcements after a committed change ride out a Valkey outage (ROADMAP P7-01 drill;
// docs/adr/0055). The drill found lineups and ready presses answered 500 while Valkey restarted,
// although the change was saved. Now each event is tried again for a few seconds, then given up
// with a log line: the request succeeds, and no event is ever sent twice.
import { describe, expect, it, vi } from 'vitest';
import { announce } from '../src/services/matches';
import type { RoomEvents } from '../src/ws/room-events';

const events = (failures: number) => {
  const sent: string[] = [];
  let left = failures;
  const ev = {
    publish: vi.fn(async (_league: string, type: string) => {
      if (left-- > 0) throw new Error('Connection is closed.');
      sent.push(type);
      return sent.length;
    }),
  } as unknown as RoomEvents;
  return { ev, sent };
};

describe('announce', () => {
  it('Valkey back within the retries: every event goes out once, in order', async () => {
    const { ev, sent } = events(3);
    await announce(
      { events: ev },
      'league',
      [
        { type: 'matches.progress', payload: { submitted: 1, ready: 0 } },
        { type: 'matches.played', payload: { seasonNo: 1, matchday: 2 } },
      ],
      1,
    );
    expect(sent).toEqual(['matches.progress', 'matches.played']);
  });
  it('Valkey still down: the caller is not failed; the rest is given up after a log line', async () => {
    const { ev, sent } = events(1_000);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(
      announce(
        { events: ev },
        'league',
        [{ type: 'matches.progress', payload: { submitted: 1, ready: 0 } }],
        1,
      ),
    ).resolves.toBeUndefined();
    expect(sent).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/not told the room/));
    warn.mockRestore();
  });
});
