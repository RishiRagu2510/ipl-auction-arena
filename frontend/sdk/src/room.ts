// The live-room connection (README "Real time"; ADR 0019). It enters a league's room with a seat
// token, keeps the last room event it saw, and after a drop reconnects and RESUMEs from it, so
// nothing is missed or repeated. It stops when the seat moved to another tab, or when the account
// is live in another league's room.
import { PROTOCOL_VERSION, type ServerEvent } from '@arena/contracts';
import { ServerClock } from './clock';

export type RoomStatus =
  | { kind: 'connecting' }
  | { kind: 'live' }
  | { kind: 'reconnecting'; attempt: number }
  | { kind: 'moved' }
  | { kind: 'elsewhere'; leagueId: string; name: string }
  | { kind: 'closed'; reason: string };

/** Per-connection replies that are not room events and do not advance the room's seq. */
const NOT_ROOM_EVENTS = new Set(['pong', 'error', 'bid.rejected']);

interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface RoomOptions {
  /** The WebSocket address, such as wss://example.com/ws. */
  url: string;
  /** A fresh seat token for this league (POST /api/leagues/:id/seat). */
  seat: () => Promise<string>;
  onEvent: (e: ServerEvent) => void;
  onStatus: (s: RoomStatus) => void;
  WebSocketImpl?: new (url: string) => SocketLike;
  /** Backoff before reconnect attempt n (ms). */
  backoff?: (attempt: number) => number;
  pingMs?: number;
  uuid?: () => string;
}

export class RoomConnection {
  readonly clock = new ServerClock();
  private socket: SocketLike | null = null;
  private lastSeq: number | null = null;
  private attempt = 0;
  private stopped = false;
  /** He asked to be live here instead of in the other room. */
  private move = false;
  /** Asked to enter, not answered yet. */
  private entering = false;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly Ws: new (
    url: string,
  ) => SocketLike;
  private readonly uuid: () => string;

  constructor(private readonly o: RoomOptions) {
    this.Ws = o.WebSocketImpl ?? (WebSocket as unknown as new (url: string) => SocketLike);
    this.uuid = o.uuid ?? (() => crypto.randomUUID());
  }

  /** The last room event received (what a RESUME starts after). */
  get seq(): number | null {
    return this.lastSeq;
  }

  connect(): void {
    this.stopped = false;
    this.o.onStatus(
      this.attempt === 0 ? { kind: 'connecting' } : { kind: 'reconnecting', attempt: this.attempt },
    );
    const ws = new this.Ws(this.o.url);
    this.socket = ws;
    ws.onopen = async () => {
      try {
        await this.enter();
      } catch {
        ws.close(4000, 'no seat');
      }
    };
    ws.onmessage = (ev) => this.receive(String(ev.data));
    // The end of an older connection says nothing about this one.
    ws.onclose = (ev) => {
      if (this.socket === ws) this.closed(ev.code);
    };
    ws.onerror = () => {};
  }

  private async enter(): Promise<void> {
    const seatToken = await this.o.seat();
    this.send('room.enter', {
      seatToken,
      ...(this.lastSeq === null ? {} : { lastSeq: this.lastSeq }),
      ...(this.move ? { move: true } : {}),
    });
    // A room where nothing was missed says nothing. Commands are answered in order: a pong without a
    // refusal before it means he is in.
    this.entering = true;
    this.send('ping', { clientTime: Date.now() });
  }

  /** Live in another room: leaves that one and enters this one. */
  enterHere(): void {
    this.move = true;
    if (this.socket?.readyState !== 1) {
      this.connect();
      return;
    }
    this.stopped = false;
    this.o.onStatus({ kind: 'connecting' });
    const ws = this.socket;
    this.enter().catch(() => ws.close(4000, 'no seat'));
  }

  /** Sends a command; returns its commandId. */
  send(type: string, payload: object): string {
    const commandId = this.uuid();
    if (this.socket?.readyState === 1)
      this.socket.send(JSON.stringify({ v: PROTOCOL_VERSION, commandId, type, payload }));
    return commandId;
  }

  /** Leaves the room for good (no reconnect). */
  close(): void {
    this.stopped = true;
    this.stopPing();
    if (this.socket?.readyState === 1) this.send('room.leave', {});
    this.socket?.close(1000, 'left');
    this.o.onStatus({ kind: 'closed', reason: 'left' });
  }

  private receive(raw: string): void {
    let e: ServerEvent;
    try {
      e = JSON.parse(raw) as ServerEvent;
    } catch {
      return;
    }
    if (e.type === 'pong') {
      this.clock.addSample(e.payload.clientTime, e.payload.serverTime);
      if (this.entering) this.becameLive();
      return;
    }
    if (e.type === 'error') this.entering = false;
    if (e.type === 'room.state') {
      this.lastSeq = e.seq; // a fresh snapshot: events continue after it
      this.becameLive();
    } else if (!NOT_ROOM_EVENTS.has(e.type)) {
      if (this.lastSeq !== null && e.seq <= this.lastSeq) return; // already seen
      this.lastSeq = e.seq;
      this.becameLive();
    }
    if (e.type === 'error' && e.payload.code === 'ALREADY_LIVE_ELSEWHERE' && e.payload.liveLeague) {
      this.stopped = true;
      this.o.onStatus({
        kind: 'elsewhere',
        leagueId: e.payload.liveLeague.leagueId,
        name: e.payload.liveLeague.name,
      });
    }
    if (e.type === 'seat.moved') {
      this.stopped = true;
      this.stopPing();
      // Done with: "Continue here" begins a new connection.
      const old = this.socket;
      this.socket = null;
      old?.close(1000, 'moved');
      this.o.onStatus({ kind: 'moved' });
    }
    this.o.onEvent(e);
  }

  private becameLive(): void {
    this.move = false;
    this.entering = false;
    if (this.attempt !== 0 || !this.pinger) {
      this.attempt = 0;
      this.o.onStatus({ kind: 'live' });
      this.startPing();
    }
  }

  private startPing(): void {
    this.stopPing();
    const ping = () => this.send('ping', { clientTime: Date.now() });
    ping();
    this.pinger = setInterval(ping, this.o.pingMs ?? 10_000);
  }

  private stopPing(): void {
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
  }

  private closed(code: number): void {
    this.stopPing();
    this.socket = null;
    if (this.stopped) return;
    if (code === 4401) {
      this.o.onStatus({ kind: 'closed', reason: 'signed-out' });
      return;
    }
    if (code === 4409) {
      this.o.onStatus({ kind: 'moved' });
      return;
    }
    this.attempt++;
    this.o.onStatus({ kind: 'reconnecting', attempt: this.attempt });
    const wait = (this.o.backoff ?? ((n) => Math.min(10_000, 500 * 2 ** (n - 1))))(this.attempt);
    setTimeout(() => {
      if (!this.stopped) this.connect();
    }, wait);
  }
}
