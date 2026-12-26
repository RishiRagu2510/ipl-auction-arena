// Bot policy (ROADMAP P0-08; docs/adr/0011). Simple, explainable rules: every decision returns a
// reason. Bots use the same rule checks as people (checkBid, checkRetentions); they never decide
// anything the server would refuse. All maths is whole numbers.
import { AUCTION_DEFAULTS, maxBid, nextBid } from './money';
import { seededRandom } from './random';
import { checkRetentions, type RetentionRules, type SeasonKind } from './season';
import { canAddPlayer, checkBid } from './squad';

export type Role = 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
export type RoleRatings = Record<Role, { bat: number; bowl: number }>;

export interface BotPlayer {
  playerId: number;
  role: Role;
  isOverseas: boolean;
  isCapped: boolean;
  /** Base price in lakh, from the auction list. */
  basePrice: number;
  /** Current ratings in this league (0 to 99). */
  bat: number;
  bowl: number;
}

/** Bot settings. Chosen by Claude with the owner's leave, to be tuned with the P0-09 report. */
export interface BotSettings {
  /** How many of each role a bot aims for (sums to its target squad). */
  targets: Record<Role, number>;
  /** It never holds more than this many of a role. */
  roleCaps: Record<Role, number>;
  /** Value premium per player still needed in the role, in % of the base price. */
  needPremiumPct: number;
  /** Value change per rating point above or below the role's starting value, in %. */
  ratingPct: number;
  /** One player may cost at most this % of the average budget per remaining target slot. */
  budgetFactorPct: number;
  /** Each bot's appetite is drawn from this range (in %), so bots are not all alike. */
  appetiteMinPct: number;
  appetiteMaxPct: number;
}

export const DEFAULT_BOT_SETTINGS: BotSettings = Object.freeze({
  targets: { BAT: 5, WK: 2, AR: 5, PACE: 5, SPIN: 3 },
  roleCaps: { BAT: 7, WK: 3, AR: 7, PACE: 7, SPIN: 5 },
  needPremiumPct: 0, // tuned with the owner at P0-10 (docs/adr/0013)
  ratingPct: 3,
  budgetFactorPct: 300,
  appetiteMinPct: 80,
  appetiteMaxPct: 120,
});

export type BidReason =
  | 'NEEDS_ROLE'
  | 'FILLER'
  | 'ABOVE_VALUE'
  | 'ROLE_FULL'
  | 'SQUAD_FULL'
  | 'OVERSEAS_LIMIT'
  | 'ABOVE_MAX_BID'
  | 'SQUAD_COMPLETE'
  | 'ALREADY_OWNED';

export interface BotView {
  /** Purse left, in lakh. */
  purse: number;
  squad: readonly BotPlayer[];
  lot: BotPlayer;
  appetitePct: number;
  roles: RoleRatings;
  settings?: BotSettings;
  /**
   * Average base price of this auction's pool, in lakh. When given, a player is worth his share of
   * the bot's budget per remaining slot in proportion to his base price against this average
   * (owner review, P0-10). Without it, a bot values a player from his base price alone.
   */
  poolAverageBase?: number;
}

/** The rating that matters for a role: batting for BAT and WK, bowling for PACE and SPIN, both for AR. */
export function roleRating(p: Pick<BotPlayer, 'role' | 'bat' | 'bowl'>): number {
  if (p.role === 'BAT' || p.role === 'WK') return p.bat;
  if (p.role === 'PACE' || p.role === 'SPIN') return p.bowl;
  return Math.floor((p.bat + p.bowl) / 2);
}

const total = (r: Record<Role, number>) => Object.values(r).reduce((s, x) => s + x, 0);

/** Each bot's appetite in %, drawn once per league seed and franchise. */
export function botAppetitePct(
  seed: number,
  franchiseId: number,
  s: BotSettings = DEFAULT_BOT_SETTINGS,
): number {
  const rng = seededRandom(((seed ^ Math.imul(franchiseId, 0x9e3779b1)) >>> 0) as number);
  return s.appetiteMinPct + rng.nextInt(s.appetiteMaxPct - s.appetiteMinPct + 1);
}

/** The most this bot will pay for the lot, in lakh, and why (0 means it will not bid). */
export function botValue(v: BotView): { value: number; reason: BidReason } {
  const s = v.settings ?? DEFAULT_BOT_SETTINGS;
  const { lot, squad } = v;
  const blocked = canAddPlayer(squad, lot);
  if (blocked.includes('DUPLICATE_PLAYER')) return { value: 0, reason: 'ALREADY_OWNED' };
  if (blocked.includes('SQUAD_FULL')) return { value: 0, reason: 'SQUAD_FULL' };
  if (blocked.includes('OVERSEAS_LIMIT')) return { value: 0, reason: 'OVERSEAS_LIMIT' };
  const have = squad.filter((p) => p.role === lot.role).length;
  if (have >= s.roleCaps[lot.role]) return { value: 0, reason: 'ROLE_FULL' };
  const need = s.targets[lot.role] - have;
  if (need <= 0) {
    // Role covered: only a cheap filler, and only while the squad is short of the minimum.
    return squad.length < AUCTION_DEFAULTS.minSquad
      ? { value: lot.basePrice, reason: 'FILLER' }
      : { value: 0, reason: 'SQUAD_COMPLETE' };
  }
  const start = roleRating({ role: lot.role, ...v.roles[lot.role] });
  const ratingFactor = Math.max(0, 100 + s.ratingPct * (roleRating(lot) - start));
  // Budget per remaining target slot, after the ₹30L reserve for the slots still needed to reach 18.
  const slotsLeft = Math.max(1, total(s.targets) - squad.length);
  const spendable = Math.max(
    0,
    v.purse -
      AUCTION_DEFAULTS.minBasePrice * Math.max(0, AUCTION_DEFAULTS.minSquad - (squad.length + 1)),
  );
  const perSlot = Math.floor(spendable / slotsLeft);
  // A fair price: his share of the budget per slot, scaled by his base price against the pool.
  const fair = v.poolAverageBase
    ? Math.floor((perSlot * lot.basePrice) / v.poolAverageBase)
    : lot.basePrice;
  let value = Math.floor(
    (fair * (100 + s.needPremiumPct * (need - 1)) * ratingFactor * v.appetitePct) / 1_000_000,
  );
  // One player costs at most budgetFactorPct of the budget per slot.
  value = Math.min(value, Math.floor((perSlot * s.budgetFactorPct) / 100));
  return { value: Math.max(value, lot.basePrice), reason: 'NEEDS_ROLE' };
}

/** One bidding decision: the next legal amount if it is within the bot's value, else pass. */
export function botBid(v: BotView & { currentPrice: number | null }): {
  bid: number | null;
  reason: BidReason;
} {
  const { value, reason } = botValue(v);
  if (value === 0) return { bid: null, reason };
  const amount = v.currentPrice === null ? v.lot.basePrice : nextBid(v.currentPrice);
  if (amount > value) return { bid: null, reason: 'ABOVE_VALUE' };
  if (amount > maxBid({ purse: v.purse, squadSize: v.squad.length }))
    return { bid: null, reason: 'ABOVE_MAX_BID' };
  if (checkBid({ purse: v.purse, squad: v.squad, player: v.lot, amount }).length > 0)
    return { bid: null, reason: 'ABOVE_MAX_BID' };
  if (reason === 'FILLER' && v.currentPrice !== null) return { bid: null, reason: 'ABOVE_VALUE' };
  return { bid: amount, reason };
}

/** Right to match (mini auctions): use a card if the winning price is within the bot's value and legal. */
export function botUsesRtm(v: BotView & { price: number }): boolean {
  const { value } = botValue(v);
  return (
    value > 0 &&
    v.price <= value &&
    checkBid({ purse: v.purse, squad: v.squad, player: v.lot, amount: v.price }).length === 0
  );
}

export interface RetainCandidate extends BotPlayer {
  /** Current contract price, in lakh. */
  lastPrice: number;
}

/**
 * README AUTO_TOP, for an owner who misses the retention deadline: his best players who are worth
 * their price (docs/adr/0071), judged as a bot of average appetite would, up to the cap, within the
 * purse and the capped/uncapped limits. "Best" is measured against each
 * player's own role (docs/adr/0011): his rating minus his role's starting value (league form), then
 * the price paid for him, then the lower player id. Raw ratings across roles would always favour
 * pace bowlers (55) over batters (53) only because their scales start differently.
 */
export function autoTopRetentions(
  kind: SeasonKind,
  squad: readonly RetainCandidate[],
  rules: RetentionRules,
  roles: RoleRatings,
  poolAverageBase: number,
): RetainCandidate[] {
  return botRetentions(kind, squad, rules, roles, { appetitePct: 100, poolAverageBase });
}

/**
 * Bots (owner review, P0-10): walk the AUTO_TOP order but keep a player only if his fair price
 * to the bot (his value with no need premium) is at least his retention price: the next
 * fixed price, or ₹4 Cr uncapped (mini seasons; nobody is kept in a mega one). So bots often keep
 * fewer, earn RTM cards and save purse.
 */
export function botRetentions(
  kind: SeasonKind,
  squad: readonly RetainCandidate[],
  rules: RetentionRules,
  roles: RoleRatings,
  ctx: { appetitePct: number; poolAverageBase: number; settings?: BotSettings },
): RetainCandidate[] {
  return pickRetentions(kind, squad, rules, roles, (p, picks, cost, price) => {
    const view: BotView = {
      purse: rules.purse - cost,
      squad: picks,
      lot: p,
      appetitePct: ctx.appetitePct,
      roles,
      poolAverageBase: ctx.poolAverageBase,
      settings: { ...(ctx.settings ?? DEFAULT_BOT_SETTINGS), needPremiumPct: 0 },
    };
    return botValue(view).value >= price;
  });
}

function pickRetentions(
  kind: SeasonKind,
  squad: readonly RetainCandidate[],
  rules: RetentionRules,
  roles: RoleRatings,
  worthIt: (
    p: RetainCandidate,
    picks: RetainCandidate[],
    costSoFar: number,
    price: number,
  ) => boolean,
): RetainCandidate[] {
  if (!rules.hasPriorSquads) return [];
  const form = (p: RetainCandidate) =>
    roleRating(p) - roleRating({ role: p.role, ...roles[p.role] });
  const order = [...squad].sort(
    (a, b) => form(b) - form(a) || b.lastPrice - a.lastPrice || a.playerId - b.playerId,
  );
  const picks: RetainCandidate[] = [];
  let cost = 0;
  for (const p of order) {
    const next = [...picks, p];
    const result = checkRetentions(
      kind,
      next.map((x) => ({ playerId: x.playerId, capped: x.isCapped, lastPrice: x.lastPrice })),
      rules,
    );
    if (result.errors.length > 0) continue;
    if (!worthIt(p, picks, cost, result.cost - cost)) continue;
    picks.push(p);
    cost = result.cost;
  }
  return picks;
}
