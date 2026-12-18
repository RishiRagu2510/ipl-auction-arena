// Squad rules (README "Auction"): 18 to 25 players, at most 8 overseas, base price at least ₹30L.
// Every player here is a real record from players.csv (owner decision, 17 Dec 2026).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  canAddPlayer,
  checkBasePrice,
  checkBid,
  checkSquad,
  maxBid,
  nextBid,
  seasonPurse,
} from '../src/index';
import { byName, REAL_PLAYERS, type RealPlayer } from './real-players';

const INDIAN = REAL_PLAYERS.filter((p) => !p.isOverseas);
const OVERSEAS = REAL_PLAYERS.filter((p) => p.isOverseas);

describe('the real pool', () => {
  it('is the 463 players of the updated official list, all at ₹30L or more', () => {
    expect(REAL_PLAYERS).toHaveLength(463);
    expect(OVERSEAS).toHaveLength(132);
    expect(REAL_PLAYERS.every((p) => Number.isInteger(p.basePrice) && p.basePrice >= 30)).toBe(
      true,
    );
  });
});

describe('checkSquad', () => {
  it('accepts 18 to 25 players with at most 8 overseas', () => {
    expect(checkSquad([...INDIAN.slice(0, 10), ...OVERSEAS.slice(0, 8)])).toEqual([]);
    expect(checkSquad([...INDIAN.slice(0, 17), ...OVERSEAS.slice(0, 8)])).toEqual([]);
  });

  it('refuses a squad below 18 or above 25', () => {
    expect(checkSquad(INDIAN.slice(0, 17))).toEqual(['SQUAD_TOO_SMALL']);
    expect(checkSquad(INDIAN.slice(0, 26))).toEqual(['SQUAD_TOO_LARGE']);
  });

  it('refuses a 9th overseas player', () => {
    expect(checkSquad([...INDIAN.slice(0, 10), ...OVERSEAS.slice(0, 9)])).toEqual([
      'TOO_MANY_OVERSEAS',
    ]);
  });

  it('refuses the same player twice', () => {
    const squad = INDIAN.slice(0, 18);
    expect(checkSquad([...squad, byName(squad[0]?.name ?? '')])).toEqual(['DUPLICATE_PLAYER']);
  });

  it('accepts every shuffled legal squad of real players', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(INDIAN as RealPlayer[], { minLength: 10, maxLength: 17 }),
        fc.shuffledSubarray(OVERSEAS as RealPlayer[], { minLength: 0, maxLength: 8 }),
        (indian, overseas) => {
          const squad = [...indian, ...overseas];
          fc.pre(squad.length >= 18 && squad.length <= 25);
          expect(checkSquad(squad)).toEqual([]);
        },
      ),
    );
  });

  it('refuses every squad of real players with 9 or more overseas', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(INDIAN as RealPlayer[], { minLength: 9, maxLength: 16 }),
        fc.shuffledSubarray(OVERSEAS as RealPlayer[], { minLength: 9, maxLength: 16 }),
        (indian, overseas) => {
          expect(checkSquad([...indian, ...overseas])).toContain('TOO_MANY_OVERSEAS');
        },
      ),
    );
  });
});

describe('canAddPlayer', () => {
  it('allows a player into a squad with room', () => {
    expect(canAddPlayer(INDIAN.slice(0, 5), byName('Shimron Hetmyer'))).toEqual([]);
  });

  it('refuses a 26th player, a 9th overseas player and a player already in the squad', () => {
    expect(canAddPlayer(INDIAN.slice(0, 25), INDIAN[25] as RealPlayer)).toEqual(['SQUAD_FULL']);
    expect(canAddPlayer(OVERSEAS.slice(0, 8), OVERSEAS[8] as RealPlayer)).toEqual([
      'OVERSEAS_LIMIT',
    ]);
    expect(canAddPlayer(INDIAN.slice(0, 3), INDIAN[0] as RealPlayer)).toEqual(['DUPLICATE_PLAYER']);
  });
});

describe('checkBasePrice (README: minimum base price ₹30L)', () => {
  it('accepts every real base price and refuses one below ₹30L', () => {
    for (const p of REAL_PLAYERS) expect(checkBasePrice(p.basePrice)).toEqual([]);
    expect(checkBasePrice(25)).toEqual(['BASE_PRICE_TOO_LOW']);
  });
});

describe('checkBid', () => {
  const nair = byName('Karun Nair'); // ₹75L base, Indian

  it('accepts a bid between the base price and maxBid', () => {
    expect(checkBid({ purse: 12000, squad: [], player: nair, amount: 75 })).toEqual([]);
  });

  it('refuses a bid below the base price or above maxBid', () => {
    expect(checkBid({ purse: 12000, squad: [], player: nair, amount: 70 })).toEqual([
      'BELOW_BASE_PRICE',
    ]);
    const cap = maxBid({ purse: 12000, squadSize: 0 });
    expect(checkBid({ purse: 12000, squad: [], player: nair, amount: cap + 25 })).toEqual([
      'ABOVE_MAX_BID',
    ]);
  });

  it('passes on the squad errors', () => {
    expect(
      checkBid({
        purse: 12000,
        squad: OVERSEAS.slice(0, 8),
        player: OVERSEAS[8] as RealPlayer,
        amount: 200,
      }),
    ).toEqual(['OVERSEAS_LIMIT']);
  });
});

/** The highest price reachable from `base` by at most `steps` bids that stays within `cap`. */
function reachablePrice(base: number, steps: number, cap: number): number {
  let price = base;
  for (let k = 0; k < steps; k++) {
    const next = nextBid(price);
    if (next > cap) break;
    price = next;
  }
  return price;
}

describe('maxBid guarantees a squad can be completed (ROADMAP P0-02 "done when")', () => {
  it('a franchise that always bids within maxBid can always still complete 18 players', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(REAL_PLAYERS as RealPlayer[], { minLength: 1, maxLength: 80 }),
        // Raise a few times, or keep raising as far as maxBid allows.
        fc.array(fc.oneof(fc.nat({ max: 60 }), fc.constant(100_000)), {
          minLength: 80,
          maxLength: 80,
        }),
        fc.constantFrom(1, 2, 3, 4),
        (lots, raises, seasonNo) => {
          let purse = seasonPurse(seasonNo);
          const squad: RealPlayer[] = [];
          lots.forEach((player, i) => {
            if (canAddPlayer(squad, player).length > 0) return;
            const cap = maxBid({ purse, squadSize: squad.length });
            if (cap < player.basePrice) return;
            const price = reachablePrice(player.basePrice, raises[i] ?? 0, cap);
            expect(checkBid({ purse, squad, player, amount: price })).toEqual([]);
            purse -= price;
            squad.push(player);
            // The reserve for the slots still needed is always intact.
            expect(purse).toBeGreaterThanOrEqual(30 * Math.max(0, 18 - squad.length));
          });
          // Complete the squad at base price from real ₹30L players not yet bought.
          for (const player of REAL_PLAYERS) {
            if (squad.length >= 18) break;
            if (player.basePrice !== 30 || canAddPlayer(squad, player).length > 0) continue;
            purse -= player.basePrice;
            squad.push(player);
          }
          expect(purse).toBeGreaterThanOrEqual(0);
          expect(checkSquad(squad)).toEqual([]);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('a franchise that bids exactly its maxBid every time can still complete 18 players', () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(REAL_PLAYERS as RealPlayer[], { minLength: 1, maxLength: 25 }),
        fc.constantFrom(1, 2, 3, 4),
        (lots, seasonNo) => {
          let purse = seasonPurse(seasonNo);
          const squad: RealPlayer[] = [];
          for (const player of lots) {
            if (canAddPlayer(squad, player).length > 0) continue;
            const cap = maxBid({ purse, squadSize: squad.length });
            if (cap < player.basePrice) continue;
            expect(checkBid({ purse, squad, player, amount: cap })).toEqual([]);
            purse -= cap;
            squad.push(player);
            expect(purse).toBeGreaterThanOrEqual(30 * Math.max(0, 18 - squad.length));
          }
          for (const player of REAL_PLAYERS) {
            if (squad.length >= 18) break;
            if (player.basePrice !== 30 || canAddPlayer(squad, player).length > 0) continue;
            purse -= player.basePrice;
            squad.push(player);
          }
          expect(purse).toBeGreaterThanOrEqual(0);
          expect(checkSquad(squad)).toEqual([]);
        },
      ),
      { numRuns: 500 },
    );
  });
});
