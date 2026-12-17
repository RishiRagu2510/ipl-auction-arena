// One auction among bots (ROADMAP P0-09; docs/adr/0012). Lots go set by set; within a set the
// order is a seeded shuffle. Bots are asked in turn, starting from a different bot each lot,
// until nobody raises. A released player won by another franchise may be matched with a right-
// to-match card (mini auctions). Unsold players get one accelerated round.
import { type BotSettings, botBid, botUsesRtm, type RoleRatings, seededRandom } from '@arena/rules';
import type { LabPlayer } from './data';

export type ContractSource = 'AUCTION' | 'ACCELERATED' | 'RTM' | 'RETAINED';
export interface Contract {
  player: LabPlayer;
  price: number;
  source: ContractSource;
}
export interface Franchise {
  id: number;
  purse: number;
  squad: Contract[];
  appetite: number;
  rtmCards: number;
}
export interface AuctionResult {
  sales: Array<{ playerId: number; franchiseId: number; price: number; source: ContractSource }>;
  unsold: LabPlayer[];
  rtmOffered: number;
  rtmUsed: number;
}

export function lotOrder(pool: readonly LabPlayer[], seed: number): LabPlayer[] {
  const rng = seededRandom(seed);
  const sets = [...new Set(pool.map((p) => p.auctionSet))].sort((a, b) => a - b);
  return sets.flatMap((set) =>
    rng.shuffle(pool.filter((p) => p.auctionSet === set).sort((a, b) => a.playerId - b.playerId)),
  );
}

export function runAuction(
  pool: readonly LabPlayer[],
  franchises: Franchise[],
  opts: {
    seed: number;
    roles: RoleRatings;
    releasedBy: ReadonlyMap<number, number>;
    rtm: boolean;
    settings?: BotSettings;
  },
): AuctionResult {
  const result: AuctionResult = { sales: [], unsold: [], rtmOffered: 0, rtmUsed: 0 };
  const byId = new Map(franchises.map((f) => [f.id, f]));
  // Bots value players against this pool's average base price (owner review, P0-10).
  const poolAverageBase = Math.max(
    1,
    Math.round(pool.reduce((s, p) => s + p.basePrice, 0) / Math.max(1, pool.length)),
  );
  const view = (f: Franchise, lot: LabPlayer) => ({
    purse: f.purse,
    squad: f.squad.map((c) => c.player),
    lot,
    appetitePct: f.appetite,
    roles: opts.roles,
    poolAverageBase,
    ...(opts.settings ? { settings: opts.settings } : {}),
  });
  let lotNo = 0;
  const sell = (lot: LabPlayer, source: ContractSource): boolean => {
    const start = lotNo++ % franchises.length;
    const order = [...franchises.slice(start), ...franchises.slice(0, start)];
    let price: number | null = null;
    let leader: Franchise | null = null;
    for (let raised = true; raised; ) {
      raised = false;
      for (const f of order) {
        if (f === leader) continue;
        const d = botBid({ ...view(f, lot), currentPrice: price });
        if (d.bid === null) continue;
        price = d.bid;
        leader = f;
        raised = true;
      }
    }
    if (leader === null || price === null) return false;
    let buyer = leader;
    let how = source;
    const releasedBy = opts.releasedBy.get(lot.playerId);
    if (opts.rtm && releasedBy !== undefined && releasedBy !== leader.id) {
      const original = byId.get(releasedBy);
      if (original && original.rtmCards > 0) {
        result.rtmOffered++;
        if (botUsesRtm({ ...view(original, lot), price })) {
          original.rtmCards--;
          result.rtmUsed++;
          buyer = original;
          how = 'RTM';
        }
      }
    }
    buyer.purse -= price;
    buyer.squad.push({ player: lot, price, source: how });
    result.sales.push({ playerId: lot.playerId, franchiseId: buyer.id, price, source: how });
    return true;
  };
  const unsold = lotOrder(pool, opts.seed).filter((lot) => !sell(lot, 'AUCTION'));
  result.unsold = unsold.filter((lot) => !sell(lot, 'ACCELERATED'));
  return result;
}
