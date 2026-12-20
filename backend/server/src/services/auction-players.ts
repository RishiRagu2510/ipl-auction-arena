// The room's players list (owner request, 20 December 2026): upcoming, sold and unsold, set by set,
// in the exact lot order (owner decision: the order is shown). Built from the auction's lots in
// PostgreSQL and the lot on the block in Valkey (the ledger can be a moment behind it).
import type { AuctionPlayersResponse, PlayerSummary } from '@arena/contracts';

export interface LotRecord {
  lotNo: number;
  lotId: string;
  playerId: number;
  round: 1 | 2;
  status: 'PENDING' | 'SOLD' | 'UNSOLD';
  franchiseId: number | null;
  price: number | null;
  rtm: boolean;
}

/**
 * Every player once, at his latest lot (an unsold player who comes back in the accelerated round
 * shows as upcoming again), in lot order. `onBlock` is the lot open in the room now, if any.
 */
export function auctionPlayers(
  lots: readonly LotRecord[],
  summaries: ReadonlyMap<number, PlayerSummary>,
  onBlock: string | null,
): AuctionPlayersResponse['players'] {
  const latest = new Map<number, LotRecord>();
  for (const l of lots) {
    const held = latest.get(l.playerId);
    if (!held || l.lotNo > held.lotNo) latest.set(l.playerId, l);
  }
  return [...latest.values()]
    .sort((a, b) => a.lotNo - b.lotNo)
    .flatMap((l) => {
      const player = summaries.get(l.playerId);
      if (!player) return [];
      const status =
        l.status === 'SOLD'
          ? ('SOLD' as const)
          : l.status === 'UNSOLD'
            ? ('UNSOLD' as const)
            : l.lotId === onBlock
              ? ('ON_BLOCK' as const)
              : ('UPCOMING' as const);
      return [
        {
          lotNo: l.lotNo,
          round: l.round,
          status,
          player,
          franchiseId: status === 'SOLD' ? l.franchiseId : null,
          price: status === 'SOLD' ? l.price : null,
          rtm: status === 'SOLD' && l.rtm,
        },
      ];
    });
}
