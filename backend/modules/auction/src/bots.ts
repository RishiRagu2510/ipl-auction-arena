// Live bots (ROADMAP P1-08; docs/adr/0021): the phase-0 policy from @arena/rules (botBid, with
// each bot's seeded appetite and the pool's average base price), deciding one turn at a time.

import type { PlayerSummary } from '@arena/contracts';
import {
  type BotPlayer,
  botAppetitePct,
  botBid,
  botUsesRtm,
  botValue,
  finalRaiseRange,
  type RoleRatings,
} from '@arena/rules';
import type { BotState, RtmCommand } from './engine';

/**
 * A player as a bot sees him. In season 1 every player's ratings are his role's approved starting
 * values (no per-player history yet); league ratings take over from season 2 (phase 5).
 */
export function asBotPlayer(p: PlayerSummary, roles: RoleRatings): BotPlayer {
  return {
    playerId: p.playerId,
    role: p.role,
    isOverseas: p.isOverseas,
    isCapped: p.isCapped,
    basePrice: p.basePrice,
    bat: roles[p.role].bat,
    bowl: roles[p.role].bowl,
  };
}

/**
 * One bot turn: the first bot (in a rotating order, so no franchise always goes first) that wants
 * the next price bids it. Null when no bot wants to raise.
 */
export function decideBotBid(
  state: BotState,
  roles: RoleRatings,
): { franchiseId: number; amount: number } | null {
  if (state.lot.rtm) return null; // bidding is over: see decideBotRtm
  const bots = state.franchises.filter((f) => f.isBot && f.franchiseId !== state.lot.leader);
  if (bots.length === 0) return null;
  const start = state.lot.priceSeq % bots.length;
  const lot = asBotPlayer(state.lot.player, roles);
  for (const f of [...bots.slice(start), ...bots.slice(0, start)]) {
    const squad = f.players
      .map((id) => state.players.get(id))
      .filter((p): p is PlayerSummary => p !== undefined);
    const d = botBid({
      purse: f.purse,
      squad: squad.map((p) => asBotPlayer(p, roles)),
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
 * A bot's RTM step (P2-04; docs/adr/0033), or null when the step is a person's. As holder it uses
 * the card if the price is within its value (botUsesRtm); as winner it makes its one final raise
 * up to its own value, or none if that is below the next step.
 */
export function decideBotRtm(
  state: BotState,
  roles: RoleRatings,
): Omit<RtmCommand, 'commandId' | 'lotId'> | null {
  const r = state.lot.rtm;
  if (!r) return null;
  const actor = r.step === 'RAISE' ? r.winnerId : r.holderId;
  const f = state.franchises.find((x) => x.franchiseId === actor);
  if (!f?.isBot) return null;
  const squad = f.players
    .map((id) => state.players.get(id))
    .filter((p): p is PlayerSummary => p !== undefined)
    .map((p) => asBotPlayer(p, roles));
  const view = {
    purse: f.purse,
    squad,
    lot: asBotPlayer(state.lot.player, roles),
    appetitePct: botAppetitePct(state.seed, f.franchiseId),
    roles,
    poolAverageBase: state.poolAverageBase,
  };
  if (r.step !== 'RAISE')
    return {
      franchiseId: actor,
      action: botUsesRtm({ ...view, price: r.price }) ? 'use' : 'pass',
    };
  const range = finalRaiseRange({ purse: f.purse, squad }, state.lot.player, r.price);
  const { value } = botValue(view);
  const amount = range && value >= range.min ? Math.min(value, range.max) : 0;
  return { franchiseId: actor, action: 'raise', amount };
}
