// Live bots (ROADMAP P1-08; docs/adr/0021): the phase-0 policy from @arena/rules (botBid, with
// each bot's seeded appetite and the pool's average base price), deciding one turn at a time.

import type { PlayerSummary } from '@arena/contracts';
import {
  type BotPlayer,
  botAppetitePct,
  botBid,
  botUsesRtm,
  botValue,
  checkBid,
  finalRaiseRange,
  maxBid,
  nextBid,
  type RoleRatings,
} from '@arena/rules';
import type { BotState, RtmCommand } from './engine';

/** League ratings by player id (P5-05); a player not in it is at his role's starting value. */
export type BotRatings = ReadonlyMap<number, { bat: number; bowl: number }>;
const NONE: BotRatings = new Map();

/**
 * A player as a bot sees him: his league rating (frozen when the season was created; owner
 * decision 19 December 2026, docs/adr/0053), else his role's approved starting value, as for
 * everyone in season 1.
 */
export function asBotPlayer(
  p: PlayerSummary,
  roles: RoleRatings,
  ratings: BotRatings = NONE,
): BotPlayer {
  const r = ratings.get(p.playerId) ?? roles[p.role];
  return {
    playerId: p.playerId,
    role: p.role,
    isOverseas: p.isOverseas,
    isCapped: p.isCapped,
    basePrice: p.basePrice,
    bat: r.bat,
    bowl: r.bowl,
  };
}

/**
 * One bot turn: the first bot (in a rotating order, so no franchise always goes first) that wants
 * the next price bids it. Null when no bot wants to raise.
 */
export function decideBotBid(
  state: BotState,
  roles: RoleRatings,
  ratings: BotRatings = NONE,
): { franchiseId: number; amount: number } | null {
  if (state.lot.rtm) return null; // bidding is over: see decideBotRtm
  const bots = state.franchises.filter((f) => f.isBot && f.franchiseId !== state.lot.leader);
  if (bots.length === 0) return null;
  const start = state.lot.priceSeq % bots.length;
  const lot = asBotPlayer(state.lot.player, roles, ratings);
  for (const f of [...bots.slice(start), ...bots.slice(0, start)]) {
    const squad = f.players
      .map((id) => state.players.get(id))
      .filter((p): p is PlayerSummary => p !== undefined);
    const d = botBid({
      purse: f.purse,
      squad: squad.map((p) => asBotPlayer(p, roles, ratings)),
      lot,
      appetitePct: botAppetitePct(state.seed, f.franchiseId),
      roles,
      poolAverageBase: state.poolAverageBase,
      currentPrice: state.lot.price > 0 ? state.lot.price : null,
    });
    if (d.bid !== null) return { franchiseId: f.franchiseId, amount: d.bid };
  }
  return null;
}

/**
 * When the creator skips the open lot, the bots finish their bidding at once, so the player goes for
 * what he would have fetched and not the price at that moment (owner decision, 30 December 2026;
 * docs/adr/0080). The bids are worked out one after the other, as decideBotBid would make them, and
 * only the last ones are placed: the winner's, after the runner-up's (the leader cannot raise
 * himself). A bot alone in wanting him pays one step above the base price if it can. Empty when no
 * bot raises: the lot then closes as it stands.
 */
export function botsLastBids(
  state: BotState,
  roles: RoleRatings,
  ratings: BotRatings = NONE,
): { franchiseId: number; amount: number }[] {
  const bids: { franchiseId: number; amount: number }[] = [];
  let lot = state.lot;
  for (;;) {
    const bid = decideBotBid({ ...state, lot }, roles, ratings);
    if (!bid) break;
    bids.push(bid);
    lot = { ...lot, price: bid.amount, leader: bid.franchiseId, priceSeq: lot.priceSeq + 1 };
  }
  const last = bids.at(-1);
  if (!last) return [];
  const { basePrice } = state.lot.player;
  if (last.amount === basePrice) {
    const f = state.franchises.find((x) => x.franchiseId === last.franchiseId);
    const squad = (f?.players ?? [])
      .map((id) => state.players.get(id))
      .filter((p): p is PlayerSummary => p !== undefined);
    const amount = nextBid(basePrice);
    const ok =
      f && checkBid({ purse: f.purse, squad, player: state.lot.player, amount }).length === 0;
    return [ok ? { ...last, amount } : last];
  }
  const before = bids.at(-2);
  return before && before.franchiseId !== state.lot.leader ? [before, last] : [last];
}

/**
 * A bot's RTM step (docs/adr/0079), or null when the step is a person's. As holder it passes if the
 * price is over its value (botUsesRtm), else names a price halfway from there to its value; as winner it
 * pays the next step to keep him if he is worth that, else lets him go.
 */
export function decideBotRtm(
  state: BotState,
  roles: RoleRatings,
  ratings: BotRatings = NONE,
): Omit<RtmCommand, 'commandId' | 'lotId'> | null {
  const r = state.lot.rtm;
  if (!r) return null;
  const actor = r.step === 'RAISE' ? r.winnerId : r.holderId;
  const f = state.franchises.find((x) => x.franchiseId === actor);
  if (!f?.isBot) return null;
  const squad = f.players
    .map((id) => state.players.get(id))
    .filter((p): p is PlayerSummary => p !== undefined)
    .map((p) => asBotPlayer(p, roles, ratings));
  const view = {
    purse: f.purse,
    squad,
    lot: asBotPlayer(state.lot.player, roles, ratings),
    appetitePct: botAppetitePct(state.seed, f.franchiseId),
    roles,
    poolAverageBase: state.poolAverageBase,
  };
  const { value } = botValue(view);
  if (r.step === 'OFFER') {
    if (!botUsesRtm({ ...view, price: r.price })) return { franchiseId: actor, action: 'pass' };
    const most = Math.min(value, maxBid({ purse: f.purse, squadSize: squad.length }));
    const named = Math.floor((r.price + most) / 10) * 5; // halfway, to a whole ₹5 L
    return { franchiseId: actor, action: 'use', amount: Math.max(r.price, named) };
  }
  const range = finalRaiseRange({ purse: f.purse, squad }, state.lot.player, r.price);
  return {
    franchiseId: actor,
    action: 'raise',
    amount: range && value >= range.min ? range.min : 0,
  };
}
