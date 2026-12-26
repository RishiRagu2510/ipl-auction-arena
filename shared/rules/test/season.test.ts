// Season and retention rules (README "Seasons, retentions and the 3-season cycle").
// Players are real records from players.csv. A retained player's last price is his real base
// price: a price an auction can always produce (he can be bought at his base price).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkRetentions,
  RETAIN_CAPPED_PRICES,
  RETAIN_UNCAPPED_PRICE,
  type RetentionPick,
  type RetentionRules,
  retentionLimit,
  retentionPrices,
  rtmCards,
  seasonKind,
  seasonPurse,
} from '../src/index';
import { REAL_PLAYERS, type RealPlayer } from './real-players';

const pick = (p: RealPlayer): RetentionPick => ({
  playerId: p.playerId,
  capped: p.isCapped,
  lastPrice: p.basePrice,
});
const CAPPED = REAL_PLAYERS.filter((p) => p.isCapped);
const UNCAPPED = REAL_PLAYERS.filter((p) => !p.isCapped);

/** README defaults for season 2 onward. */
const rules = (over: Partial<RetentionRules> = {}): RetentionRules => ({
  miniMaxRetentions: 6,
  hasPriorSquads: true,
  rtmInMini: true,
  purse: seasonPurse(2),
  ...over,
});

describe('seasonKind (README: MEGA, MINI, MINI, MEGA, ... with megaEvery 3)', () => {
  it('follows the 3-season cycle for the first 8 seasons', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => seasonKind(n))).toEqual([
      'MEGA',
      'MINI',
      'MINI',
      'MEGA',
      'MINI',
      'MINI',
      'MEGA',
      'MINI',
    ]);
  });

  it('uses the league setting mega_every', () => {
    expect([1, 2, 3, 4, 5].map((n) => seasonKind(n, 2))).toEqual([
      'MEGA',
      'MINI',
      'MEGA',
      'MINI',
      'MEGA',
    ]);
  });

  it('refuses a season below 1 and a cycle shorter than 2 (the leagues table CHECK)', () => {
    expect(() => seasonKind(0)).toThrow(RangeError);
    expect(() => seasonKind(1.5)).toThrow(RangeError);
    expect(() => seasonKind(3, 1)).toThrow(RangeError);
  });
});

describe('checkRetentions: season 1', () => {
  it('allows no retentions, because nobody has a squad yet', () => {
    const r = rules({ hasPriorSquads: false, purse: seasonPurse(1) });
    expect(checkRetentions('MEGA', [], r)).toEqual({ errors: [], cost: 0 });
    expect(checkRetentions('MEGA', CAPPED.slice(0, 1).map(pick), r).errors).toEqual([
      'NOTHING_TO_RETAIN',
    ]);
  });
});

describe('checkRetentions: mini auction (owner decision, 26 December 2026; docs/adr/0069)', () => {
  it('charges the fixed prices in the order the capped players are picked, ₹4 Cr uncapped', () => {
    const picks = [...CAPPED.slice(0, 3), UNCAPPED[0] as RealPlayer].map(pick);
    expect(checkRetentions('MINI', picks, rules())).toEqual({
      errors: [],
      cost: 1800 + 1400 + 1100 + 400,
    });
  });

  it('allows 5 capped and 1 uncapped, or 4 capped and 2 uncapped', () => {
    const fiveOne = [...CAPPED.slice(0, 5), ...UNCAPPED.slice(0, 1)].map(pick);
    expect(checkRetentions('MINI', fiveOne, rules())).toEqual({ errors: [], cost: 7500 + 400 });
    const fourTwo = [...CAPPED.slice(0, 4), ...UNCAPPED.slice(0, 2)].map(pick);
    expect(checkRetentions('MINI', fourTwo, rules())).toEqual({ errors: [], cost: 6100 + 800 });
  });

  it('rejects a 7th retention, a 6th capped and a 3rd uncapped player', () => {
    expect(
      checkRetentions('MINI', [...CAPPED.slice(0, 5), ...UNCAPPED.slice(0, 2)].map(pick), rules())
        .errors,
    ).toEqual(['TOO_MANY_RETENTIONS']);
    expect(checkRetentions('MINI', CAPPED.slice(0, 6).map(pick), rules()).errors).toEqual([
      'TOO_MANY_CAPPED',
    ]);
    expect(checkRetentions('MINI', UNCAPPED.slice(0, 3).map(pick), rules()).errors).toEqual([
      'TOO_MANY_UNCAPPED',
    ]);
  });

  it('follows a lower league setting, and never allows more than 6', () => {
    const three = CAPPED.slice(0, 3).map(pick);
    expect(checkRetentions('MINI', three, rules({ miniMaxRetentions: 3 })).errors).toEqual([]);
    expect(
      checkRetentions('MINI', CAPPED.slice(0, 4).map(pick), rules({ miniMaxRetentions: 3 })).errors,
    ).toEqual(['TOO_MANY_RETENTIONS']);
    expect(retentionLimit('MINI', { miniMaxRetentions: 10 })).toBe(6);
  });

  it('ignores what the player was bought for', () => {
    const picks = CAPPED.slice(0, 2).map((p) => ({ ...pick(p), lastPrice: 30 }));
    expect(checkRetentions('MINI', picks, rules()).cost).toBe(1800 + 1400);
  });

  it('rejects a duplicate pick', () => {
    const first = pick(REAL_PLAYERS[0] as RealPlayer);
    expect(checkRetentions('MINI', [first, first], rules()).errors).toEqual(['DUPLICATE_PLAYER']);
  });

  it('rejects picks that cost more than the purse', () => {
    const picks = CAPPED.slice(0, 2).map(pick);
    expect(checkRetentions('MINI', picks, rules({ purse: 3199 })).errors).toEqual([
      'PURSE_EXCEEDED',
    ]);
  });

  it('holds the official 2025 retention prices in lakh', () => {
    expect(RETAIN_CAPPED_PRICES).toEqual([1800, 1400, 1100, 1800, 1400]);
    expect(RETAIN_UNCAPPED_PRICE).toBe(400);
  });
});

describe('checkRetentions: later mega auction', () => {
  it('nobody is kept', () => {
    expect(retentionLimit('MEGA', rules())).toBe(0);
    expect(checkRetentions('MEGA', [], rules())).toEqual({ errors: [], cost: 0 });
    expect(checkRetentions('MEGA', CAPPED.slice(0, 1).map(pick), rules()).errors).toEqual([
      'TOO_MANY_RETENTIONS',
    ]);
  });
});

describe('rtmCards (mini auctions only; cards = the limit, 6, less players retained)', () => {
  it('gives 3 cards to a franchise that keeps 3 (README example)', () => {
    expect(rtmCards('MINI', 3, rules())).toBe(3);
    expect(rtmCards('MINI', 3, rules({ miniMaxRetentions: 10 }))).toBe(3);
  });

  it('gives no cards at a mega auction or when rtm_in_mini is off', () => {
    expect(rtmCards('MEGA', 0, rules())).toBe(0);
    expect(rtmCards('MINI', 0, rules({ rtmInMini: false }))).toBe(0);
  });

  it('never goes below zero', () => {
    expect(rtmCards('MINI', 6, rules())).toBe(0);
  });
});

describe('properties over shuffled real players', () => {
  it('a mini retention is legal exactly within the limits, and its cards fill the rest', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(REAL_PLAYERS as RealPlayer[], { minLength: 0, maxLength: 10 }),
        (players) => {
          const { errors } = checkRetentions('MINI', players.map(pick), rules());
          const capped = players.filter((p) => p.isCapped).length;
          expect(errors.length === 0).toBe(
            players.length <= 6 && capped <= 5 && players.length - capped <= 2,
          );
          if (errors.length === 0)
            expect(players.length + rtmCards('MINI', players.length, rules())).toBe(6);
        },
      ),
    );
  });

  it('a legal mini retention costs the first capped prices plus ₹4 Cr per uncapped player', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(CAPPED as RealPlayer[], { minLength: 0, maxLength: 5 }),
        fc.shuffledSubarray(UNCAPPED as RealPlayer[], { minLength: 0, maxLength: 2 }),
        fc.array(fc.nat(), { minLength: 7, maxLength: 7 }),
        (capped, uncapped, order) => {
          fc.pre(capped.length + uncapped.length <= 6);
          // Interleave capped and uncapped picks in a generated order.
          const picks = [...capped, ...uncapped]
            .map((p, i) => ({ p, key: order[i] ?? 0 }))
            .sort((a, b) => a.key - b.key)
            .map((x) => x.p);
          const slabs = RETAIN_CAPPED_PRICES.slice(0, capped.length).reduce((s, x) => s + x, 0);
          expect(checkRetentions('MINI', picks.map(pick), rules())).toEqual({
            errors: [],
            cost: slabs + uncapped.length * RETAIN_UNCAPPED_PRICE,
          });
        },
      ),
    );
  });
});

describe('retentionPrices: what each retained player costs (P2-02 reveal, P2-03 purse)', () => {
  it('mini: capped players take the fixed prices in pick order, uncapped ₹4 Cr', () => {
    const [c1, c2, c3] = CAPPED.map(pick) as [RetentionPick, RetentionPick, RetentionPick];
    const [u1] = UNCAPPED.map(pick) as [RetentionPick];
    expect(retentionPrices('MINI', [c1, u1, c2, c3])).toEqual([
      1800,
      RETAIN_UNCAPPED_PRICE,
      1400,
      1100,
    ]);
  });

  it('always adds up to the cost checkRetentions charges', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<'MINI' | 'MEGA'>('MINI', 'MEGA'),
        fc.shuffledSubarray(REAL_PLAYERS.slice(0, 60), { maxLength: 6 }),
        (kind, players) => {
          const picks = players.map(pick);
          const total = retentionPrices(kind, picks).reduce((a, b) => a + b, 0);
          expect(total).toBe(checkRetentions(kind, picks, rules({ purse: 100_000 })).cost);
          expect(RETAIN_CAPPED_PRICES.length).toBe(5);
        },
      ),
    );
  });
});
