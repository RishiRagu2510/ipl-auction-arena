// A simulated player for the 3D feasibility test (P6-01): connects to /ws/spike through the
// server's artificial lag, syncs its clock with the README method (quickest of 8 pings), and as a
// batter presses at the contact time plus its own human error, stamped with its estimate of
// server time. Its own clock can be skewed, as a real phone's is.

import type { SpikeClientMessage, SpikePick, SpikeServerMessage } from '@arena/contracts';
import { type ClockSample, clockOffset } from '@arena/cricket-physics';
import WebSocket from 'ws';
import { ORIGIN } from './client';

export interface SpikePlayerOptions {
  url: string;
  cookie: string;
  lag?: number;
  jitter?: number;
  /** How far this client's clock is off, ms. */
  skewMs?: number;
}

export class SpikePlayer {
  readonly received: SpikeServerMessage[] = [];
  /** Messages no wait has taken yet; a wait takes the oldest that matches. */
  private readonly unread: SpikeServerMessage[] = [];
  private waiters: Array<{
    test: (m: SpikeServerMessage) => boolean;
    done: (m: SpikeServerMessage) => void;
  }> = [];
  offsetMs = 0;
  rttMs = 0;
  /** As batter: the press error for each delivery (ms after contact), or null to leave the ball. */
  pressError: (deliveryNo: number) => number | null = () => 0;
  shot: 'DRIVE' | 'DEFEND' = 'DRIVE';
  /** As bowler: answer each pick request with this pick (null: let the deadline pass). */
  autoPick: ((deliveryNo: number) => SpikePick | null) | null = null;
  private timers = new Set<NodeJS.Timeout>();

  private constructor(
    readonly ws: WebSocket,
    private readonly skew: number,
  ) {
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as SpikeServerMessage;
      this.received.push(m);
      this.react(m);
      const w = this.waiters.find((x) => x.test(m));
      if (w) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.done(m);
      } else this.unread.push(m);
    });
  }

  static open(o: SpikePlayerOptions): Promise<SpikePlayer> {
    const q = `?lag=${o.lag ?? 0}&jitter=${o.jitter ?? 0}`;
    const ws = new WebSocket(`${o.url.replace('http', 'ws')}/ws/spike${q}`, {
      headers: { ...ORIGIN, cookie: o.cookie },
    });
    return new Promise((resolve, reject) => {
      ws.on('open', () => resolve(new SpikePlayer(ws, o.skewMs ?? 0)));
      ws.on('error', reject);
    });
  }

  /** This client's own clock. */
  now() {
    return Date.now() + this.skew;
  }
  send(m: SpikeClientMessage) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(m));
  }
  next<T extends SpikeServerMessage['t']>(
    t: T,
    test: (m: Extract<SpikeServerMessage, { t: T }>) => boolean = () => true,
    ms = 20_000,
  ): Promise<Extract<SpikeServerMessage, { t: T }>> {
    const match = (m: SpikeServerMessage) => m.t === t && test(m as never);
    const i = this.unread.findIndex(match);
    if (i >= 0) return Promise.resolve(this.unread.splice(i, 1)[0] as never);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${t} in time`)), ms);
      this.waiters.push({
        test: match,
        done: (m) => {
          clearTimeout(timer);
          resolve(m as never);
        },
      });
    });
  }

  /** README: estimate server time from the quickest of several round trips. */
  async syncClock(pings = 8) {
    const samples: ClockSample[] = [];
    for (let i = 0; i < pings; i++) {
      const c = this.now();
      this.send({ t: 'ping', c });
      const pong = await this.next('pong', (m) => m.c === c);
      samples.push({ sentAt: c, serverAt: pong.s, receivedAt: this.now() });
    }
    ({ offsetMs: this.offsetMs, rttMs: this.rttMs } = clockOffset(samples));
  }
  serverNow() {
    return this.now() + this.offsetMs;
  }

  private react(m: SpikeServerMessage) {
    if (m.t === 'delivery') {
      const err = this.pressError(m.deliveryNo);
      if (err === null) return;
      // Press when this client believes server time is contact + error.
      const wait = m.contactAt + err - this.serverNow();
      const t = setTimeout(
        () => {
          this.timers.delete(t);
          this.send({
            t: 'press',
            deliveryNo: m.deliveryNo,
            stampedAt: this.serverNow(),
            shot: this.shot,
            aimDeg: 20,
          });
        },
        Math.max(0, wait),
      );
      this.timers.add(t);
    }
    if (m.t === 'pick_now' && this.autoPick) {
      const pick = this.autoPick(m.deliveryNo);
      if (pick) this.send({ t: 'pick', deliveryNo: m.deliveryNo, pick });
    }
  }

  close() {
    for (const t of this.timers) clearTimeout(t);
    this.ws.close();
  }
  /** A dropped connection (no close handshake). */
  kill() {
    for (const t of this.timers) clearTimeout(t);
    this.ws.terminate();
  }
}
