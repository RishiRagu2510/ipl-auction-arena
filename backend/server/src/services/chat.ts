// League chat on the server (P1-13; docs/adr/0026): the gateway's chat.send, the history and the
// moderation calls, putting the league module's chat together with names (identity), the real
// names allowed by the filter (catalog) and the room stream.

import { catalogNames } from '@arena/catalog';
import type { ChatMessage, ErrorCode } from '@arena/contracts';
import { displayNames, FORMER_OWNER } from '@arena/identity';
import {
  activeMute,
  type ChatFilter,
  chatBody,
  createChatFilter,
  hideMessage,
  memberFranchise,
  type StoredMessage,
  saveMessage,
} from '@arena/league';
import type { Db } from '../db/client';
import type { ValkeyClient } from '../valkey/client';
import type { RoomEvents } from '../ws/room-events';

/** How long a built filter is used before the catalog's names are read again. */
const FILTER_REFRESH_MS = 60 * 60_000;

export class ChatService {
  private filter: { built: number; filter: Promise<ChatFilter> } | null = null;

  constructor(
    private readonly deps: { db: Db; valkey: ValkeyClient; prefix: string; events: RoomEvents },
  ) {}

  private chatFilter(): Promise<ChatFilter> {
    if (!this.filter || Date.now() - this.filter.built > FILTER_REFRESH_MS) {
      const filter = catalogNames(this.deps.db).then(createChatFilter);
      filter.catch(() => {
        this.filter = null;
      });
      this.filter = { built: Date.now(), filter };
    }
    return this.filter.filter;
  }

  /**
   * A member's chat.send, checked in order: still a member, not muted, the text, one per second;
   * then masked, saved and published to the room. Returns an error code, or null when sent.
   */
  async send(leagueId: string, userId: string, raw: string): Promise<ErrorCode | null> {
    const { db, valkey, prefix, events } = this.deps;
    const franchiseId = await memberFranchise(db, leagueId, userId);
    if (franchiseId === null) return 'NOT_A_MEMBER';
    if (await activeMute(db, leagueId, userId)) return 'MUTED';
    const body = chatBody(raw);
    if (body === null) return 'VALIDATION_FAILED';
    const fresh = await valkey.set(`${prefix}:chat:rate:${userId}`, '1', 'PX', 1000, 'NX');
    if (fresh !== 'OK') return 'RATE_LIMITED';
    const masked = (await this.chatFilter()).mask(body);
    const saved = await saveMessage(db, { leagueId, userId, franchiseId, body: masked });
    const [message] = await withNames(db, [saved]);
    await events.publish(leagueId, 'chat.message', message as ChatMessage);
    return null;
  }
}

/** Adds each sender's display name ("Former owner" for a deleted account). */
export async function withNames(db: Db, messages: StoredMessage[]): Promise<ChatMessage[]> {
  const names = await displayNames(
    db,
    messages.flatMap((m) => (m.userId ? [m.userId] : [])),
  );
  return messages.map((m) => ({
    ...m,
    userName: (m.userId && names.get(m.userId)) || FORMER_OWNER,
  }));
}

/** Hides a message for everyone and tells the room (admin; the page comes with P1-14). */
export async function hideChatMessage(
  deps: { db: Db; events: RoomEvents },
  messageId: number,
): Promise<boolean> {
  const leagueId = await hideMessage(deps.db, messageId);
  if (!leagueId) return false;
  await deps.events.publish(leagueId, 'chat.deleted', { messageId });
  return true;
}
