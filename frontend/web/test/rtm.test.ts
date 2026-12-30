// The room's view of right to match (docs/adr/0079): the steps as events arrive, and what
// each franchise may do at each step. Real players from data/input/players.csv.
import { readFileSync } from 'node:fs';
import type { PlayerSummary, ServerEvent } from '@arena/contracts';
import { maxBid, nextBid } from '@arena/rules';
import { describe, expect, it } from 'vitest';
import { croreText, lakhFromCrore } from '../src/auction/crore';
import { bidOption } from '../src/auction/panel';
import { rtmOption } from '../src/auction/rtm-option';
import { type AuctionView, apply, fromSnapshot } from '../src/auction/state';

const rows = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n');
const head = (rows[0] as string).split(',');
const real = (n: number): PlayerSummary => {
  const c = (rows[n] as string).split(',');
  const v = (k: string) => c[head.indexOf(k)] as string;
  return {
    playerId: Number(v('player_id')),
    name: v('player_name'),
    role: v('role') as PlayerSummary['role'],
    country: v('country'),
    isOverseas: v('is_overseas') === 'Y',
    isCapped: v('is_capped') === 'Y',
    basePrice: Number(v('base_price_lakh')),
    auctionSet: Number(v('auction_set')),
    setCode: v('set_code'),
  };
};
const ev = (seq: number, type: string, payload: object) =>
  ({ v: 1, seq, at: 1797600000000, type, payload }) as ServerEvent;
const LOT = '6f1c2b0a-8e4d-4c3b-9a21-5d7e8f901234';
const HOLDER = 2;
const WINNER = 3;
const franchises = Array.from({ length: 10 }, (_, i) => ({
  franchiseId: i + 1,
  purse: 12500,
  squadSize: 10,
  overseas: 2,
  isBot: false,
  rtmCards: i + 1 === HOLDER ? 2 : 0,
}));
const player = real(5);

function offered(): AuctionView {
  let v = fromSnapshot(10, { leagueId: LOT, seasonNo: 2, phase: 'AUCTION', franchises, lot: null });
  v = apply(
    v,
    ev(11, 'lot.opened', {
      lotId: LOT,
      player,
      deadline: 1797600010000,
      arenaRecord: null,
      preload: [],
    }),
  );
  v = apply(
    v,
    ev(12, 'bid.placed', { lotId: LOT, franchiseId: WINNER, amount: 300, deadline: 1797600020000 }),
  );
  return apply(
    v,
    ev(13, 'rtm.offered', {
      lotId: LOT,
      playerId: player.playerId,
      franchiseId: HOLDER,
      winnerId: WINNER,
      price: 300,
      deadline: 1797600030000,
    }),
  );
}

describe('the RTM steps in the view', () => {
  it('offer, claim, raise, decision, sale', () => {
    let v = offered();
    expect(v.lot?.rtm).toEqual({ step: 'OFFER', holderId: HOLDER, winnerId: WINNER, price: 300 });
    expect(v.lot?.deadline).toBe(1797600030000);
    v = apply(v, ev(14, 'rtm.claimed', { lotId: LOT, amount: 450, deadline: 1797600040000 }));
    expect(v.lot?.rtm).toEqual({ step: 'RAISE', holderId: HOLDER, winnerId: WINNER, price: 450 });
    expect(v.lot?.current).toEqual({ franchiseId: WINNER, amount: 300 }); // still the winning bid
    const paid = apply(
      v,
      ev(15, 'rtm.raised', {
        lotId: LOT,
        franchiseId: WINNER,
        amount: 475,
        deadline: 1797600041000,
      }),
    );
    expect(paid.lot?.current).toEqual({ franchiseId: WINNER, amount: 475 });
    v = apply(v, ev(16, 'rtm.decided', { lotId: LOT, used: true }));
    expect(v.lot?.rtm).toBeNull();
    v = apply(
      v,
      ev(17, 'lot.sold', {
        lotId: LOT,
        playerId: player.playerId,
        franchiseId: HOLDER,
        price: 450,
        source: 'RTM',
      }),
    );
    const h = v.franchises.find((f) => f.franchiseId === HOLDER);
    expect(h).toMatchObject({ purse: 12050, squadSize: 11, rtmCards: 1 });
    expect(v.last).toMatchObject({ franchiseId: HOLDER, price: 450, rtm: true });
  });

  it('a room.state taken during the steps shows the step', () => {
    const v = fromSnapshot(20, {
      leagueId: LOT,
      seasonNo: 2,
      phase: 'AUCTION',
      franchises,
      lot: {
        lotId: LOT,
        player,
        current: { franchiseId: WINNER, amount: 300 },
        deadline: 1797600030000,
        rtm: { step: 'RAISE', holderId: HOLDER, winnerId: WINNER, price: 300 },
        arenaRecord: null,
      },
    });
    expect(v.lot?.rtm?.step).toBe('RAISE');
  });
});

describe('who may do what', () => {
  it('bidding is over for everyone during the steps', () => {
    expect(bidOption(offered(), 4, true).reason).toBe('Bidding is over: right to match');
  });
  it('the holder names a price, the winner answers it, others watch', () => {
    const v = offered();
    const max = maxBid({ purse: 12500, squadSize: 10 });
    expect(rtmOption(v, HOLDER)).toEqual({ act: 'NAME', price: 300, min: 300, max });
    expect(rtmOption(v, WINNER)).toEqual({ act: 'WAIT', price: 300 });
    expect(rtmOption(v, 7)).toMatchObject({ act: 'WAIT' });
    const named = apply(
      v,
      ev(14, 'rtm.claimed', { lotId: LOT, amount: 450, deadline: 1797600040000 }),
    );
    expect(rtmOption(named, WINNER)).toEqual({ act: 'ANSWER', price: 450, min: nextBid(450), max });
    expect(rtmOption(named, HOLDER)).toEqual({ act: 'WAIT', price: 450 });
    expect(rtmOption(named, null)).toMatchObject({ act: 'WAIT' });
  });
  it('a bot-run franchise does not act from the screen', () => {
    const v = offered();
    const bot = {
      ...v,
      franchises: v.franchises.map((f) => (f.franchiseId === HOLDER ? { ...f, isBot: true } : f)),
    };
    expect(rtmOption(bot, HOLDER)).toMatchObject({ act: 'WAIT' });
  });
});

describe('a price typed in crore', () => {
  it('is whole lakh, or not a price', () => {
    expect(['13', '13.5', '13.05', '0.75', ' 2. '].map(lakhFromCrore)).toEqual([
      1300, 1350, 1305, 75, 200,
    ]);
    expect(['', 'x', '13.555', '-1', '1e3'].map(lakhFromCrore)).toEqual(Array(5).fill(null));
    for (const n of [30, 75, 200, 1305, 1350, 12000]) expect(lakhFromCrore(croreText(n))).toBe(n);
  });
});
