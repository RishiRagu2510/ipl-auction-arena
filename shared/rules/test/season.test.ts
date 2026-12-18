// Season and retention rules (README "Seasons, retentions and the 3-season cycle").
// Players are real records from players.csv. A retained player's last price is his real base
// price: a price an auction can always produce (he can be bought at his base price).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkRetentions,
  MEGA_CAPPED_PRICES,
  MEGA_UNCAPPED_PRICE,
  type RetentionPick,
  type RetentionRules,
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
  miniMaxRetentions: 5,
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

describe('checkRetentions: mini auction', () => {
  it('keeps up to 5 players at their last price', () => {
    const picks = REAL_PLAYERS.slice(0, 5).map(pick);
    const cost = picks.reduce((s, p) => s + p.lastPrice, 0);
    expect(checkRetentions('MINI', picks, rules())).toEqual({ errors: [], cost });
  });

  it('rejects a 6th retention (README example)', () => {
    expect(checkRetentions('MINI', REAL_PLAYERS.slice(0, 6).map(pick), rules()).errors).toEqual([
      'TOO_MANY_RETENTIONS',
    ]);
  });

  it('uses the league setting mini_max_retentions', () => {
    const picks = REAL_PLAYERS.slice(0, 6).map(pick);
    expect(checkRetentions('MINI', picks, rules({ miniMaxRetentions: 25 })).errors).toEqual([]);
  });

  it('rejects a duplicate pick', () => {
    const first = pick(REAL_PLAYERS[0] as RealPlayer);
    expect(checkRetentions('MINI', [first, first], rules()).errors).toEqual(['DUPLICATE_PLAYER']);
  });

  it('rejects picks that cost more than the purse', () => {
    const picks = REAL_PLAYERS.filter((p) => p.basePrice === 200)
      .slice(0, 5)
      .map(pick); // 5 x ₹2 Cr = ₹10 Cr
    expect(checkRetentions('MINI', picks, rules({ purse: 999 })).errors).toEqual([
      'PURSE_EXCEEDED',
    ]);
  });
});

describe('checkRetentions: later mega auction', () => {
  it('charges the capped slabs in the order the capped players are picked (README example)', () => {
    const picks = [...CAPPED.slice(0, 3), UNCAPPED[0] as RealPlayer].map(pick);
    expect(checkRetentions('MEGA', picks, rules()).cost).toBe(1800 + 1400 + 1100 + 400);
  });

  it('allows 5 capped and 1 uncapped, or 4 capped and 2 uncapped', () => {
    const fiveOne = [...CAPPED.slice(0, 5), ...UNCAPPED.slice(0, 1)].map(pick);
    expect(checkRetentions('MEGA', fiveOne, rules())).toEqual({ errors: [], cost: 7500 + 400 });
    const fourTwo = [...CAPPED.slice(0, 4), ...UNCAPPED.slice(0, 2)].map(pick);
    expect(checkRetentions('MEGA', fourTwo, rules())).toEqual({ errors: [], cost: 6100 + 800 });
  });

  it('rejects a 7th retention, a 6th capped and a 3rd uncapped player', () => {
    expect(
      checkRetentions('MEGA', [...CAPPED.slice(0, 5), ...UNCAPPED.slice(0, 2)].map(pick), rules())
        .errors,
    ).toEqual(['TOO_MANY_RETENTIONS']);
    expect(checkRetentions('MEGA', CAPPED.slice(0, 6).map(pick), rules()).errors).toEqual([
      'TOO_MANY_CAPPED',
    ]);
    expect(checkRetentions('MEGA', UNCAPPED.slice(0, 3).map(pick), rules()).errors).toEqual([
      'TOO_MANY_UNCAPPED',
    ]);
  });

  it('ignores the last price at a mega auction', () => {
    const picks = CAPPED.slice(0, 2).map((p) => ({ ...pick(p), lastPrice: 30 }));
    expect(checkRetentions('MEGA', picks, rules()).cost).toBe(1800 + 1400);
  });

  it('holds the official 2025 retention prices in lakh', () => {
    expect(MEGA_CAPPED_PRICES).toEqual([1800, 1400, 1100, 1800, 1400]);
    expect(MEGA_UNCAPPED_PRICE).toBe(400);
  });
});

describe('rtmCards (mini auctions only; cards = 5 minus players retained)', () => {
  it('gives 2 cards to a franchise that keeps 3 (README example)', () => {
    expect(rtmCards('MINI', 3, rules())).toBe(2);
  });

  it('gives no cards at a mega auction or when rtm_in_mini is off', () => {
    expect(rtmCards('MEGA', 0, rules())).toBe(0);
    expect(rtmCards('MINI', 0, rules({ rtmInMini: false }))).toBe(0);
  });

  it('never goes below zero', () => {
    expect(rtmCards('MINI', 5, rules())).toBe(0);
  });
});

describe('properties over shuffled real players', () => {
  it('a mini retention is legal exactly when it keeps at most 5, and its cards fill the rest', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(REAL_PLAYERS as RealPlayer[], { minLength: 0, maxLength: 10 }),
        (players) => {
          const { errors, cost } = checkRetentions('MINI', players.map(pick), rules());
          expect(errors.length === 0).toBe(players.length <= 5);
          expect(cost).toBe(players.reduce((s, p) => s + p.basePrice, 0));
          if (errors.length === 0)
            expect(players.length + rtmCards('MINI', players.length, rules())).toBe(5);
        },
      ),
    );
  });

  it('a legal mega retention costs the first capped slabs plus ₹4 Cr per uncapped player', () => {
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
          const slabs = MEGA_CAPPED_PRICES.slice(0, capped.length).reduce((s, x) => s + x, 0);
          expect(checkRetentions('MEGA', picks.map(pick), rules())).toEqual({
            errors: [],
            cost: slabs + uncapped.length * MEGA_UNCAPPED_PRICE,
          });
        },
      ),
    );
  });
});

describe('retentionPrices: what each retained player costs (P2-02 reveal, P2-03 purse)', () => {
  it('mini: each at his last price', () => {
    const picks = REAL_PLAYERS.slice(0, 3).map(pick);
    expect(retentionPrices('MINI', picks)).toEqual(picks.map((p) => p.lastPrice));
  });

  it('mega: capped players take the slabs in pick order, uncapped ₹4 Cr', () => {
    const [c1, c2, c3] = CAPPED.map(pick) as [RetentionPick, RetentionPick, RetentionPick];
    const [u1] = UNCAPPED.map(pick) as [RetentionPick];
    expect(retentionPrices('MEGA', [c1, u1, c2, c3])).toEqual([
      1800,
      MEGA_UNCAPPED_PRICE,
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
          expect(MEGA_CAPPED_PRICES.length).toBe(5);
        },
      ),
    );
  });
});
