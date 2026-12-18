// The chat panel's state (P1-13): history and live events merged in order without duplicates,
// hidden and reported messages taken away, and my mute followed (only mine).
import type { ChatMessage, ServerEvent } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyChat,
  emptyChat,
  isMuted,
  KEEP_ON_SCREEN,
  withHistory,
  withOlder,
  withoutMessage,
} from '../src/chat/state';

const ME = '2b7f1c9e-8a3d-4f1b-9c2e-1d4a5b6c7d8e';
const OTHER = '3c8a2d0f-9b4e-4a2c-8d3f-2e5b6c7d8e9f';
const msg = (id: number, body = `message ${id}`): ChatMessage => ({
  messageId: id,
  userId: OTHER,
  franchiseId: 1,
  userName: 'Ravi',
  body,
  sentAt: 1797600000000 + id,
});
const ev = (seq: number, type: string, payload: object) =>
  ({ v: 1, seq, at: 1797600000000, type, payload }) as ServerEvent;

describe('chat state', () => {
  it('merges the history and live messages in order, once each (RESUME can replay)', () => {
    let s = withHistory(emptyChat, { messages: [msg(2), msg(3)], more: true, myMute: null });
    s = applyChat(s, ev(10, 'chat.message', msg(4)), ME);
    s = applyChat(s, ev(11, 'chat.message', msg(3)), ME); // replayed
    s = withOlder(s, { messages: [msg(1)], more: false, myMute: null });
    expect(s.messages.map((m) => m.messageId)).toEqual([1, 2, 3, 4]);
    expect(s.more).toBe(false);
  });

  it('a hidden message goes for everyone; a reported one goes for me', () => {
    let s = withHistory(emptyChat, {
      messages: [msg(1), msg(2), msg(3)],
      more: false,
      myMute: null,
    });
    s = applyChat(s, ev(5, 'chat.deleted', { messageId: 2 }), ME);
    s = withoutMessage(s, 3);
    expect(s.messages.map((m) => m.messageId)).toEqual([1]);
  });

  it('follows my mute only, and a timed mute ends on its own', () => {
    let s = applyChat(emptyChat, ev(1, 'chat.muted', { userId: OTHER, until: null }), ME);
    expect(s.myMute).toBeNull();
    s = applyChat(s, ev(2, 'chat.muted', { userId: ME, until: 1797600600000 }), ME);
    expect(isMuted(s, 1797600599999)).toBe(true);
    expect(isMuted(s, 1797600600000)).toBe(false);
    s = applyChat(s, ev(3, 'chat.muted', { userId: ME, until: null }), ME);
    expect(isMuted(s, Number.MAX_SAFE_INTEGER)).toBe(true);
    s = applyChat(s, ev(4, 'chat.unmuted', { userId: ME }), ME);
    expect(s.myMute).toBeNull();
  });

  it(`keeps at most ${KEEP_ON_SCREEN} messages on screen, the newest`, () => {
    let s = emptyChat;
    for (let i = 1; i <= KEEP_ON_SCREEN + 5; i++)
      s = applyChat(s, ev(i, 'chat.message', msg(i)), ME);
    expect(s.messages).toHaveLength(KEEP_ON_SCREEN);
    expect(s.messages[0]?.messageId).toBe(6);
  });

  it('other room events leave the chat alone', () => {
    const s = withHistory(emptyChat, { messages: [msg(1)], more: false, myMute: null });
    expect(applyChat(s, ev(9, 'auction.paused', {}), ME)).toBe(s);
  });
});
