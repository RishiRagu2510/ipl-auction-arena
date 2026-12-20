// One member's live-room connection for the load runner: enters with a seat token, follows the
// room (lot, purses), checks event order, measures each bid's reply, and RESUMEs after a drop,
// trying the next WebSocket server when one is gone (P1-15).
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import type { LotSeen, Me } from './bidder';
import { SeqTracker } from './measure';

const PROTOCOL_VERSION = 1;
/** Replies sent to one connection only; they repeat its last seq and are not room events. */
const DIRECT = new Set(['bid.rejected', 'error', 'pong', 'seat.moved', 'room.state']);

interface Msg {
  v: number;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

export interface ClientDeps {
  httpUrl: string;
  wsUrls: string[];
  leagueId: string;
  cookie: string;
  franchiseId: number;
}

export class RoomClient {
  readonly tracker = new SeqTracker();
  lot: LotSeen | null = null;
  me: Me;
  /** Bid replies in ms: from sending a bid to its bid.placed (accepted) or bid.rejected. */
  readonly ackMs: number[] = [];
  readonly rejected = new Map<string, number>();
  accepted = 0;
  /** bid.placed seqs this client saw (for the ledger check). */
  readonly placedSeqs = new Set<number>();
  readonly sold = new Map<string, number>(); // lotId -> franchiseId
  readonly unexpectedErrors: string[] = [];
  /** Each bid's outcome by commandId: 'accepted' or the refusal code. */
  readonly outcomes = new Map<string, string>();
  reconnects = 0;
  /** ms from a drop to being back in the room (pong after room.enter). */
  readonly backMs: number[] = [];
  onChange: (c: RoomClient, e: Msg) => void = () => {};

  private ws: WebSocket | null = null;
  private wsIndex = 0;
  private closing = false;
  private pending = new Map<string, { at: number; amount: number; lotId: string }>();
  private droppedAt: number | null = null;
  private entered: (() => void) | null = null;

  constructor(private readonly d: ClientDeps) {
    this.me = { franchiseId: d.franchiseId, purse: 0, squad: 0, overseas: 0 };
    this.wsIndex = d.franchiseId % d.wsUrls.length;
  }

  private async seat(): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${this.d.httpUrl}/api/leagues/${this.d.leagueId}/seat`, {
        method: 'POST',
        headers: { cookie: this.d.cookie, origin: this.d.httpUrl },
      });
      if (res.ok) return ((await res.json()) as { seatToken: string }).seatToken;
      if (attempt > 20) throw new Error(`seat failed: ${res.status}`);
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
    }
  }

  /** Connects (or reconnects with RESUME); resolves once the server answered room.enter. */
  async connect(): Promise<void> {
    const seatToken = await this.seat();
    const url = this.d.wsUrls[this.wsIndex % this.d.wsUrls.length] as string;
    const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`, {
      headers: { cookie: this.d.cookie, origin: this.d.httpUrl },
    });
    this.ws = ws;
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => this.receive(JSON.parse(String(raw)) as Msg));
    ws.on('close', () => {
      if (this.ws !== ws || this.closing) return;
      void this.recover();
    });
    ws.on('error', () => {});
    const resume = this.tracker.lastSeq > 0 ? { lastSeq: this.tracker.lastSeq } : {};
    const back = new Promise<void>((r) => {
      this.entered = r;
    });
    this.send('room.enter', { seatToken, ...resume });
    // Commands run in order on the server: the pong comes after room.enter was handled.
    this.send('ping', { clientTime: Date.now() });
    await back;
  }

  /** A drop: try again (the next server if this one is gone) and RESUME from the last event. */
  private async recover() {
    this.droppedAt ??= Date.now();
    this.pending.clear();
    for (let attempt = 0; !this.closing; attempt++) {
      try {
        if (attempt > 0) this.wsIndex++;
        await this.connect();
        this.reconnects++;
        return;
      } catch {
        await new Promise((r) => setTimeout(r, Math.min(1000, 50 * 2 ** attempt)));
      }
    }
  }

  /** Drops the connection from this side, as a lost network would (reconnect storm). */
  drop() {
    this.droppedAt = Date.now();
    this.ws?.terminate();
  }

  close() {
    this.closing = true;
    this.ws?.close();
  }

  /** Commands while the connection is (re)opening are not sent, as a real app's button would be off. */
  notSent = 0;
  send(type: string, payload: object): string {
    const commandId = randomUUID();
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, commandId, type, payload }));
    else this.notSent++;
    return commandId;
  }

  bid(amount: number) {
    if (!this.lot) return;
    return this.bidAt(this.lot.lotId, amount, this.lot.priceSeq);
  }

  /** A bid on a price this client may not have seen itself (the double-bid scenario). */
  bidAt(lotId: string, amount: number, seenSeq: number): string {
    const open = this.ws?.readyState === WebSocket.OPEN;
    const id = this.send('bid', { lotId, amount, seenSeq });
    if (open) this.pending.set(id, { at: Date.now(), amount, lotId });
    return id;
  }

  private settle(
    match: (p: { amount: number; lotId: string }, id: string) => boolean,
    outcome: string,
  ) {
    for (const [id, p] of this.pending)
      if (match(p, id)) {
        this.ackMs.push(Date.now() - p.at);
        this.pending.delete(id);
        this.outcomes.set(id, outcome);
        return true;
      }
    return false;
  }

  private receive(m: Msg) {
    const p = m.payload;
    if (m.type === 'pong') {
      if (this.droppedAt !== null) {
        this.backMs.push(Date.now() - this.droppedAt);
        this.droppedAt = null;
      }
      this.entered?.();
      this.entered = null;
      return;
    }
    if (m.type === 'room.state') {
      this.tracker.snapshot(m.seq);
      const mine = (
        p.franchises as {
          franchiseId: number;
          purse: number;
          squadSize: number;
          overseas: number;
        }[]
      ).find((f) => f.franchiseId === this.me.franchiseId);
      if (mine)
        this.me = { ...this.me, purse: mine.purse, squad: mine.squadSize, overseas: mine.overseas };
      const lot = p.lot as {
        lotId: string;
        player: { basePrice: number; isOverseas: boolean };
        current: { franchiseId: number; amount: number } | null;
        priceSeq?: number;
      } | null;
      this.lot = lot
        ? {
            lotId: lot.lotId,
            base: lot.player.basePrice,
            overseas: lot.player.isOverseas,
            current: lot.current,
            priceSeq: lot.priceSeq ?? m.seq,
          }
        : null;
    } else if (!DIRECT.has(m.type)) this.tracker.see(m.seq);

    switch (m.type) {
      case 'lot.opened': {
        const player = p.player as { basePrice: number; isOverseas: boolean };
        this.lot = {
          lotId: p.lotId as string,
          base: player.basePrice,
          overseas: player.isOverseas,
          current: null,
          priceSeq: m.seq,
        };
        break;
      }
      case 'bid.placed': {
        this.placedSeqs.add(m.seq);
        const f = p.franchiseId as number;
        const amount = p.amount as number;
        if (this.lot && this.lot.lotId === p.lotId)
          this.lot = { ...this.lot, current: { franchiseId: f, amount }, priceSeq: m.seq };
        if (
          f === this.me.franchiseId &&
          this.settle((x) => x.amount === amount && x.lotId === p.lotId, 'accepted')
        )
          this.accepted++;
        break;
      }
      case 'bid.rejected': {
        const id = (p.commandId as string) ?? '';
        const code = p.code as string;
        if (this.settle((_, x) => x === id, code)) {
          this.rejected.set(code, (this.rejected.get(code) ?? 0) + 1);
        }
        break;
      }
      case 'lot.sold': {
        this.sold.set(p.lotId as string, p.franchiseId as number);
        if (p.franchiseId === this.me.franchiseId) {
          this.me = {
            ...this.me,
            purse: this.me.purse - (p.price as number),
            squad: this.me.squad + 1,
            overseas: this.me.overseas + (this.lot?.overseas ? 1 : 0),
          };
        }
        this.lot = null;
        break;
      }
      case 'lot.unsold':
        this.lot = null;
        break;
      case 'error':
        this.unexpectedErrors.push(p.code as string);
        break;
      default:
    }
    this.onChange(this, m);
  }
}
