// Room events (README "Event bus"; docs/adr/0019). Each league's room has a Valkey stream whose
// entry ids are 0-<seq>, with seq counting 1, 2, 3 ... per room. A client that drops sends the
// last seq it saw and gets exactly the events after it; one that missed more than the stream
// keeps gets a fresh room.state instead.
import { PROTOCOL_VERSION, ServerEvent } from '@arena/contracts';
import type { ValkeyClient } from '../valkey/client';

/** Events kept per room for RESUME (a mega auction makes a few thousand). */
export const STREAM_KEEP = 5000;

const PUBLISH = `
local seq = redis.call('INCR', KEYS[2])
local event = string.gsub(ARGV[1], '"seq":0,', '"seq":' .. seq .. ',', 1)
redis.call('XADD', KEYS[1], 'MAXLEN', '~', ARGV[2], '0-' .. seq, 'e', event)
return seq`;

export type RoomEvent = Extract<ServerEvent, { seq: number }>;
type Payload<T extends RoomEvent['type']> = Extract<RoomEvent, { type: T }>['payload'];

export class RoomEvents {
  constructor(
    private readonly valkey: ValkeyClient,
    private readonly prefix: string,
  ) {}

  stream(leagueId: string) {
    return `${this.prefix}:room:${leagueId}:events`;
  }
  private seqKey(leagueId: string) {
    return `${this.prefix}:room:${leagueId}:seq`;
  }

  /** Appends one event and returns its seq. The payload is checked against the contract first. */
  async publish<T extends RoomEvent['type']>(
    leagueId: string,
    type: T,
    payload: Payload<T>,
  ): Promise<number> {
    const event = ServerEvent.parse({ v: PROTOCOL_VERSION, seq: 0, at: Date.now(), type, payload });
    const json = JSON.stringify(event);
    if (!json.includes('"seq":0,')) throw new Error('unexpected event layout');
    return Number(
      await this.valkey.eval(
        PUBLISH,
        2,
        this.stream(leagueId),
        this.seqKey(leagueId),
        json,
        STREAM_KEEP,
      ),
    );
  }

  /** The last seq handed out for this room (0 before the first event). */
  async head(leagueId: string): Promise<number> {
    return Number((await this.valkey.get(this.seqKey(leagueId))) ?? 0);
  }

  /**
   * The events after `afterSeq`, or null when some of them are no longer kept (or the client's seq
   * is ahead of the room, as after a Valkey restart): the client then needs a fresh room.state.
   */
  async after(leagueId: string, afterSeq: number): Promise<{ seq: number; json: string }[] | null> {
    const head = await this.head(leagueId);
    if (afterSeq > head) return null;
    if (afterSeq === head) return [];
    const rows = (await this.valkey.xrange(this.stream(leagueId), `0-${afterSeq + 1}`, '+')) as [
      string,
      string[],
    ][];
    const events = rows.map(([id, fields]) => ({
      seq: Number(id.slice(2)),
      json: fields[1] as string,
    }));
    if (events[0]?.seq !== afterSeq + 1) return null;
    return events;
  }
}

/**
 * Reads new events for every room that has connections in this process and hands them out, in
 * order. One blocking reader per process (its own Valkey connection).
 */
export class RoomHub {
  private readonly rooms = new Map<
    string,
    { cursor: number; listeners: Set<(seq: number, json: string) => void> }
  >();
  private running = true;
  private readonly loop: Promise<void>;

  constructor(
    private readonly reader: ValkeyClient,
    private readonly events: RoomEvents,
  ) {
    this.loop = this.run();
  }

  /** Listens to a room; events after the room's current head arrive through `listener`. */
  async listen(
    leagueId: string,
    listener: (seq: number, json: string) => void,
  ): Promise<() => void> {
    let room = this.rooms.get(leagueId);
    if (!room) {
      room = { cursor: await this.events.head(leagueId), listeners: new Set() };
      const existing = this.rooms.get(leagueId); // another connection may have attached meanwhile
      if (existing) room = existing;
      else this.rooms.set(leagueId, room);
    }
    room.listeners.add(listener);
    return () => {
      room.listeners.delete(listener);
      if (room.listeners.size === 0 && this.rooms.get(leagueId) === room)
        this.rooms.delete(leagueId);
    };
  }

  private async run(): Promise<void> {
    while (this.running) {
      const ids = [...this.rooms.keys()];
      if (ids.length === 0) {
        await new Promise((r) => setTimeout(r, 50));
        continue;
      }
      type Reply = [string, [string, string[]][]][] | null;
      let reply: Reply;
      try {
        reply = (await this.reader.xread(
          'BLOCK',
          200,
          'STREAMS',
          ...ids.map((id) => this.events.stream(id)),
          ...ids.map((id) => `0-${this.rooms.get(id)?.cursor ?? 0}`),
        )) as Reply;
      } catch (e) {
        if (!this.running) return;
        console.error(`[ws] room reader: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      for (const [stream, entries] of reply ?? []) {
        const leagueId = stream.slice(
          this.events.stream('').length - ':events'.length,
          -':events'.length,
        );
        const room = this.rooms.get(leagueId);
        if (!room) continue;
        for (const [id, fields] of entries) {
          const seq = Number(id.slice(2));
          if (seq <= room.cursor) continue;
          room.cursor = seq;
          for (const l of room.listeners) l(seq, fields[1] as string);
        }
      }
    }
  }

  async close(): Promise<void> {
    this.running = false;
    this.reader.disconnect();
    await this.loop.catch(() => {});
  }
}
