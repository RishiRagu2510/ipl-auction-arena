// The spike page's link to a delivery (P6-01): the live server room on /ws/spike, or a demo over
// played in the browser (no server, no sign-in) so the owner can measure the frame rate on a phone.

import { type SpikeClientMessage, SpikeServerMessage } from '@arena/contracts';
import {
  ballPath,
  type ClockSample,
  clockOffset,
  flightMs,
  judgeShot,
  type Pick,
  resolveBall,
  SPIKE_TIMING,
} from '@arena/cricket-physics';

export interface SpikeLink {
  /** This device's estimate of the server's clock (ms). */
  serverNow(): number;
  readonly rttMs: number;
  send(m: SpikeClientMessage): void;
  onMessage(f: (m: SpikeServerMessage) => void): () => void;
  onClose(f: (reason: string) => void): void;
  close(): void;
}

class Listeners<T> {
  private readonly fs = new Set<(x: T) => void>();
  add(f: (x: T) => void) {
    this.fs.add(f);
    return () => this.fs.delete(f);
  }
  emit(x: T) {
    for (const f of this.fs) f(x);
  }
}

/** Opens /ws/spike (with artificial lag if asked) and syncs the clock: the quickest of 8 pings. */
export async function connectLive(o: { lag: number; jitter: number }): Promise<SpikeLink> {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/spike?lag=${o.lag}&jitter=${o.jitter}`);
  const messages = new Listeners<SpikeServerMessage>();
  const closes = new Listeners<string>();
  ws.addEventListener('message', (e) => {
    const parsed = SpikeServerMessage.safeParse(JSON.parse(String(e.data)));
    if (parsed.success) messages.emit(parsed.data);
  });
  ws.addEventListener('close', (e) => closes.emit(e.reason || `closed (${e.code})`));
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', () => reject(new Error('could not connect')), { once: true });
  });
  const send = (m: SpikeClientMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m));
  const samples: ClockSample[] = [];
  for (let i = 0; i < 8; i++) {
    const c = Date.now();
    const pong = await new Promise<Extract<SpikeServerMessage, { t: 'pong' }>>(
      (resolve, reject) => {
        const t = setTimeout(() => reject(new Error('the server did not answer')), 5000);
        const off = messages.add((m) => {
          if (m.t === 'pong' && m.c === c) {
            clearTimeout(t);
            off();
            resolve(m);
          }
          if (m.t === 'error') {
            clearTimeout(t);
            off();
            reject(new Error(m.message));
          }
        });
        send({ t: 'ping', c });
      },
    );
    samples.push({ sentAt: c, serverAt: pong.s, receivedAt: Date.now() });
  }
  const { offsetMs, rttMs } = clockOffset(samples);
  return {
    serverNow: () => Date.now() + offsetMs,
    rttMs,
    send,
    onMessage: (f) => messages.add(f),
    onClose: (f) => void closes.add(f),
    close: () => ws.close(),
  };
}

/** The demo bowler's six balls: the same kinds the server's AI bowls. */
const DEMO_OVER: Pick[] = [
  { lineCm: 0, lengthM: 6, paceKph: 138, movementCm: 4 },
  { lineCm: 45, lengthM: 7, paceKph: 136, movementCm: -6 },
  { lineCm: 5, lengthM: 1, paceKph: 142, movementCm: 0 },
  { lineCm: 10, lengthM: 4, paceKph: 88, movementCm: -20 },
  { lineCm: -10, lengthM: 10, paceKph: 145, movementCm: 0 },
  { lineCm: 0, lengthM: 5, paceKph: 140, movementCm: 8 },
];

/** One over against the AI, judged here with the same maths as the server. */
export function demoLink(seed = 1): SpikeLink {
  const messages = new Listeners<SpikeServerMessage>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, f: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t);
      f();
    }, ms);
    timers.add(t);
  };
  const score = { runs: 0, wickets: 0, balls: 0 };
  let current: {
    no: number;
    pick: Pick;
    releaseAt: number;
    contactAt: number;
    press?: { stampedAt: number; receivedAt: number; shot: string; aimDeg: number };
  } | null = null;
  const emit = (m: SpikeServerMessage) => later(0, () => messages.emit(m));
  const bowl = (no: number) => {
    if (no > DEMO_OVER.length) return;
    emit({ t: 'waiting', deliveryNo: no });
    later(1200, () => {
      const pick = DEMO_OVER[no - 1] as Pick;
      const releaseAt = Date.now() + 600;
      const contactAt = releaseAt + flightMs(pick);
      current = { no, pick, releaseAt, contactAt };
      emit({
        t: 'delivery',
        deliveryNo: no,
        releaseAt,
        contactAt,
        path: ballPath(pick),
        pickedBy: 'AI',
      });
      later(contactAt + SPIKE_TIMING.lateGraceMs + 20 - Date.now(), () => {
        const d = current;
        if (!d) return;
        const j = d.press
          ? judgeShot(d.press.stampedAt, d.press.receivedAt, d.contactAt, SPIKE_TIMING)
          : { judgement: 'MISSED' as const, deltaMs: Number.POSITIVE_INFINITY };
        const r = resolveBall(
          {
            pick: d.pick,
            judgement: j.judgement,
            shot: (d.press?.shot ?? 'DEFEND') as 'DEFEND',
            aimDeg: d.press?.aimDeg ?? 0,
          },
          seed * 1000 + no,
        );
        score.runs += r.runs;
        score.wickets += r.out ? 1 : 0;
        score.balls += 1;
        emit({
          t: 'result',
          deliveryNo: no,
          judgement: j.judgement,
          deltaMs: Number.isFinite(j.deltaMs) ? j.deltaMs : null,
          ...r,
          score: { ...score },
        });
        later(2500, () => bowl(no + 1));
      });
    });
  };
  return {
    serverNow: () => Date.now(),
    rttMs: 0,
    send(m) {
      if (m.t === 'join') {
        emit({ t: 'joined', room: 'demo', role: 'SOLO', score: { ...score }, deliveryNo: 0 });
        emit({ t: 'peer', bat: true, bowl: true });
        bowl(1);
      }
      if (m.t === 'press' && current && m.deliveryNo === current.no && !current.press) {
        const now = Date.now();
        if (now >= current.releaseAt)
          current.press = {
            stampedAt: m.stampedAt,
            receivedAt: now,
            shot: m.shot,
            aimDeg: m.aimDeg,
          };
      }
    },
    onMessage: (f) => messages.add(f),
    onClose: () => {},
    close() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
  };
}

export const DEMO_BALLS = DEMO_OVER.length;
