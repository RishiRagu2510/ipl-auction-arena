// The 3D feasibility test's live delivery (ROADMAP P6-01; docs/adr/0054). Development only
// (DEV_SPIKE=1): a signed-in batter and bowler (or a batter alone against an AI bowler) play
// deliveries in a test room. The server decides everything: the bowler's pick is checked, the
// release is scheduled about 600 ms ahead and sent to both with the ball path, the batter's press
// is judged with the README's judgeShot when it arrives, and the result is sent back. Rooms live
// in this process only. Artificial lag (?lag=RTT&jitter=ms on the URL) delays both directions
// here, so browsers and the fairness harness see the same network.
import { randomInt } from 'node:crypto';
import { SpikeClientMessage, type SpikeServerMessage } from '@arena/contracts';
import {
  ballPath,
  flightMs,
  judgeShot,
  type Pick,
  pickProblem,
  resolveBall,
  SPIKE_TIMING,
} from '@arena/cricket-physics';
import type { Auth } from '@arena/identity';
import type { FastifyInstance } from 'fastify';
import { toHeaders } from '../http/auth';

/** How far ahead of now the release is scheduled (README: about 600 ms). */
export const RELEASE_LEAD_MS = 600;
/** The bowler's time to pick (README: up to 10 seconds); then the AI picks. */
export const PICK_MS = 10_000;
/** Between one result and the next delivery. */
export const GAP_MS = 2_500;
/** A batter alone: the AI bowler takes this long to pick. */
export const AI_PICK_MS = 1_200;
/** A room nobody is in is removed after this long. */
const EMPTY_ROOM_MS = 60_000;

type Role = 'BAT' | 'BOWL';
type Send = (m: SpikeServerMessage) => void;
interface Member {
  userId: string;
  send: Send;
  close: () => void;
}
interface Delivery {
  no: number;
  pick: Pick;
  pickedBy: 'BOWLER' | 'AI';
  releaseAt: number;
  contactAt: number;
  press?: { stampedAt: number; receivedAt: number; shot: string; aimDeg: number };
}

/** The AI bowler's picks: good length on the stumps, a yorker, a bouncer, wide of off, spin. */
const AI_PICKS: Pick[] = [
  { lineCm: 0, lengthM: 6, paceKph: 138, movementCm: 4 },
  { lineCm: 5, lengthM: 1, paceKph: 142, movementCm: 0 },
  { lineCm: -10, lengthM: 10, paceKph: 145, movementCm: 0 },
  { lineCm: 45, lengthM: 7, paceKph: 136, movementCm: -6 },
  { lineCm: 10, lengthM: 4, paceKph: 88, movementCm: -20 },
];

export class SpikeRoom {
  readonly seed = randomInt(1, 2 ** 31 - 1);
  readonly members: Partial<Record<Role, Member>> = {};
  solo = false;
  score = { runs: 0, wickets: 0, balls: 0 };
  deliveryNo = 0;
  state: 'IDLE' | 'PICKING' | 'IN_FLIGHT' | 'GAP' = 'IDLE';
  current: Delivery | null = null;
  private timer: NodeJS.Timeout | null = null;
  emptySince: number | null = null;

  constructor(
    readonly name: string,
    private readonly opts: { gapMs?: number } = {},
    private readonly now: () => number = Date.now,
  ) {}
  private get gapMs() {
    return this.opts.gapMs ?? GAP_MS;
  }

  private broadcast(m: SpikeServerMessage) {
    this.members.BAT?.send(m);
    this.members.BOWL?.send(m);
  }
  private peer() {
    this.broadcast({ t: 'peer', bat: !!this.members.BAT, bowl: !!this.members.BOWL || this.solo });
  }
  private after(ms: number, f: () => void) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(f, ms);
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  join(role: 'BAT' | 'BOWL' | 'SOLO', m: Member): string | null {
    const seat: Role = role === 'SOLO' ? 'BAT' : role;
    const held = this.members[seat];
    if (held && held.userId !== m.userId)
      return `the ${seat === 'BAT' ? 'batter' : 'bowler'} seat is taken`;
    if (role === 'SOLO') {
      if (this.members.BOWL) return 'this room has a bowler; join as BAT';
      this.solo = true;
    }
    if (role === 'BOWL' && this.solo) return 'this room is a solo room';
    held?.close(); // the same person on a new connection takes the seat
    this.members[seat] = m;
    this.emptySince = null;
    m.send({ t: 'joined', room: this.name, role, score: this.score, deliveryNo: this.deliveryNo });
    this.peer();
    if (this.state === 'IDLE' && this.members.BAT && (this.members.BOWL || this.solo)) this.next();
    return null;
  }

  leave(m: Member) {
    for (const r of ['BAT', 'BOWL'] as const) if (this.members[r] === m) delete this.members[r];
    this.peer();
    // The bowler gone while picking: the AI picks (README "a missing bowler pick is chosen by the AI").
    if (this.state === 'PICKING' && !this.members.BOWL) this.aiPick();
    if (!this.members.BAT && !this.members.BOWL) {
      this.emptySince = this.now();
      if (this.state === 'GAP' || this.state === 'PICKING') {
        this.stop();
        this.state = 'IDLE';
      }
    }
  }

  private next() {
    this.deliveryNo++;
    this.current = null;
    this.state = 'PICKING';
    const no = this.deliveryNo;
    if (this.members.BOWL && !this.solo) {
      const deadline = this.now() + PICK_MS;
      this.members.BOWL.send({ t: 'pick_now', deliveryNo: no, deadline });
      this.members.BAT?.send({ t: 'waiting', deliveryNo: no });
      this.after(PICK_MS, () => this.aiPick());
    } else {
      this.members.BAT?.send({ t: 'waiting', deliveryNo: no });
      this.after(Math.min(AI_PICK_MS, this.gapMs), () => this.aiPick());
    }
  }

  private aiPick() {
    if (this.state !== 'PICKING') return;
    const pick = AI_PICKS[(this.seed + this.deliveryNo * 7) % AI_PICKS.length] as Pick;
    this.release(pick, 'AI');
  }

  pick(m: Member, deliveryNo: number, pick: Pick): string | null {
    if (this.members.BOWL !== m) return 'only the bowler picks';
    if (this.state !== 'PICKING' || deliveryNo !== this.deliveryNo) return 'not picking now';
    const problem = pickProblem(pick);
    if (problem) return problem;
    this.release(pick, 'BOWLER');
    return null;
  }

  private release(pick: Pick, pickedBy: Delivery['pickedBy']) {
    const releaseAt = this.now() + RELEASE_LEAD_MS;
    const contactAt = releaseAt + flightMs(pick);
    this.current = { no: this.deliveryNo, pick, pickedBy, releaseAt, contactAt };
    this.state = 'IN_FLIGHT';
    this.broadcast({
      t: 'delivery',
      deliveryNo: this.deliveryNo,
      releaseAt,
      contactAt,
      path: ballPath(pick),
      pickedBy,
    });
    // Judged once no press can count any more (contact plus the grace).
    this.after(contactAt + SPIKE_TIMING.lateGraceMs + 20 - this.now(), () => this.resolve());
  }

  /** The batter's press, with the server time it arrived. Only the first counts. */
  press(
    m: Member,
    p: { deliveryNo: number; stampedAt: number; shot: string; aimDeg: number },
    receivedAt: number,
  ): string | null {
    if (this.members.BAT !== m) return 'only the batter presses';
    const d = this.current;
    if (this.state !== 'IN_FLIGHT' || !d || p.deliveryNo !== d.no) return null; // too late: ignored
    if (d.press) return null;
    if (receivedAt < d.releaseAt) return null; // before the ball is bowled: ignored
    d.press = { stampedAt: p.stampedAt, receivedAt, shot: p.shot, aimDeg: p.aimDeg };
    return null;
  }

  private resolve() {
    const d = this.current;
    if (!d || this.state !== 'IN_FLIGHT') return;
    const judged = d.press
      ? judgeShot(d.press.stampedAt, d.press.receivedAt, d.contactAt, SPIKE_TIMING)
      : { judgement: 'MISSED' as const, deltaMs: Number.POSITIVE_INFINITY };
    const r = resolveBall(
      {
        pick: d.pick,
        judgement: judged.judgement,
        shot: (d.press?.shot ?? 'DEFEND') as 'DEFEND',
        aimDeg: d.press?.aimDeg ?? 0,
      },
      (this.seed ^ (d.no * 2654435761)) >>> 0,
    );
    this.score = {
      runs: this.score.runs + r.runs,
      wickets: this.score.wickets + (r.out ? 1 : 0),
      balls: this.score.balls + 1,
    };
    this.broadcast({
      t: 'result',
      deliveryNo: d.no,
      judgement: judged.judgement,
      deltaMs: Number.isFinite(judged.deltaMs) ? judged.deltaMs : null,
      runs: r.runs,
      out: r.out,
      how: r.how,
      directionDeg: r.directionDeg,
      score: this.score,
    });
    this.state = 'GAP';
    this.after(this.gapMs, () => {
      if (this.members.BAT || this.members.BOWL) this.next();
      else this.state = 'IDLE';
    });
  }
}

/** Artificial lag both ways, in order (a WebSocket never reorders). */
function laggedChannel(oneWayMs: number, jitterMs: number) {
  let lastOut = 0;
  let lastIn = 0;
  const delay = (last: number) =>
    Math.max(last, Date.now() + oneWayMs + (jitterMs ? randomInt(0, jitterMs + 1) : 0));
  return {
    out(f: () => void) {
      if (!oneWayMs && !jitterMs) return f();
      lastOut = delay(lastOut);
      setTimeout(f, lastOut - Date.now());
    },
    in(f: () => void) {
      if (!oneWayMs && !jitterMs) return f();
      lastIn = delay(lastIn);
      setTimeout(f, lastIn - Date.now());
    },
  };
}

export function mountSpike(
  app: FastifyInstance,
  auth: Auth,
  opts: { gapMs?: number } = {},
): { rooms: Map<string, SpikeRoom> } {
  const rooms = new Map<string, SpikeRoom>();
  const sweep = setInterval(() => {
    for (const [k, r] of rooms)
      if (r.emptySince !== null && Date.now() - r.emptySince > EMPTY_ROOM_MS) {
        r.stop();
        rooms.delete(k);
      }
  }, 10_000);
  sweep.unref();
  app.addHook('onClose', async () => {
    clearInterval(sweep);
    for (const r of rooms.values()) r.stop();
  });

  app.get('/ws/spike', { websocket: true, schema: { hide: true } }, (socket, req) => {
    const q = req.query as Record<string, string | undefined>;
    const lag = Math.min(600, Math.max(0, Number(q.lag) || 0));
    const jitter = Math.min(200, Math.max(0, Number(q.jitter) || 0));
    const net = laggedChannel(Math.round(lag / 2), jitter);
    let room: SpikeRoom | null = null;
    let me: Member | null = null;
    const send: Send = (m) =>
      net.out(() => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
      });
    const session = auth.api.getSession({ headers: toHeaders(req) }).then(
      (s) => s,
      () => null,
    );
    void session.then((s) => {
      if (!s) {
        send({ t: 'error', message: 'not signed in' });
        socket.close(4401, 'not signed in');
      }
    });
    socket.on('message', (raw) =>
      net.in(() => {
        const receivedAt = Date.now();
        void session.then((s) => {
          if (!s) return;
          let msg: SpikeClientMessage;
          try {
            msg = SpikeClientMessage.parse(JSON.parse(String(raw)));
          } catch {
            send({ t: 'error', message: 'bad message' });
            return;
          }
          if (msg.t === 'ping') return send({ t: 'pong', c: msg.c, s: Date.now() });
          if (msg.t === 'join') {
            if (room && me) room.leave(me);
            room = rooms.get(msg.room) ?? new SpikeRoom(msg.room, opts);
            rooms.set(msg.room, room);
            me = { userId: s.user.id, send, close: () => socket.close(4409, 'seat moved') };
            const problem = room.join(msg.role, me);
            if (problem) {
              me = null;
              send({ t: 'error', message: problem });
            }
            return;
          }
          if (!room || !me) return send({ t: 'error', message: 'join a room first' });
          const problem =
            msg.t === 'pick'
              ? room.pick(me, msg.deliveryNo, msg.pick)
              : room.press(me, msg, receivedAt);
          if (problem) send({ t: 'error', message: problem });
        });
      }),
    );
    socket.on('close', () => {
      if (room && me) room.leave(me);
    });
  });
  return { rooms };
}
