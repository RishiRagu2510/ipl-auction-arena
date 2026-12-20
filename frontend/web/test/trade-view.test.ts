// The Trades card's logic (docs/adr/0065): the preview runs the shared trade rules on the squads
// the server sent. Real players from players.csv at their real base prices.
import { readFileSync } from 'node:fs';
import type { TradeOffer, TradesView } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { previewTrade, sortOffers, TRADE_PROBLEMS } from '../src/season/trade-view';

const rows = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => {
    const c = l.split(',');
    return {
      playerId: Number(c[0]),
      name: c[1] as string,
      role: c[5] as 'BAT',
      isOverseas: c[3] === 'Y',
      price: Number(c[12]),
    };
  });
const home = rows.filter((p) => !p.isOverseas);
const squad = (f: number, players: typeof rows) => ({
  franchiseId: f,
  purse: 12_000 - players.reduce((s, p) => s + p.price, 0),
  players,
});
const view = {
  seasonPurse: 12_000,
  squads: [squad(1, home.slice(0, 18)), squad(2, home.slice(18, 36))],
} satisfies Pick<TradesView, 'seasonPurse' | 'squads'>;

describe('previewTrade', () => {
  it('shows both purses and sizes after a swap', () => {
    const a = home[0] as (typeof rows)[number];
    const b = home[18] as (typeof rows)[number];
    const p = previewTrade(view, 1, 2, [a.playerId], [b.playerId]);
    expect(p.problems).toEqual([]);
    expect(p.myPurse).toBe((view.squads[0]?.purse as number) + a.price - b.price);
    expect(p.theirPurse).toBe((view.squads[1]?.purse as number) - a.price + b.price);
    expect([p.mySize, p.theirSize]).toEqual([18, 18]);
  });
  it('says in plain words what is wrong', () => {
    expect(previewTrade(view, 1, 2, [], []).problems).toEqual([TRADE_PROBLEMS.TRADE_EMPTY]);
    expect(
      previewTrade(
        view,
        1,
        2,
        [home[0]?.playerId as number, home[1]?.playerId as number],
        [home[18]?.playerId as number],
      ).problems,
    ).toEqual([TRADE_PROBLEMS.TRADE_SQUAD_SIZE]);
  });
});

describe('sortOffers', () => {
  const t = (over: Partial<TradeOffer>): TradeOffer => ({
    tradeId: '0b9e2f4a-3c55-4d1e-9a77-2f6f6b1c0d11',
    from: 1,
    to: 2,
    give: [],
    take: [],
    status: 'PENDING',
    createdAt: 0,
    decidedAt: null,
    ...over,
  });
  it('splits offers to answer, offers waiting, and completed trades', () => {
    const forMe = t({ from: 2, to: 1 });
    const fromMe = t({});
    const done = t({ status: 'ACCEPTED', from: 3, to: 4 });
    const gone = t({ status: 'VOID' });
    expect(sortOffers([forMe, fromMe, done, gone], 1)).toEqual({
      forMe: [forMe],
      fromMe: [fromMe],
      done: [done],
    });
  });
});
