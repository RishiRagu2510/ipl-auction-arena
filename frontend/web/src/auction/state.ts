// The auction as this screen sees it (P1-12): room events applied in order to the last room.state.
// Pure, so it is tested without a browser. The server decides everything; this only shows it.
import type { ArenaRecord, PlayerSummary, ServerEvent } from '@arena/contracts';

type RoomState = Extract<ServerEvent, { type: 'room.state' }>['payload'];

export interface Lot {
  lotId: string;
  player: PlayerSummary;
  current: { franchiseId: number; amount: number } | null;
  deadline: number;
  /** The seq of the price on show: a bid names it so a stale click is refused (ADR 0020). */
  priceSeq: number;
  stage: 'OPEN' | 'ONCE' | 'TWICE';
  /** The right-to-match steps after bidding ends (P2-04), or null. */
  rtm: RtmState | null;
  /** The player's Arena record (P5-02); null before his first Arena match. */
  arenaRecord: ArenaRecord | null;
}

export type RtmState = NonNullable<NonNullable<RoomState['lot']>['rtm']>;

export interface Result {
  playerId: number;
  name: string;
  franchiseId: number | null;
  price: number | null;
  /** Bought by right to match. */
  rtm?: boolean;
}

export interface AuctionView {
  seasonNo: number;
  phase: RoomState['phase'];
  franchises: RoomState['franchises'];
  lot: Lot | null;
  paused: boolean;
  /** The last lot's result, shown in the gap before the next player. */
  last: Result | null;
  /** The set that just began, shown in the gap (owner decision: a banner, no extra wait). */
  newSet: { auctionSet: number; setCode: string } | null;
  /** The set of the latest lot (kept between lots, to tell when a new set begins). */
  currentSet: number | null;
  accelerated: boolean;
  finished: boolean;
  fills: number;
  /** Arena records sent ahead for the next lots (P5-02), by player id. */
  preloaded: Record<number, ArenaRecord | null>;
}

export function fromSnapshot(seq: number, s: RoomState): AuctionView {
  return {
    seasonNo: s.seasonNo,
    phase: s.phase,
    franchises: s.franchises,
    lot: s.lot
      ? {
          ...s.lot,
          priceSeq: seq,
          stage: 'OPEN',
          rtm: s.lot.rtm ?? null,
          arenaRecord: s.lot.arenaRecord,
        }
      : null,
    paused: false,
    last: null,
    newSet: null,
    currentSet: s.lot?.player.auctionSet ?? null,
    accelerated: false,
    finished: s.finished ?? false,
    fills: 0,
    preloaded: {},
  };
}

const withFranchise = (
  v: AuctionView,
  id: number,
  f: (x: RoomState['franchises'][number]) => RoomState['franchises'][number],
) => ({
  ...v,
  franchises: v.franchises.map((x) => (x.franchiseId === id ? f(x) : x)),
});

export function apply(v: AuctionView, e: ServerEvent): AuctionView {
  switch (e.type) {
    case 'room.state':
      return fromSnapshot(e.seq, e.payload);
    case 'lot.opened': {
      const set = e.payload.player.auctionSet;
      const newSet =
        v.currentSet !== set ? { auctionSet: set, setCode: e.payload.player.setCode } : null;
      return {
        ...v,
        phase: 'AUCTION',
        paused: false,
        lot: {
          lotId: e.payload.lotId,
          player: e.payload.player,
          current: null,
          deadline: e.payload.deadline,
          priceSeq: e.seq,
          stage: 'OPEN',
          rtm: null,
          arenaRecord: e.payload.arenaRecord,
        },
        newSet,
        currentSet: set,
        last: null,
        // Only the next lots' records are kept.
        preloaded: Object.fromEntries(e.payload.preload.map((x) => [x.playerId, x.arenaRecord])),
      };
    }
    case 'bid.placed':
      if (!v.lot || v.lot.lotId !== e.payload.lotId) return v;
      return {
        ...v,
        lot: {
          ...v.lot,
          current: { franchiseId: e.payload.franchiseId, amount: e.payload.amount },
          deadline: e.payload.deadline,
          priceSeq: e.seq,
          stage: 'OPEN',
          rtm: null,
        },
      };
    case 'rtm.offered':
      if (!v.lot || v.lot.lotId !== e.payload.lotId) return v;
      return {
        ...v,
        lot: {
          ...v.lot,
          deadline: e.payload.deadline,
          rtm: {
            step: 'OFFER',
            holderId: e.payload.franchiseId,
            winnerId: e.payload.winnerId,
            price: e.payload.price,
          },
        },
      };
    case 'rtm.claimed':
      if (!v.lot?.rtm || v.lot.lotId !== e.payload.lotId) return v;
      return {
        ...v,
        lot: {
          ...v.lot,
          deadline: e.payload.deadline,
          rtm: { ...v.lot.rtm, step: 'RAISE', price: e.payload.amount },
        },
      };
    case 'rtm.raised':
      if (!v.lot?.rtm || v.lot.lotId !== e.payload.lotId) return v;
      return {
        ...v,
        lot: {
          ...v.lot,
          current: { franchiseId: e.payload.franchiseId, amount: e.payload.amount },
          deadline: e.payload.deadline,
          priceSeq: e.seq,
          rtm: { ...v.lot.rtm, price: e.payload.amount },
        },
      };
    case 'rtm.decided':
      return v.lot && v.lot.lotId === e.payload.lotId ? { ...v, lot: { ...v.lot, rtm: null } } : v;
    case 'lot.going':
      return v.lot && v.lot.lotId === e.payload.lotId
        ? { ...v, lot: { ...v.lot, stage: e.payload.stage } }
        : v;
    case 'lot.sold': {
      const name = v.lot?.lotId === e.payload.lotId ? v.lot.player.name : 'A player';
      const overseas = v.lot?.lotId === e.payload.lotId && v.lot.player.isOverseas;
      const after = withFranchise(v, e.payload.franchiseId, (f) => ({
        ...f,
        purse: f.purse - e.payload.price,
        squadSize: f.squadSize + 1,
        overseas: f.overseas + (overseas ? 1 : 0),
        ...(e.payload.source === 'RTM' && f.rtmCards !== undefined
          ? { rtmCards: Math.max(0, f.rtmCards - 1) }
          : {}),
      }));
      return {
        ...after,
        lot: null,
        last: {
          playerId: e.payload.playerId,
          name,
          franchiseId: e.payload.franchiseId,
          price: e.payload.price,
          ...(e.payload.source === 'RTM' ? { rtm: true } : {}),
        },
      };
    }
    case 'lot.unsold': {
      const name = v.lot?.lotId === e.payload.lotId ? v.lot.player.name : 'A player';
      return {
        ...v,
        lot: null,
        last: { playerId: e.payload.playerId, name, franchiseId: null, price: null },
      };
    }
    case 'auction.paused':
      return { ...v, paused: true };
    case 'auction.resumed':
      return {
        ...v,
        paused: false,
        lot: v.lot && e.payload.deadline ? { ...v.lot, deadline: e.payload.deadline } : v.lot,
      };
    case 'auction.accelerated':
      return { ...v, accelerated: true };
    case 'auction.finished':
      return { ...v, lot: null, finished: true };
    case 'auction.filled': {
      let next = v;
      for (const f of e.payload.fills)
        next = withFranchise(next, f.franchiseId, (x) => ({
          ...x,
          purse: x.purse - f.price,
          squadSize: x.squadSize + 1,
        }));
      return { ...next, fills: e.payload.fills.length };
    }
    case 'season.phase':
      // A new season (P2-01): a fresh view with its purses; squads carry over.
      if (e.payload.seasonNo !== v.seasonNo)
        return {
          ...v,
          seasonNo: e.payload.seasonNo,
          phase: e.payload.phase,
          franchises: e.payload.franchises ?? v.franchises,
          lot: null,
          paused: false,
          last: null,
          newSet: null,
          currentSet: null,
          accelerated: false,
          finished: false,
          fills: 0,
        };
      return { ...v, phase: e.payload.phase, franchises: e.payload.franchises ?? v.franchises };
    // A trade in the trade window (docs/adr/0065): purses and squad counts change.
    case 'trade.done':
      return { ...v, franchises: e.payload.franchises ?? v.franchises };
    default:
      return v;
  }
}

/** Words for a set code from the data file: U = uncapped; BA, AL, WK, FA, SP; then the group. */
export function setName(code: string): string {
  const m = /^(U?)(BA|AL|WK|FA|SP)(\d+)$/.exec(code);
  if (!m) return code;
  const kind = {
    BA: 'batters',
    AL: 'all-rounders',
    WK: 'wicketkeepers',
    FA: 'fast bowlers',
    SP: 'spinners',
  }[m[2] as 'BA'];
  const words = `${m[1] ? 'Uncapped' : 'Capped'} ${kind} ${m[3]}`;
  return words;
}

/**
 * Which skip buttons the creator sees (owner decisions, 20 December 2026; docs/adr/0064): none
 * after the auction or while paused; Skip set only with a player on the block and not in the
 * unsold (accelerated) round. The server refuses the same cases on its own.
 */
export function skipOptions(
  v: Pick<AuctionView, 'finished' | 'paused' | 'lot' | 'accelerated'>,
  isCreator: boolean,
): { set: boolean; tournament: boolean } {
  const any = isCreator && !v.finished && !v.paused;
  return { set: any && v.lot !== null && !v.accelerated, tournament: any };
}
