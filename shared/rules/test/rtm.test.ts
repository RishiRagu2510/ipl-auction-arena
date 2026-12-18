// Right to match (README "Season details and edge cases"; owner decision 19 Dec 2026: the official
// IPL steps). The holder (the franchise that released the player) may match the winning bid; the
// winner then gets one final raise; the holder may match that too. Players are real records.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  AUCTION_DEFAULTS,
  checkSquad,
  finalRaiseRange,
  maxBid,
  nextBid,
  type RtmDecisions,
  type RtmHolder,
  type RtmSide,
  rtmCards,
  rtmMatchErrors,
  type SquadPlayer,
  seasonPurse,
  settleRtm,
} from '../src/index';
import { REAL_PLAYERS, type RealPlayer } from './real-players';

const HOME = REAL_PLAYERS.filter((p) => !p.isOverseas);
const OVERSEAS = REAL_PLAYERS.filter((p) => p.isOverseas);
const squadOf = (home: number, overseas: number, skip = 0): SquadPlayer[] => [
  ...HOME.slice(skip, skip + home),
  ...OVERSEAS.slice(skip, skip + overseas),
];
const player = (p: RealPlayer) => ({
  playerId: p.playerId,
  isOverseas: p.isOverseas,
  basePrice: p.basePrice,
});
const lotPlayer = player(HOME[HOME.length - 1] as RealPlayer);
const side = (purse: number, squad: SquadPlayer[]): RtmSide => ({ purse, squad });
const holder = (purse: number, squad: readonly SquadPlayer[], cardsLeft = 2): RtmHolder => ({
  purse,
  squad,
  cardsLeft,
});
const d = (claim: boolean, raise: number | null, match: boolean): RtmDecisions => ({
  claim,
  raise,
  match,
});

describe('rtmMatchErrors', () => {
  it('needs a card', () => {
    expect(rtmMatchErrors(holder(5000, squadOf(5, 0), 0), lotPlayer, 500)).toEqual([
      'NO_RTM_CARDS',
    ]);
  });
  it('applies the squad, overseas and maximum-bid rules to the matched price', () => {
    expect(rtmMatchErrors(holder(5000, squadOf(25, 0)), lotPlayer, 500)).toContain('SQUAD_FULL');
    const os = player(OVERSEAS[100] as RealPlayer);
    expect(rtmMatchErrors(holder(5000, squadOf(5, 8)), os, 500)).toContain('OVERSEAS_LIMIT');
    // 5 players: 12 more slots needed after this one, ₹3.6 Cr kept back.
    const cap = maxBid({ purse: 1000, squadSize: 5 });
    expect(cap).toBe(640);
    expect(rtmMatchErrors(holder(1000, squadOf(5, 0)), lotPlayer, cap)).toEqual([]);
    expect(rtmMatchErrors(holder(1000, squadOf(5, 0)), lotPlayer, cap + 5)).toEqual([
      'ABOVE_MAX_BID',
    ]);
  });
});

describe('finalRaiseRange', () => {
  it('runs from the next step above the price to the winner’s maximum bid', () => {
    expect(finalRaiseRange(side(3000, squadOf(10, 2)), lotPlayer, 500)).toEqual({
      min: 525,
      max: maxBid({ purse: 3000, squadSize: 12 }),
    });
  });
  it('is null when the winner cannot pay even one step more', () => {
    const cap = maxBid({ purse: 1000, squadSize: 5 });
    expect(finalRaiseRange(side(1000, squadOf(5, 0)), lotPlayer, cap)).toBeNull();
  });
});

describe('settleRtm: the steps', () => {
  const w = side(6000, squadOf(12, 3));
  const h = holder(6000, squadOf(12, 3, 20));
  const lot = { player: lotPlayer, price: 500, winner: w, holder: h };

  it('holder passes: the winner buys at his bid, no card used', () => {
    expect(settleRtm(lot, d(false, null, false))).toEqual({
      to: 'WINNER',
      price: 500,
      cardUsed: false,
      offered: true,
    });
  });
  it('holder claims and the winner does not raise: the holder buys at the bid with a card', () => {
    expect(settleRtm(lot, d(true, null, false))).toEqual({
      to: 'HOLDER',
      price: 500,
      cardUsed: true,
      offered: true,
    });
  });
  it('winner raises, holder matches: the holder buys at the raise with a card', () => {
    expect(settleRtm(lot, d(true, 800, true))).toEqual({
      to: 'HOLDER',
      price: 800,
      cardUsed: true,
      offered: true,
    });
  });
  it('winner raises, holder declines: the winner buys at his raise and the card is kept', () => {
    expect(settleRtm(lot, d(true, 800, false))).toEqual({
      to: 'WINNER',
      price: 800,
      cardUsed: false,
      offered: true,
    });
  });
  it('a raise the holder cannot afford goes to the winner whatever the holder wanted', () => {
    const poor = { ...lot, holder: holder(1000, squadOf(12, 3, 20)) };
    // 15 players: 2 slots still needed after this one, so ₹9.4 Cr is the most it may pay.
    expect(maxBid({ purse: 1000, squadSize: 15 })).toBe(940);
    expect(settleRtm(poor, d(true, 960, true))).toEqual({
      to: 'WINNER',
      price: 960,
      cardUsed: false,
      offered: true,
    });
  });
  it('no offer when the holder has no card or cannot pay the bid', () => {
    expect(settleRtm({ ...lot, holder: holder(6000, h.squad, 0) }, d(true, null, true))).toEqual({
      to: 'WINNER',
      price: 500,
      cardUsed: false,
      offered: false,
    });
    expect(settleRtm({ ...lot, holder: holder(400, h.squad) }, d(true, null, true)).offered).toBe(
      false,
    );
  });
  it('a raise outside the range is refused', () => {
    expect(() => settleRtm(lot, d(true, 510, true))).toThrow(RangeError);
    expect(() => settleRtm(lot, d(true, 999_999, true))).toThrow(RangeError);
  });
});

describe('RTM properties (ROADMAP P2-04 done-when)', () => {
  const LIMITS = AUCTION_DEFAULTS;
  // A mini season between two franchises. Each starts from a legal real squad with its retentions
  // already paid; real released players come up one by one with a random winning bid, random
  // decisions and a random raise inside the allowed range.
  const arb = fc.record({
    retainedA: fc.integer({ min: 0, max: 5 }),
    retainedB: fc.integer({ min: 0, max: 5 }),
    startA: fc.integer({ min: 0, max: 20 }),
    startB: fc.integer({ min: 0, max: 20 }),
    spentA: fc.integer({ min: 0, max: 10000 }),
    spentB: fc.integer({ min: 0, max: 10000 }),
    lots: fc.array(
      fc.record({
        player: fc.constantFrom(...REAL_PLAYERS.slice(300)),
        winnerIsA: fc.boolean(),
        bidPct: fc.integer({ min: 0, max: 100 }),
        claim: fc.boolean(),
        raises: fc.boolean(),
        raisePct: fc.integer({ min: 0, max: 100 }),
        match: fc.boolean(),
      }),
      { minLength: 1, maxLength: 40 },
    ),
  });

  it('cards never exceed the allowance and RTM never breaks squad or purse limits', () => {
    fc.assert(
      fc.property(arb, (a) => {
        const purse = seasonPurse(2);
        const mk = (retained: number, start: number, spent: number, skip: number) => ({
          purse: Math.max(0, purse - spent),
          squad: squadOf(Math.max(0, start - Math.min(start, 6)), Math.min(start, 6), skip),
          allowance: rtmCards('MINI', retained, {
            miniMaxRetentions: 5,
            hasPriorSquads: true,
            rtmInMini: true,
            purse,
          }),
          used: 0,
        });
        // Only legal starting points: the purse keeps ₹30L for every slot still needed.
        const fr = [
          mk(a.retainedA, a.startA, a.spentA, 0),
          mk(a.retainedB, a.startB, a.spentB, 30),
        ];
        for (const f of fr)
          f.purse = Math.max(
            f.purse,
            LIMITS.minBasePrice * Math.max(0, LIMITS.minSquad - f.squad.length),
          );
        const taken = new Set(fr.flatMap((f) => f.squad.map((p) => p.playerId)));
        for (const l of a.lots) {
          if (taken.has(l.player.playerId)) continue;
          const p = player(l.player);
          const [w, h] = (l.winnerIsA ? [fr[0], fr[1]] : [fr[1], fr[0]]) as [
            (typeof fr)[0],
            (typeof fr)[0],
          ];
          // The winning bid is one the auction would accept from the winner.
          const cap = maxBid({ purse: w.purse, squadSize: w.squad.length });
          if (cap < p.basePrice || w.squad.length >= LIMITS.maxSquad) continue;
          if (p.isOverseas && w.squad.filter((x) => x.isOverseas).length >= LIMITS.maxOverseas)
            continue;
          const price = p.basePrice + Math.floor(((cap - p.basePrice) * l.bidPct) / 100);
          const range = finalRaiseRange(w, p, price);
          const raise =
            l.raises && range
              ? range.min + Math.floor(((range.max - range.min) * l.raisePct) / 100)
              : null;
          const out = settleRtm(
            { player: p, price, winner: w, holder: { ...h, cardsLeft: h.allowance - h.used } },
            { claim: l.claim, raise, match: l.match },
          );
          const buyer = out.to === 'WINNER' ? w : h;
          if (out.cardUsed) {
            expect(out.to).toBe('HOLDER');
            h.used++;
          }
          expect(out.price).toBeGreaterThanOrEqual(price);
          expect(out.price).toBeLessThanOrEqual(
            maxBid({ purse: buyer.purse, squadSize: buyer.squad.length }),
          );
          buyer.purse -= out.price;
          buyer.squad = [...buyer.squad, p];
          taken.add(p.playerId);
        }
        for (const f of fr) {
          expect(f.used).toBeLessThanOrEqual(f.allowance);
          expect(f.purse).toBeGreaterThanOrEqual(0);
          // Enough left to reach 18 at the minimum base price.
          expect(f.purse).toBeGreaterThanOrEqual(
            LIMITS.minBasePrice * Math.max(0, LIMITS.minSquad - f.squad.length),
          );
          expect(checkSquad(f.squad).filter((e) => e !== 'SQUAD_TOO_SMALL')).toEqual([]);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('the price only ever goes up, and the holder never gets a player without a card', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REAL_PLAYERS),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 100 }),
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 100 }),
        (rp, cards, bidPct, claim, match, raisePct) => {
          const p = player(rp);
          const w = side(8000, squadOf(10, 2));
          const h = holder(8000, squadOf(10, 2, 40), cards);
          const cap = maxBid({ purse: 8000, squadSize: 12 });
          const price = p.basePrice + Math.floor(((cap - p.basePrice) * bidPct) / 100);
          const range = finalRaiseRange(w, p, price);
          const raise = range
            ? range.min + Math.floor(((range.max - range.min) * raisePct) / 100)
            : null;
          const out = settleRtm(
            { player: p, price, winner: w, holder: h },
            { claim, raise, match },
          );
          expect(out.price).toBeGreaterThanOrEqual(price);
          if (out.to === 'HOLDER') expect(cards).toBeGreaterThan(0);
          expect(out.cardUsed).toBe(out.to === 'HOLDER');
          if (raise !== null && claim && out.offered) expect(out.price).toBe(raise);
          expect(nextBid(price)).toBeGreaterThan(price);
        },
      ),
    );
  });
});
