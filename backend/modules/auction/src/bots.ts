// Live bots (ROADMAP P1-08; docs/adr/0021): the phase-0 policy from @arena/rules (botBid, with
// each bot's seeded appetite and the pool's average base price), deciding one turn at a time.

import type { PlayerSummary } from '@arena/contracts';
import { type BotPlayer, botAppetitePct, botBid, type RoleRatings } from '@arena/rules';
import type { BotState } from './engine';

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
