// The chat's state on screen (P1-13): the history page plus live events, kept in message order,
// without duplicates (a RESUME can replay a message the history already had).
import type { ChatHistoryResponse, ChatMessage, ServerEvent } from '@arena/contracts';

export interface ChatState {
  messages: ChatMessage[];
  /** Older messages exist on the server. */
  more: boolean;
  /** My mute in this league: until (epoch ms, null = until unmuted), or null when not muted. */
  myMute: { until: number | null } | null;
}

export const emptyChat: ChatState = { messages: [], more: false, myMute: null };

/** At most this many messages stay on screen (older ones can be loaded again). */
export const KEEP_ON_SCREEN = 200;

function merge(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();
  for (const m of [...a, ...b]) byId.set(m.messageId, m);
  return [...byId.values()].sort((x, y) => x.messageId - y.messageId);
}

/** The newest page from the server, merged with anything already on screen. */
export function withHistory(s: ChatState, page: ChatHistoryResponse): ChatState {
  return { messages: merge(s.messages, page.messages), more: page.more, myMute: page.myMute };
}

/** An older page (the "Show earlier messages" button). */
export function withOlder(s: ChatState, page: ChatHistoryResponse): ChatState {
  return { ...s, messages: merge(page.messages, s.messages), more: page.more };
}

/** A room event; anything that is not chat leaves the state as it is. */
export function applyChat(s: ChatState, e: ServerEvent, myUserId: string | null): ChatState {
  switch (e.type) {
    case 'chat.message': {
      const messages = merge(s.messages, [e.payload]);
      return { ...s, messages: messages.slice(-KEEP_ON_SCREEN) };
    }
    case 'chat.deleted':
      return { ...s, messages: s.messages.filter((m) => m.messageId !== e.payload.messageId) };
    case 'chat.muted':
      return e.payload.userId === myUserId ? { ...s, myMute: { until: e.payload.until } } : s;
    case 'chat.unmuted':
      return e.payload.userId === myUserId ? { ...s, myMute: null } : s;
    default:
      return s;
  }
}

/** Takes a message off my screen (after I report it). */
export function withoutMessage(s: ChatState, messageId: number): ChatState {
  return { ...s, messages: s.messages.filter((m) => m.messageId !== messageId) };
}

/** Whether a mute still applies at `now`. */
export function isMuted(s: ChatState, now: number): boolean {
  return s.myMute !== null && (s.myMute.until === null || s.myMute.until > now);
}
