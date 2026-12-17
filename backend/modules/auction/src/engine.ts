// The live auction in Valkey (ROADMAP P1-07; docs/adr/0020). This class names the keys and calls
// the scripts in lua.ts; the scripts make every decision.
import { createHash } from 'node:crypto';
import type { ErrorCode, PlayerSummary } from '@arena/contracts';
import { AUCTION_DEFAULTS } from '@arena/rules';
import type Valkey from 'iovalkey';
import { BID, DUE_NOW, INCREMENTS, INIT, PAUSE, RESUME, TICK } from './lua';

export interface RoomStreamKeys {
  stream(leagueId: string): string;
  seq(leagueId: string): string;
}

export interface AuctionSetup {
  seasonNo: number;
  roomId: string;
  timerMs: number;
  gapMs: number;
  /** Lots already closed (when rebuilding from PostgreSQL); 0 for a new auction. */
  lotsClosed: number;
  franchises: { franchiseId: number; purse: number; squad: number; overseas: number }[];
  /** Every lot in order, closed ones included. */
  lots: { lotId: string; player: PlayerSummary }[];
}

export interface BidCommand {
  franchiseId: number;
  amount: number;
  seenSeq: number;
  commandId: string;
  lotId: string;
}

export type BidResult =
  | { kind: 'accepted'; seq: number }
  | { kind: 'rejected'; code: ErrorCode; current: { amount: number | null; seq: number } };

export interface AuctionSnapshot {
  status: 'RUNNING' | 'PAUSED' | 'FINISHED';
  lot: {
    lotId: string;
    player: PlayerSummary;
    current: { franchiseId: number; amount: number } | null;
    deadline: number;
  } | null;
  franchises: { franchiseId: number; purse: number; squad: number; overseas: number }[];
}

/** How long a bid's answer is kept, so a repeated commandId gets the first answer. */
const ANSWER_TTL_SECONDS = 3600;
const LIMITS = AUCTION_DEFAULTS;

export class AuctionEngine {
  private readonly shas = new Map<string, string>();

  constructor(
    private readonly valkey: Valkey,
    private readonly prefix: string,
    private readonly room: RoomStreamKeys,
    private readonly keep = 5000,
  ) {}

  /** The ledger stream all auctions write to; workers copy it to PostgreSQL. */
  get ledgerKey() {
    return `${this.prefix}:auc:ledger`;
  }
  get dueKey() {
    return `${this.prefix}:auc:due`;
  }
  private keys(leagueId: string) {
    const k = `${this.prefix}:auc:${leagueId}`;
    return [
      `${k}:state`,
      `${k}:lots`,
      `${k}:fr`,
      this.room.stream(leagueId),
      this.room.seq(leagueId),
      this.dueKey,
      this.ledgerKey,
    ];
  }

  private async run(script: string, keys: string[], args: (string | number)[]): Promise<unknown> {
    let sha = this.shas.get(script);
    if (!sha) {
      sha = createHash('sha1').update(script).digest('hex');
      this.shas.set(script, sha);
    }
    try {
      return await this.valkey.evalsha(sha, keys.length, ...keys, ...args);
    } catch (e) {
      if (!String((e as Error).message).includes('NOSCRIPT')) throw e;
      return this.valkey.eval(script, keys.length, ...keys, ...args);
    }
  }

  async exists(leagueId: string): Promise<boolean> {
    return (await this.valkey.exists(this.keys(leagueId)[0] as string)) === 1;
  }

  /** Starts (or rebuilds) a room's auction; the first lot opens on the next tick. */
  async init(leagueId: string, s: AuctionSetup): Promise<'started' | 'exists'> {
    for (const l of s.lots) if (l.lotId.includes('|')) throw new Error('bad lot id');
    const fr = s.franchises.flatMap((f) => [f.franchiseId, f.purse, f.squad, f.overseas]);
    const lots = s.lots.map((l) =>
      [
        l.lotId,
        l.player.playerId,
        l.player.basePrice,
        l.player.isOverseas ? 1 : 0,
        JSON.stringify(l.player),
      ].join('|'),
    );
    return (await this.run(INIT, this.keys(leagueId), [
      leagueId,
      this.keep,
      s.seasonNo,
      s.roomId,
      s.timerMs,
      s.gapMs,
      s.lotsClosed,
      s.franchises.length,
      ...fr,
      ...lots,
    ])) as 'started' | 'exists';
  }

  async bid(leagueId: string, b: BidCommand): Promise<BidResult> {
    const raw = (await this.run(
      BID,
      [...this.keys(leagueId), `${this.prefix}:auc:${leagueId}:cmd:${b.commandId}`],
      [
        leagueId,
        this.keep,
        b.franchiseId,
        b.amount,
        b.seenSeq,
        b.commandId,
        b.lotId,
        LIMITS.minSquad,
        LIMITS.maxSquad,
        LIMITS.maxOverseas,
        LIMITS.minBasePrice,
        ANSWER_TTL_SECONDS,
      ],
    )) as string;
    const [kind, a, b2, c] = raw.split('|');
    if (kind === 'accepted') return { kind, seq: Number(a) };
    const amount = Number(b2);
    return {
      kind: 'rejected',
      code: a as ErrorCode,
      current: { amount: amount > 0 ? amount : null, seq: Number(c) },
    };
  }

  /** Moves a room's auction on if its next step is due: going once/twice, close, next lot, finish. */
  async tick(leagueId: string): Promise<string> {
    return (await this.run(TICK, this.keys(leagueId), [leagueId, this.keep])) as string;
  }

  async pause(leagueId: string): Promise<string> {
    return (await this.run(PAUSE, this.keys(leagueId), [leagueId, this.keep])) as string;
  }

  async resume(leagueId: string): Promise<string> {
    return (await this.run(RESUME, this.keys(leagueId), [leagueId, this.keep])) as string;
  }

  /** Leagues whose next step is due now (by Valkey's clock). */
  async due(limit = 100): Promise<string[]> {
    return (await this.run(DUE_NOW, [this.dueKey], [limit])) as string[];
  }

  /** The Lua bid steps, for the parity test with shared/rules. */
  async luaIncrements(prices: number[]): Promise<number[]> {
    return (await this.run(INCREMENTS, this.keys('parity'), [
      'parity',
      this.keep,
      ...prices,
    ])) as number[];
  }

  async snapshot(leagueId: string): Promise<AuctionSnapshot | null> {
    const [S, LOTS, FR] = this.keys(leagueId) as [string, string, string];
    const st = await this.valkey.hgetall(S);
    if (!st.status) return null;
    const fr = await this.valkey.hgetall(FR);
    const ids = Object.keys(fr)
      .filter((k) => k.startsWith('purse:'))
      .map((k) => Number(k.slice(6)))
      .sort((a, b) => a - b);
    let lot: AuctionSnapshot['lot'] = null;
    if (st.status !== 'FINISHED' && st.between === '0') {
      const entry = (await this.valkey.lindex(LOTS, Number(st.lot) - 1)) as string;
      const summary = entry.split('|').slice(4).join('|');
      const leader = Number(st.leader);
      lot = {
        lotId: st.lotId as string,
        player: JSON.parse(summary) as PlayerSummary,
        current: leader > 0 ? { franchiseId: leader, amount: Number(st.price) } : null,
        deadline: st.status === 'PAUSED' ? Date.now() + Number(st.remaining) : Number(st.deadline),
      };
    }
    return {
      status: st.status as AuctionSnapshot['status'],
      lot,
      franchises: ids.map((id) => ({
        franchiseId: id,
        purse: Number(fr[`purse:${id}`]),
        squad: Number(fr[`squad:${id}`]),
        overseas: Number(fr[`os:${id}`]),
      })),
    };
  }
}
