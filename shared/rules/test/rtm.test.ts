// Right to match (README "Season details and edge cases"; owner decision 30 Dec 2026, docs/adr/0079):
// the holder (the franchise that released the player) names a price, the winning bid or more; the winner
// pays more, once, or the holder has him. Players are real records.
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
const d = (named: number | null, answer: number | null): RtmDecisions => ({ named, answer });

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

  const holderHas = (price: number) => ({ to: 'HOLDER', price, cardUsed: true, offered: true });
  const winnerHas = (price: number) => ({ to: 'WINNER', price, cardUsed: false, offered: true });

  it('holder passes: the winner buys at his bid, no card used', () => {
    expect(settleRtm(lot, d(null, null))).toEqual(winnerHas(500));
  });
  it('holder names a price and the winner lets him go: the holder buys at it with a card', () => {
    expect(settleRtm(lot, d(500, null))).toEqual(holderHas(500));
    expect(settleRtm(lot, d(813, null))).toEqual(holderHas(813));
  });
  it('the winner pays more, once: he has the player at that and the card is kept', () => {
    expect(settleRtm(lot, d(800, nextBid(800)))).toEqual(winnerHas(nextBid(800)));
  });
  it('a winner who cannot pay a step more is not asked', () => {
    const poor = { ...lot, winner: side(1000, squadOf(12, 3)) };
    // 15 players: 2 slots still needed after this one, so ₹9.4 Cr is the most he may pay.
    expect(maxBid({ purse: 1000, squadSize: 15 })).toBe(940);
    expect(settleRtm(poor, d(930, 940))).toEqual(holderHas(930));
  });
  it('no offer when the holder has no card or cannot pay the bid', () => {
    expect(settleRtm({ ...lot, holder: holder(6000, h.squad, 0) }, d(500, null))).toEqual({
      to: 'WINNER',
      price: 500,
      cardUsed: false,
      offered: false,
    });
    expect(settleRtm({ ...lot, holder: holder(400, h.squad) }, d(500, null)).offered).toBe(false);
  });
  it('refuses a price under the bid or over what either side may pay, and an answer under a step', () => {
    expect(() => settleRtm(lot, d(495, null))).toThrow(RangeError);
    expect(() => settleRtm(lot, d(999_999, null))).toThrow(RangeError);
    expect(() => settleRtm(lot, d(800, 805))).toThrow(RangeError);
    expect(() => settleRtm(lot, d(800, 999_999))).toThrow(RangeError);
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
        namedPct: fc.integer({ min: 0, max: 100 }),
        raises: fc.boolean(),
        raisePct: fc.integer({ min: 0, max: 100 }),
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
          const reach = maxBid({ purse: h.purse, squadSize: h.squad.length });
          const named =
            l.claim && reach >= price
              ? price + Math.floor(((reach - price) * l.namedPct) / 100)
              : null;
          const range = named === null ? null : finalRaiseRange(w, p, named);
          const answer =
            l.raises && range
              ? range.min + Math.floor(((range.max - range.min) * l.raisePct) / 100)
              : null;
          const out = settleRtm(
            { player: p, price, winner: w, holder: { ...h, cardsLeft: h.allowance - h.used } },
            { named, answer },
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
        fc.integer({ min: 0, max: 100 }),
        fc.boolean(),
        (rp, cards, bidPct, namedPct, pays) => {
          const p = player(rp);
          const w = side(8000, squadOf(10, 2));
          const h = holder(8000, squadOf(10, 2, 40), cards);
          const cap = maxBid({ purse: 8000, squadSize: 12 });
          const price = p.basePrice + Math.floor(((cap - p.basePrice) * bidPct) / 100);
          const named = price + Math.floor(((cap - price) * namedPct) / 100);
          const range = finalRaiseRange(w, p, named);
          const answer = pays && range ? range.min : null;
          const out = settleRtm({ player: p, price, winner: w, holder: h }, { named, answer });
          expect(out.price).toBeGreaterThanOrEqual(price);
          if (out.to === 'HOLDER') expect(cards).toBeGreaterThan(0);
          expect(out.cardUsed).toBe(out.to === 'HOLDER');
          if (out.offered) expect(out.price).toBe(answer ?? named);
          expect(nextBid(price)).toBeGreaterThan(price);
        },
      ),
    );
  });
});
