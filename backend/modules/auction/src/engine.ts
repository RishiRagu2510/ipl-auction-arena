// The live auction in Valkey (ROADMAP P1-07, P1-08; docs/adr/0020, 0021). This class names the keys
// and calls the scripts in lua.ts; the scripts make every decision.
import { createHash, randomInt } from 'node:crypto';
import type { ArenaRecord, ErrorCode, PlayerSummary } from '@arena/contracts';
import { AUCTION_DEFAULTS } from '@arena/rules';
import type Valkey from 'iovalkey';
import {
  BID,
  BOT_TURNS,
  DUE_NOW,
  HANDOVER,
  INCREMENTS,
  INIT,
  PAUSE,
  RESUME,
  RTM,
  SKIP,
  TICK,
} from './lua';

export interface RoomStreamKeys {
  stream(leagueId: string): string;
  seq(leagueId: string): string;
}

export interface AuctionSetup {
  seasonNo: number;
  roomId: string;
  timerMs: number;
  gapMs: number;
  /** Each right-to-match step (P2-04); the bid timer if absent. */
  rtmTimerMs?: number;
  /** Lots already closed (when rebuilding from PostgreSQL); 0 for a new auction. */
  lotsClosed: number;
  /** The season's seed (lot order, bot appetites). */
  seed: number;
  /** League setting: offer unsold players once more after the main sets. */
  accelerated: boolean;
  /** 1 main sets, 2 accelerated round (when rebuilding). */
  round: 1 | 2;
  /** Main-round lot numbers that went unsold so far (when rebuilding in round 1). */
  unsoldLots: number[];
  franchises: {
    franchiseId: number;
    purse: number;
    squad: number;
    overseas: number;
    isBot: boolean;
    players: number[];
    /** RTM cards left this season (0 in mega seasons or with rtm_in_mini off). */
    rtmCards: number;
  }[];
  /** Players carried in under contract (retained), so bots count them in their squads (P2-05). */
  carried?: PlayerSummary[];
  /**
   * When rebuilding: the last room event number PostgreSQL holds. A rebuild into an empty Valkey
   * continues the room's counter after it, so new bids never reuse a stored number (P7-02).
   */
  lastSeq?: number;
  /** Players released this season, with the franchise that released them (for RTM offers). */
  released: { playerId: number; franchiseId: number }[];
  /**
   * Every lot in order, closed ones included. accId: the lot id for the accelerated round ('' in
   * it). arena: the player's Arena record (P5-02), sent in lot.opened; null before his first match.
   */
  lots: { lotId: string; accId: string; player: PlayerSummary; arena?: ArenaRecord | null }[];
}

/**
 * A stored lot entry: lotId|accId|playerId|base|overseas|role|arena|player. Rooms stored before
 * the Arena record (P5-02) have no arena part (7 parts); they read as no record, so an auction
 * already in Valkey keeps running after an upgrade.
 */
export function lotParts(entry: string): {
  player: PlayerSummary;
  arenaRecord: ArenaRecord | null;
} {
  const parts = entry.split('|');
  if (parts.length === 7)
    return { player: JSON.parse(parts[6] as string) as PlayerSummary, arenaRecord: null };
  return {
    player: JSON.parse(parts.slice(7).join('|')) as PlayerSummary,
    arenaRecord: JSON.parse(parts[6] as string) as ArenaRecord | null,
  };
}

/** How far a rebuild moves the room's counter past the ledger's last bid (P7-02). */
/** SKIP's answer: skipping, or why not (paused, closed, round, or the auction's status). */
export type SkipResult = 'skipping' | 'paused' | 'closed' | 'round' | 'FINISHED' | 'none';

export const SEQ_STEP_AFTER_REBUILD = 100_000;

export interface BidCommand {
  franchiseId: number;
  amount: number;
  seenSeq: number;
  commandId: string;
  lotId: string;
}

/** An RTM step: the holder names a price (use) or passes, the winner answers (raise; amount 0: lets him go). */
export interface RtmCommand {
  franchiseId: number;
  lotId: string;
  commandId: string;
  action: 'use' | 'pass' | 'raise';
  /** use: the price named (the winning bid if left out). raise: what the winner pays. */
  amount?: number;
}

export type RtmStep = 'OFFER' | 'RAISE';

/** The RTM steps of the open lot: holder = the franchise that released the player. */
export interface RtmState {
  step: RtmStep;
  holderId: number;
  winnerId: number;
  /** The winning bid, then the price the holder named. */
  price: number;
}

export type RtmResult = { kind: 'accepted' } | { kind: 'rejected'; code: ErrorCode };

export type BidResult =
  | { kind: 'accepted'; seq: number }
  | { kind: 'rejected'; code: ErrorCode; current: { amount: number | null; seq: number } };

export interface AuctionSnapshot {
  status: 'RUNNING' | 'PAUSED' | 'FINISHED';
  seed: number;
  lot: {
    lotId: string;
    player: PlayerSummary;
    current: { franchiseId: number; amount: number } | null;
    deadline: number;
    rtm: RtmState | null;
    /** The player's Arena record (P5-02), as lot.opened sent it. */
    arenaRecord: ArenaRecord | null;
  } | null;
  franchises: {
    franchiseId: number;
    purse: number;
    squad: number;
    overseas: number;
    rtmCards: number;
  }[];
}

/** What a bot needs to decide: the open lot, every franchise's purse and squad, which are bots. */
export interface BotState {
  seed: number;
  /** 2 in the unsold (accelerated) round. */
  round: 1 | 2;
  lot: {
    lotId: string;
    player: PlayerSummary;
    price: number;
    leader: number;
    priceSeq: number;
    rtm: RtmState | null;
  };
  franchises: { franchiseId: number; purse: number; players: number[]; isBot: boolean }[];
  /** Every player in this auction and every squad player carried in, by id (to read squads). */
  players: Map<number, PlayerSummary>;
  /** The average base price of this auction's pool (bots value players against it). */
  poolAverageBase: number;
}

export interface EngineOptions {
  keep?: number;
  /** The bots' pause before a turn, in ms (owner decision: random 1 to 2 s). */
  thinkMs?: () => number;
}

/** How long a bid's answer is kept, so a repeated commandId gets the first answer. */
const ANSWER_TTL_SECONDS = 3600;
const LIMITS = AUCTION_DEFAULTS;

export class AuctionEngine {
  private readonly shas = new Map<string, string>();
  private readonly keep: number;
  private readonly think: () => number;
  /** Each auction's players (they never change once it starts). */
  private readonly lotCache = new Map<
    string,
    { seed: string | undefined; players: Map<number, PlayerSummary>; poolAverageBase: number }
  >();

  constructor(
    private readonly valkey: Valkey,
    private readonly prefix: string,
    private readonly room: RoomStreamKeys,
    o: EngineOptions = {},
  ) {
    this.keep = o.keep ?? 5000;
    this.think = o.thinkMs ?? (() => randomInt(1000, 2001));
  }

  /** The ledger stream all auctions write to; workers copy it to PostgreSQL. */
  get ledgerKey() {
    return `${this.prefix}:auc:ledger`;
  }
  get dueKey() {
    return `${this.prefix}:auc:due`;
  }
  get botDueKey() {
    return `${this.prefix}:auc:bots-due`;
  }
  private keys(leagueId: string): string[] {
    const k = `${this.prefix}:auc:${leagueId}`;
    return [
      `${k}:state`,
      `${k}:lots`,
      `${k}:fr`,
      this.room.stream(leagueId),
      this.room.seq(leagueId),
      this.dueKey,
      this.ledgerKey,
      `${k}:won`,
      `${k}:bots`,
      `${k}:handover`,
      this.botDueKey,
      `${k}:unsold`,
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
    for (const l of s.lots)
      if (
        l.lotId.includes('|') ||
        l.accId.includes('|') ||
        JSON.stringify(l.arena ?? null).includes('|')
      )
        throw new Error('bad lot entry');
    const fr = s.franchises.flatMap((f) => [
      f.franchiseId,
      f.purse,
      f.squad,
      f.overseas,
      f.isBot ? 1 : 0,
      f.players.join(','),
      f.rtmCards,
    ]);
    const lots = s.lots.map((l) =>
      [
        l.lotId,
        l.accId,
        l.player.playerId,
        l.player.basePrice,
        l.player.isOverseas ? 1 : 0,
        l.player.role,
        JSON.stringify(l.arena ?? null),
        JSON.stringify(l.player),
      ].join('|'),
    );
    this.lotCache.delete(leagueId);
    const carriedKey = `${this.prefix}:auc:${leagueId}:carried`;
    if (!(await this.exists(leagueId))) {
      await this.valkey.del(carriedKey);
      const carried = (s.carried ?? []).map((p) => JSON.stringify(p));
      if (carried.length) await this.valkey.rpush(carriedKey, ...carried);
      // The counter jumps a wide step past the ledger's last bid: events after that bid (lots
      // opened, sales) were lost with Valkey too, and a reconnecting client must see the new
      // numbers as newer than anything it was sent before (docs/adr/0056).
      if (s.lastSeq)
        await this.valkey.eval(
          "if tonumber(redis.call('GET', KEYS[1]) or '0') < tonumber(ARGV[1]) then redis.call('SET', KEYS[1], ARGV[1]) end",
          1,
          this.room.seq(leagueId),
          s.lastSeq + SEQ_STEP_AFTER_REBUILD,
        );
    }
    return (await this.run(INIT, this.keys(leagueId), [
      leagueId,
      this.keep,
      s.seasonNo,
      s.roomId,
      s.timerMs,
      s.gapMs,
      s.lotsClosed,
      s.seed,
      s.accelerated ? 1 : 0,
      s.round,
      s.unsoldLots.join(','),
      s.rtmTimerMs ?? s.timerMs,
      s.released.map((r) => `${r.playerId}:${r.franchiseId}`).join(','),
      s.franchises.length,
      ...fr,
      ...lots,
    ])) as 'started' | 'exists';
  }

  /** A person's bid (byBot false) or a bot's (byBot true); each may bid only for what it runs. */
  async bid(leagueId: string, b: BidCommand, byBot = false): Promise<BidResult> {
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
        byBot ? 1 : 0,
        this.think(),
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

  /** Moves a room's auction on if its next step is due: going once/twice, close, RTM, next lot, finish. */
  async tick(leagueId: string): Promise<string> {
    return (await this.run(TICK, this.keys(leagueId), [
      leagueId,
      this.keep,
      this.think(),
      LIMITS.minSquad,
      LIMITS.maxSquad,
      LIMITS.maxOverseas,
      LIMITS.minBasePrice,
    ])) as string;
  }

  /** An RTM step by a person (byBot false) or a bot (byBot true). A repeated commandId gets the first answer. */
  async rtm(leagueId: string, c: RtmCommand, byBot = false): Promise<RtmResult> {
    const raw = (await this.run(
      RTM,
      [...this.keys(leagueId), `${this.prefix}:auc:${leagueId}:cmd:${c.commandId}`],
      [
        leagueId,
        this.keep,
        c.franchiseId,
        c.action,
        c.amount ?? 0,
        c.commandId,
        c.lotId,
        LIMITS.minSquad,
        LIMITS.maxSquad,
        LIMITS.maxOverseas,
        LIMITS.minBasePrice,
        ANSWER_TTL_SECONDS,
        byBot ? 1 : 0,
        this.think(),
      ],
    )) as string;
    const [kind, code] = raw.split('|');
    return kind === 'accepted' ? { kind } : { kind: 'rejected', code: code as ErrorCode };
  }

  async pause(leagueId: string): Promise<string> {
    return (await this.run(PAUSE, this.keys(leagueId), [leagueId, this.keep])) as string;
  }

  async resume(leagueId: string): Promise<string> {
    return (await this.run(RESUME, this.keys(leagueId), [
      leagueId,
      this.keep,
      this.think(),
    ])) as string;
  }

  /**
   * The creator skips the rest of the open lot's set, or every lot left (docs/adr/0064). The open
   * lot closes as usual first; the skipped lots go unsold as the next lot would open.
   */
  async skip(leagueId: string, mode: 'player' | 'set' | 'tournament'): Promise<SkipResult> {
    return (await this.run(SKIP, this.keys(leagueId), [leagueId, this.keep, mode])) as SkipResult;
  }

  /** Leagues whose next step is due now (by Valkey's clock). */
  async due(limit = 100): Promise<string[]> {
    return (await this.run(DUE_NOW, [this.dueKey], [limit])) as string[];
  }

  /** A franchise changes hands between a person and a bot; during an auction, at the next lot. */
  async handover(
    leagueId: string,
    franchiseId: number,
    to: 'human' | 'bot',
  ): Promise<'waiting' | 'none'> {
    return (await this.run(HANDOVER, this.keys(leagueId), [
      leagueId,
      this.keep,
      franchiseId,
      to,
    ])) as 'waiting' | 'none';
  }

  /** Takes the auctions whose bots are due a turn (each turn goes to one worker only). */
  async botTurns(limit = 100): Promise<string[]> {
    return (await this.run(BOT_TURNS, [this.botDueKey], [limit])) as string[];
  }

  /** Everything a bot needs for the open lot, or null if no lot is open. */
  async botState(leagueId: string): Promise<BotState | null> {
    const [S, LOTS, FR, , , , , WON, BOTS] = this.keys(leagueId) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const st = await this.valkey.hgetall(S);
    if (st.status !== 'RUNNING' || st.between !== '0') return null;
    // Another process may have cleared last season's auction: its players are not this one's.
    let cached = this.lotCache.get(leagueId);
    if (!cached || cached.seed !== st.seed) {
      const players = new Map<number, PlayerSummary>();
      for (const e of await this.valkey.lrange(LOTS, 0, -1)) {
        const p = lotParts(e).player;
        players.set(p.playerId, p);
      }
      const total = [...players.values()].reduce((t, p) => t + p.basePrice, 0);
      const pooled = players.size;
      // Squads carried in (bots count them); not part of the pool's average.
      for (const e of await this.valkey.lrange(`${this.prefix}:auc:${leagueId}:carried`, 0, -1)) {
        const p = JSON.parse(e) as PlayerSummary;
        if (!players.has(p.playerId)) players.set(p.playerId, p);
      }
      cached = {
        seed: st.seed,
        players,
        poolAverageBase: Math.max(1, Math.round(total / Math.max(1, pooled))),
      };
      this.lotCache.set(leagueId, cached);
    }
    const [fr, won, bots] = await Promise.all([
      this.valkey.hgetall(FR),
      this.valkey.hgetall(WON),
      this.valkey.smembers(BOTS),
    ]);
    const player = cached.players.get(Number(st.player));
    if (!player) return null;
    const botSet = new Set(bots.map(Number));
    const ids = Object.keys(fr)
      .filter((k) => k.startsWith('purse:'))
      .map((k) => Number(k.slice(6)))
      .sort((a, b) => a - b);
    return {
      seed: Number(st.seed),
      round: st.round === '2' ? 2 : 1,
      lot: {
        lotId: st.lotId as string,
        player,
        price: Number(st.price),
        leader: Number(st.leader),
        priceSeq: Number(st.priceSeq),
        rtm: rtmOf(st),
      },
      franchises: ids.map((id) => ({
        franchiseId: id,
        purse: Number(fr[`purse:${id}`]),
        players: (won[String(id)] ?? '').split(',').filter(Boolean).map(Number),
        isBot: botSet.has(id),
      })),
      players: cached.players,
      poolAverageBase: cached.poolAverageBase,
    };
  }

  /** Removes a finished auction's live state (the room's event stream stays). */
  async clear(leagueId: string): Promise<void> {
    const k = this.keys(leagueId);
    const live = [
      k[0],
      k[1],
      k[2],
      k[7],
      k[8],
      k[9],
      k[11],
      `${this.prefix}:auc:${leagueId}:carried`,
    ] as string[];
    await this.valkey.del(...live);
    await this.valkey.zrem(this.dueKey, leagueId);
    await this.valkey.zrem(this.botDueKey, leagueId);
    this.lotCache.delete(leagueId);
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
      const leader = Number(st.leader);
      lot = {
        lotId: st.lotId as string,
        player: lotParts(entry).player,
        arenaRecord: lotParts(entry).arenaRecord,
        current: leader > 0 ? { franchiseId: leader, amount: Number(st.price) } : null,
        deadline: st.status === 'PAUSED' ? Date.now() + Number(st.remaining) : Number(st.deadline),
        rtm: rtmOf(st),
      };
    }
    return {
      status: st.status as AuctionSnapshot['status'],
      seed: Number(st.seed),
      lot,
      franchises: ids.map((id) => ({
        franchiseId: id,
        purse: Number(fr[`purse:${id}`]),
        squad: Number(fr[`squad:${id}`]),
        overseas: Number(fr[`os:${id}`]),
        rtmCards: Number(fr[`cards:${id}`] ?? 0),
      })),
    };
  }
}

function rtmOf(st: Record<string, string>): RtmState | null {
  if (!st.rtm) return null;
  return {
    step: st.rtm as RtmStep,
    holderId: Number(st.rtmFr),
    winnerId: Number(st.leader),
    price: st.rtm === 'RAISE' ? Number(st.rtmPrice || st.price) : Number(st.price),
  };
}
