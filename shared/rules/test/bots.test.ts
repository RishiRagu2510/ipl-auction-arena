// Bot policy (ROADMAP P0-08; docs/adr/0011). Players are real records from players.csv. Bid
// amounts and league rating changes are game output.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type BotPlayer,
  botAppetitePct,
  botBid,
  botRetentions,
  botUsesRtm,
  checkBid,
  checkRetentions,
  checkSquad,
  DEFAULT_BOT_SETTINGS,
  nextBid,
  type RoleRatings,
  seasonPurse,
} from '../src/index';
import { REAL_PLAYERS, type RealPlayer } from './real-players';

const ROLES: RoleRatings = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
const asBot = (p: RealPlayer, adj = 0): BotPlayer => ({
  playerId: p.playerId,
  role: p.role as BotPlayer['role'],
  isOverseas: p.isOverseas,
  isCapped: p.isCapped,
  basePrice: p.basePrice,
  bat: Math.max(0, Math.min(99, (ROLES[p.role as BotPlayer['role']]?.bat ?? 50) + adj)),
  bowl: Math.max(0, Math.min(99, (ROLES[p.role as BotPlayer['role']]?.bowl ?? 50) + adj)),
});
const POOL = REAL_PLAYERS.map((p) => asBot(p));
const byName = (n: string) => asBot(REAL_PLAYERS.find((p) => p.name === n) as RealPlayer);
const S = DEFAULT_BOT_SETTINGS;

describe('botBid: one decision', () => {
  it('opens at the base price for a player it needs, and says why', () => {
    const d = botBid({
      purse: 12000,
      squad: [],
      lot: byName('Devon Conway'),
      currentPrice: null,
      appetitePct: 100,
      roles: ROLES,
    });
    expect(d).toEqual({ bid: 200, reason: 'NEEDS_ROLE' });
  });

  it('values a higher base price more (owner decision: base price is the signal)', () => {
    const value = (n: string) => {
      let price: number | null = null;
      for (;;) {
        const d = botBid({
          purse: 12000,
          squad: [],
          lot: byName(n),
          currentPrice: price,
          appetitePct: 100,
          roles: ROLES,
        });
        if (d.bid === null) return price ?? 0;
        price = d.bid;
      }
    };
    expect(value('Devon Conway')).toBeGreaterThan(value('Karun Nair')); // ₹2 Cr base v ₹75L base, both batters
  });

  it('stops at its value and gives the reason', () => {
    const lot = byName('Karun Nair');
    const d = botBid({
      purse: 12000,
      squad: [],
      lot,
      currentPrice: 5000,
      appetitePct: 100,
      roles: ROLES,
    });
    expect(d).toEqual({ bid: null, reason: 'ABOVE_VALUE' });
  });

  it('passes when the squad, the overseas limit or the role cap is full', () => {
    const overseas = POOL.filter((p) => p.isOverseas).slice(0, 8);
    const d1 = botBid({
      purse: 12000,
      squad: overseas,
      lot: POOL.filter((p) => p.isOverseas)[8] as BotPlayer,
      currentPrice: null,
      appetitePct: 100,
      roles: ROLES,
    });
    expect(d1.reason).toBe('OVERSEAS_LIMIT');
    const spinners = POOL.filter((p) => p.role === 'SPIN' && !p.isOverseas);
    const d2 = botBid({
      purse: 12000,
      squad: spinners.slice(0, S.roleCaps.SPIN),
      lot: spinners[S.roleCaps.SPIN] as BotPlayer,
      currentPrice: null,
      appetitePct: 100,
      roles: ROLES,
    });
    expect(d2.reason).toBe('ROLE_FULL');
  });

  it('only buys cheap fillers once a role is covered but the squad is short of 18', () => {
    const bats = POOL.filter((p) => p.role === 'BAT' && !p.isOverseas).slice(0, S.targets.BAT);
    const lot = POOL.filter((p) => p.role === 'BAT' && !p.isOverseas)[S.targets.BAT] as BotPlayer;
    expect(
      botBid({
        purse: 12000,
        squad: bats,
        lot,
        currentPrice: null,
        appetitePct: 100,
        roles: ROLES,
      }),
    ).toEqual({ bid: lot.basePrice, reason: 'FILLER' });
    expect(
      botBid({
        purse: 12000,
        squad: bats,
        lot,
        currentPrice: lot.basePrice,
        appetitePct: 100,
        roles: ROLES,
      }).bid,
    ).toBeNull();
  });

  it('values league form from season 2: a better-rated player of the same role is worth more', () => {
    const base = byName('Karun Nair');
    const better = { ...base, bat: base.bat + 10 };
    const top = (lot: BotPlayer) => {
      let price: number | null = null;
      for (;;) {
        const d = botBid({
          purse: 12000,
          squad: [],
          lot,
          currentPrice: price,
          appetitePct: 100,
          roles: ROLES,
        });
        if (d.bid === null) return price ?? 0;
        price = d.bid;
      }
    };
    expect(top(better)).toBeGreaterThan(top(base));
  });
});

describe('botAppetitePct', () => {
  it('gives each bot its own appetite of 80 to 120%, the same for the same seed', () => {
    const a = Array.from({ length: 10 }, (_, i) => botAppetitePct(42, i + 1));
    expect(a.every((x) => x >= 80 && x <= 120)).toBe(true);
    expect(new Set(a).size).toBeGreaterThan(1);
    expect(Array.from({ length: 10 }, (_, i) => botAppetitePct(42, i + 1))).toEqual(a);
  });
});

/** A plain auction among bots: lots in order, bots asked in turn until nobody raises. Test harness only. */
function botAuction(lots: readonly BotPlayer[], seed: number, purse: number) {
  const ids = Array.from({ length: 10 }, (_, i) => i + 1);
  const state = new Map(
    ids.map((id) => [id, { purse, squad: [] as BotPlayer[], appetite: botAppetitePct(seed, id) }]),
  );
  const unsold: BotPlayer[] = [];
  const sell = (lot: BotPlayer) => {
    let price: number | null = null;
    let leader: number | null = null;
    for (let raised = true; raised; ) {
      raised = false;
      for (const id of ids) {
        if (id === leader) continue;
        const s = state.get(id) as { purse: number; squad: BotPlayer[]; appetite: number };
        const d = botBid({
          purse: s.purse,
          squad: s.squad,
          lot,
          currentPrice: price,
          appetitePct: s.appetite,
          roles: ROLES,
        });
        if (d.bid === null) continue;
        // Every bid a bot makes must be legal.
        expect(checkBid({ purse: s.purse, squad: s.squad, player: lot, amount: d.bid })).toEqual(
          [],
        );
        expect(d.bid).toBe(price === null ? lot.basePrice : nextBid(price)); // the next legal amount
        price = d.bid;
        leader = id;
        raised = true;
      }
    }
    if (leader === null || price === null) return false;
    const s = state.get(leader) as { purse: number; squad: BotPlayer[] };
    s.purse -= price;
    s.squad.push(lot);
    return true;
  };
  for (const lot of lots) if (!sell(lot)) unsold.push(lot);
  for (const lot of unsold) sell(lot); // accelerated round: unsold players offered once more
  return state;
}

describe('bots in a whole mega auction of the real 2027 pool (P0-08 "done when")', () => {
  it('never bid illegally, and every franchise ends with a legal squad and a purse of 0 or more', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        const lots = [...POOL].sort((a, b) => a.playerId - b.playerId);
        const state = botAuction(lots, seed, seasonPurse(1));
        for (const s of state.values()) {
          expect(s.purse).toBeGreaterThanOrEqual(0);
          expect(checkSquad(s.squad)).toEqual([]);
        }
      }),
      { numRuns: 20 },
    );
  });
});

describe('botRetentions (README AUTO_TOP)', () => {
  const rule = (purse: number) => ({
    miniMaxRetentions: 5,
    hasPriorSquads: true,
    rtmInMini: true,
    purse,
  });

  it('keeps legal retentions for any real squad, in both kinds of auction', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray([...POOL], { minLength: 18, maxLength: 25 }),
        fc.array(fc.integer({ min: -15, max: 15 }), { minLength: 25, maxLength: 25 }),
        fc.constantFrom<'MINI' | 'MEGA'>('MINI', 'MEGA'),
        (squad, adjust, kind) => {
          const players = squad.map((p, i) => ({
            ...asBot(
              REAL_PLAYERS.find((r) => r.playerId === p.playerId) as RealPlayer,
              adjust[i] ?? 0,
            ),
            lastPrice: p.basePrice,
          }));
          const picks = botRetentions(kind, players, rule(seasonPurse(2)), ROLES);
          expect(
            checkRetentions(
              kind,
              picks.map((p) => ({
                playerId: p.playerId,
                capped: p.isCapped,
                lastPrice: p.lastPrice,
              })),
              rule(seasonPurse(2)),
            ).errors,
          ).toEqual([]);
          expect(picks.length).toBe(
            kind === 'MINI'
              ? 5
              : Math.min(
                  6,
                  Math.min(5, players.filter((p) => p.isCapped).length) +
                    Math.min(2, players.filter((p) => !p.isCapped).length),
                ),
          );
        },
      ),
    );
  });

  it('ranks by form against the role, not by raw rating across roles', () => {
    const bat = POOL.find((p) => p.role === 'BAT' && !p.isOverseas) as BotPlayer;
    const pace = POOL.find((p) => p.role === 'PACE' && !p.isOverseas) as BotPlayer;
    const squad = [
      { ...pace, lastPrice: 30 }, // 55 bowl: average for a pace bowler
      { ...bat, bat: bat.bat + 4, lastPrice: 30 }, // 57 bat: 4 above a batter's start
    ];
    const picks = botRetentions(
      'MINI',
      squad,
      { ...rule(seasonPurse(2)), miniMaxRetentions: 1 },
      ROLES,
    );
    expect(picks.map((p) => p.playerId)).toEqual([bat.playerId]);
  });

  it('keeps the highest-rated players for their role first', () => {
    const squad = POOL.filter((p) => p.role === 'BAT' && !p.isOverseas)
      .slice(0, 7)
      .map((p, i) => ({ ...p, bat: p.bat + i, lastPrice: p.basePrice }));
    const picks = botRetentions('MINI', squad, rule(seasonPurse(2)), ROLES);
    expect(picks.map((p) => p.bat)).toEqual(
      [...squad]
        .map((p) => p.bat)
        .sort((a, b) => b - a)
        .slice(0, 5),
    );
  });

  it('keeps nobody in season 1', () => {
    const squad = POOL.slice(0, 18).map((p) => ({ ...p, lastPrice: p.basePrice }));
    expect(
      botRetentions('MEGA', squad, { ...rule(seasonPurse(1)), hasPriorSquads: false }, ROLES),
    ).toEqual([]);
  });
});

describe('botUsesRtm', () => {
  it('matches a winning price within its own value, and only legally', () => {
    const lot = byName('Devon Conway');
    expect(
      botUsesRtm({ purse: 12000, squad: [], lot, price: 200, appetitePct: 100, roles: ROLES }),
    ).toBe(true);
    expect(
      botUsesRtm({ purse: 12000, squad: [], lot, price: 11000, appetitePct: 100, roles: ROLES }),
    ).toBe(false);
    const overseas = POOL.filter((p) => p.isOverseas && p.playerId !== lot.playerId).slice(0, 8);
    expect(
      botUsesRtm({
        purse: 12000,
        squad: overseas,
        lot,
        price: 200,
        appetitePct: 100,
        roles: ROLES,
      }),
    ).toBe(false);
  });
});
