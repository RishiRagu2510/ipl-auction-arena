// Trades in the trade window (owner decisions, 20 December 2026; docs/adr/0065): player for
// player, between two human owners; each player keeps his contract price, so purses move by the
// difference. Squads are real players (players.csv) at their real base prices.
import { describe, expect, it } from 'vitest';
import { botAcceptsTrade, checkTrade, type TradePlayer, tradeWorth } from '../src/index';
import { REAL_PLAYERS } from './real-players';

const all: TradePlayer[] = REAL_PLAYERS.map((p) => ({
  playerId: p.playerId,
  isOverseas: p.isOverseas,
  price: p.basePrice,
}));
const indian = all.filter((p) => !p.isOverseas);
const overseas = all.filter((p) => p.isOverseas);
const PURSE = 12_000;

describe('checkTrade', () => {
  const mi = { franchiseId: 1, squad: indian.slice(0, 18) };
  const csk = { franchiseId: 2, squad: indian.slice(18, 36) };

  it('a one-for-one swap: both squads stay legal, purses move by the price difference', () => {
    const give = mi.squad[0] as TradePlayer;
    const get = csk.squad[0] as TradePlayer;
    const r = checkTrade({
      from: mi,
      to: csk,
      give: [give.playerId],
      get: [get.playerId],
      seasonPurse: PURSE,
    });
    expect(r.errors).toEqual([]);
    const spent = (s: TradePlayer[]) => s.reduce((t, p) => t + p.price, 0);
    expect(r.from).toEqual({
      size: 18,
      overseas: 0,
      purse: PURSE - spent(mi.squad) + give.price - get.price,
    });
    expect(r.to.purse).toBe(PURSE - spent(csk.squad) - give.price + get.price);
    expect(r.from.purse + r.to.purse).toBe(2 * PURSE - spent(mi.squad) - spent(csk.squad));
  });

  it('two for one is fine while both squads stay within 18 to 25', () => {
    const big = { franchiseId: 1, squad: indian.slice(0, 20) };
    const r = checkTrade({
      from: big,
      to: csk,
      give: [indian[0]?.playerId as number, indian[1]?.playerId as number],
      get: [csk.squad[0]?.playerId as number],
      seasonPurse: PURSE,
    });
    expect(r.errors).toEqual([]);
    expect([r.from.size, r.to.size]).toEqual([19, 19]);
  });

  it('refuses a squad that would drop below 18 or rise above 25', () => {
    const r = checkTrade({
      from: mi,
      to: csk,
      give: [indian[0]?.playerId as number, indian[1]?.playerId as number],
      get: [csk.squad[0]?.playerId as number],
      seasonPurse: PURSE,
    });
    expect(r.errors).toEqual(['TRADE_SQUAD_SIZE']);
    const full = { franchiseId: 3, squad: indian.slice(40, 65) };
    expect(
      checkTrade({
        from: mi,
        to: full,
        give: [indian[0]?.playerId as number, indian[1]?.playerId as number],
        get: [indian[40]?.playerId as number],
        seasonPurse: PURSE,
      }).errors,
    ).toEqual(['TRADE_SQUAD_SIZE']);
  });

  it('a squad already short (it plays the season short) may swap but not shrink', () => {
    const short = { franchiseId: 4, squad: indian.slice(70, 85) }; // 15 players
    const one = (from: typeof short, give: number[], get: number[]) =>
      checkTrade({ from, to: csk, give, get, seasonPurse: PURSE }).errors;
    expect(
      one(short, [indian[70]?.playerId as number], [csk.squad[0]?.playerId as number]),
    ).toEqual([]);
    expect(
      one(
        short,
        [indian[70]?.playerId as number, indian[71]?.playerId as number],
        [csk.squad[0]?.playerId as number],
      ),
    ).toEqual(['TRADE_SQUAD_SIZE']);
  });

  it('refuses a ninth overseas player', () => {
    const os8 = { franchiseId: 5, squad: [...overseas.slice(0, 8), ...indian.slice(100, 110)] };
    const withOs = { franchiseId: 6, squad: [...overseas.slice(8, 10), ...indian.slice(110, 126)] };
    const r = checkTrade({
      from: os8,
      to: withOs,
      give: [indian[100]?.playerId as number],
      get: [overseas[8]?.playerId as number],
      seasonPurse: PURSE,
    });
    expect(r.errors).toEqual(['TOO_MANY_OVERSEAS']);
  });

  it('refuses a trade that would leave a purse below zero', () => {
    const cheap = all.find((p) => p.price === 30) as TradePlayer;
    const dear = [...all].sort((a, b) => b.price - a.price)[0] as TradePlayer;
    const a = {
      franchiseId: 1,
      squad: [cheap, ...indian.filter((p) => p !== cheap && p !== dear).slice(0, 17)],
    };
    const b = {
      franchiseId: 2,
      squad: [dear, ...indian.filter((p) => p !== cheap && p !== dear).slice(17, 34)],
    };
    const spentA = a.squad.reduce((t, p) => t + p.price, 0);
    // A purse that covers A's squad, but not once the dear player arrives for the cheap one.
    const purse = spentA + (dear.price - cheap.price) - 1;
    const r = checkTrade({
      from: a,
      to: b,
      give: [cheap.playerId],
      get: [dear.playerId],
      seasonPurse: purse,
    });
    expect(r.errors).toContain('PURSE_EXCEEDED');
    expect(r.from.purse).toBe(-1);
  });

  it('refuses empty sides, the same team, players not in the squad, and repeats', () => {
    const p = (s: { squad: TradePlayer[] }, i: number) => s.squad[i]?.playerId as number;
    const t = (give: number[], get: number[], to = csk) =>
      checkTrade({ from: mi, to, give, get, seasonPurse: PURSE }).errors;
    expect(t([], [p(csk, 0)])).toEqual(['TRADE_EMPTY']);
    expect(t([p(mi, 0)], [])).toEqual(['TRADE_EMPTY']);
    expect(t([p(mi, 0)], [p(mi, 1)], mi)).toEqual(['TRADE_SAME_TEAM']);
    expect(t([p(csk, 0)], [p(csk, 1)])).toEqual(['NOT_IN_SQUAD']);
    expect(t([p(mi, 0), p(mi, 0)], [p(csk, 0)])).toEqual(['DUPLICATE_PLAYER']);
  });

  it('refuses a trade after which a squad could not field 11 with at most 4 overseas', () => {
    // 7 Indians and 4 overseas: a legal XI. Swapping an Indian for an overseas player breaks it.
    const tiny = { franchiseId: 7, squad: [...indian.slice(200, 207), ...overseas.slice(20, 24)] };
    const r = checkTrade({
      from: tiny,
      to: csk,
      give: [indian[200]?.playerId as number],
      get: [csk.squad[0]?.playerId as number],
      seasonPurse: PURSE,
    });
    expect(r.errors).toEqual([]);
    const os = { franchiseId: 8, squad: [...overseas.slice(30, 32), ...indian.slice(220, 236)] };
    expect(
      checkTrade({
        from: tiny,
        to: os,
        give: [indian[200]?.playerId as number],
        get: [overseas[30]?.playerId as number],
        seasonPurse: PURSE,
      }).errors,
    ).toEqual(['CANNOT_FIELD_XI']);
  });
});

describe('botAcceptsTrade', () => {
  const roles = {
    BAT: { bat: 53, bowl: 13 },
    WK: { bat: 53, bowl: 13 },
    AR: { bat: 51, bowl: 40 },
    PACE: { bat: 34, bowl: 55 },
    SPIN: { bat: 34, bowl: 55 },
  };
  const batter = (basePrice: number, price: number, up = 0) => ({
    role: 'BAT' as const,
    basePrice,
    price,
    bat: 53 + up,
    bowl: 13,
  });

  it('takes an even or better swap, refuses a worse one', () => {
    expect(botAcceptsTrade([batter(200, 500)], [batter(200, 500)], roles)).toBe(true);
    expect(botAcceptsTrade([batter(200, 900)], [batter(200, 500)], roles)).toBe(true);
    expect(botAcceptsTrade([batter(30, 30)], [batter(200, 1500)], roles)).toBe(false);
  });
  it('a star is not bought with fillers, however many', () => {
    const fillers = Array.from({ length: 7 }, () => batter(200, 200));
    expect(botAcceptsTrade(fillers, [batter(200, 1000)], roles)).toBe(false);
  });
  it('a better rating in the league is worth more', () => {
    expect(tradeWorth(batter(200, 200, 10), roles)).toBeGreaterThan(
      tradeWorth(batter(200, 200), roles),
    );
  });
});
