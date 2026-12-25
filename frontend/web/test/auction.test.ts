// The auction screen's logic (P1-12): events applied to the view, set names, and the Bid button's
// amount and reasons. Real players from data/input/players.csv.
import { readFileSync } from 'node:fs';
import type { PlayerSummary, ServerEvent } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { bidOption } from '../src/auction/panel';
import { type AuctionView, apply, fromSnapshot, setName, skipOptions } from '../src/auction/state';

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
const LOT2 = '7a1c2b0a-8e4d-4c3b-9a21-5d7e8f901234';
const franchises = Array.from({ length: 10 }, (_, i) => ({
  franchiseId: i + 1,
  purse: 12000,
  squadSize: 0,
  overseas: 0,
  isBot: i !== 3,
}));
const start = (): AuctionView =>
  fromSnapshot(10, { leagueId: LOT, seasonNo: 1, phase: 'AUCTION', franchises, lot: null });

describe('the auction view', () => {
  it('follows a lot from opening to sale, with the price seq bids must name', () => {
    const p = real(1);
    let v = apply(
      start(),
      ev(11, 'lot.opened', {
        lotId: LOT,
        player: p,
        deadline: 1797600010000,
        arenaRecord: null,
        preload: [],
      }),
    );
    expect(v.lot).toMatchObject({ lotId: LOT, current: null, priceSeq: 11, stage: 'OPEN' });
    expect(v.newSet).toEqual({ auctionSet: p.auctionSet, setCode: p.setCode });
    v = apply(
      v,
      ev(12, 'bid.placed', {
        lotId: LOT,
        franchiseId: 4,
        amount: p.basePrice,
        deadline: 1797600020000,
      }),
    );
    expect(v.lot).toMatchObject({
      current: { franchiseId: 4, amount: p.basePrice },
      priceSeq: 12,
      deadline: 1797600020000,
    });
    v = apply(v, ev(13, 'lot.going', { lotId: LOT, stage: 'TWICE' }));
    expect(v.lot?.stage).toBe('TWICE');
    v = apply(
      v,
      ev(14, 'lot.sold', {
        lotId: LOT,
        playerId: p.playerId,
        franchiseId: 4,
        price: p.basePrice,
        source: 'AUCTION',
      }),
    );
    expect(v.lot).toBeNull();
    expect(v.last).toEqual({
      playerId: p.playerId,
      name: p.name,
      franchiseId: 4,
      price: p.basePrice,
    });
    expect(v.franchises[3]).toMatchObject({
      purse: 12000 - p.basePrice,
      squadSize: 1,
      overseas: p.isOverseas ? 1 : 0,
    });
  });

  it('shows a set banner only when the set changes; pause, resume and finish', () => {
    const a = real(1);
    const sameSet = rows
      .slice(2)
      .map((_, i) => real(i + 2))
      .find((x) => x.auctionSet === a.auctionSet) as PlayerSummary;
    const nextSet = rows
      .slice(2)
      .map((_, i) => real(i + 2))
      .find((x) => x.auctionSet !== a.auctionSet) as PlayerSummary;
    let v = apply(
      start(),
      ev(11, 'lot.opened', { lotId: LOT, player: a, deadline: 1, arenaRecord: null, preload: [] }),
    );
    v = apply(v, ev(12, 'lot.unsold', { lotId: LOT, playerId: a.playerId }));
    v = apply(
      v,
      ev(13, 'lot.opened', {
        lotId: LOT2,
        player: sameSet,
        deadline: 1,
        arenaRecord: null,
        preload: [],
      }),
    );
    expect(v.newSet).toBeNull();
    v = apply(v, ev(14, 'lot.unsold', { lotId: LOT2, playerId: sameSet.playerId }));
    v = apply(
      v,
      ev(15, 'lot.opened', {
        lotId: LOT,
        player: nextSet,
        deadline: 1797600010000,
        arenaRecord: null,
        preload: [],
      }),
    );
    expect(v.newSet?.auctionSet).toBe(nextSet.auctionSet);
    v = apply(v, ev(16, 'auction.paused', {}));
    expect(v.paused).toBe(true);
    v = apply(v, ev(17, 'auction.resumed', { deadline: 1797600099000 }));
    expect([v.paused, v.lot?.deadline]).toEqual([false, 1797600099000]);
    v = apply(v, ev(18, 'auction.finished', { seasonNo: 1 }));
    expect([v.finished, v.lot]).toEqual([true, null]);
  });

  it('a new season (P2-01) starts a fresh view with its purses; squads carry over', () => {
    let v = apply(
      start(),
      ev(11, 'lot.opened', {
        lotId: LOT,
        player: real(1),
        deadline: 1,
        arenaRecord: null,
        preload: [],
      }),
    );
    v = apply(v, ev(12, 'auction.finished', { seasonNo: 1 }));
    v = apply(v, ev(13, 'season.phase', { seasonNo: 1, phase: 'ARCHIVED' }));
    expect([v.seasonNo, v.phase, v.finished]).toEqual([1, 'ARCHIVED', true]);
    const next = franchises.map((f) => ({ ...f, purse: 12500, squadSize: 18 }));
    v = apply(v, ev(14, 'season.phase', { seasonNo: 2, phase: 'RETENTION', franchises: next }));
    expect(v).toMatchObject({
      seasonNo: 2,
      phase: 'RETENTION',
      finished: false,
      lot: null,
      last: null,
    });
    expect(v.franchises.every((f) => f.purse === 12500 && f.squadSize === 18)).toBe(true);
  });

  it('names the sets from the data file', () => {
    expect(['BA1', 'UAL7', 'WK1', 'UFA2', 'SP1', 'X9'].map(setName)).toEqual([
      'Capped batters 1',
      'Uncapped all-rounders 7',
      'Capped wicketkeepers 1',
      'Uncapped fast bowlers 2',
      'Capped spinners 1',
      'X9',
    ]);
  });
});

describe('the Bid button', () => {
  const p = real(1);
  const opened = apply(
    start(),
    ev(11, 'lot.opened', { lotId: LOT, player: p, deadline: 1, arenaRecord: null, preload: [] }),
  );
  it('offers the base price first, then the next step; says why it is off', () => {
    expect(bidOption(opened, 4, true)).toEqual({ amount: p.basePrice, reason: null });
    const led = apply(
      opened,
      ev(12, 'bid.placed', { lotId: LOT, franchiseId: 4, amount: p.basePrice, deadline: 2 }),
    );
    expect(bidOption(led, 4, true).reason).toBe('You have the highest bid');
    const other = apply(
      opened,
      ev(12, 'bid.placed', { lotId: LOT, franchiseId: 2, amount: 95, deadline: 2 }),
    );
    expect(bidOption(other, 4, true)).toEqual({ amount: 100, reason: null }); // ₹95 L + ₹5 L
    expect(bidOption(opened, 4, false).reason).toBe('Reconnecting…');
    expect(bidOption({ ...opened, paused: true }, 4, true).reason).toBe('The auction is paused');
    expect(bidOption(opened, 2, true).reason).toBe('You take over from the next player'); // 2 is a bot franchise
    expect(bidOption(opened, null, true).reason).toBe('You are watching');
    const full = {
      ...opened,
      franchises: opened.franchises.map((f) => (f.franchiseId === 4 ? { ...f, squadSize: 25 } : f)),
    };
    expect(bidOption(full, 4, true).reason).toBe('Your squad is full (25)');
    const poor = {
      ...opened,
      franchises: opened.franchises.map((f) =>
        f.franchiseId === 4 ? { ...f, purse: 30 * 17 + p.basePrice - 5 } : f,
      ),
    };
    expect(bidOption(poor, 4, true).reason).toBe('Above your maximum bid'); // keeps ₹30 L for 17 more places
  });
});

describe('skipping (docs/adr/0064)', () => {
  const opened = apply(
    start(),
    ev(11, 'lot.opened', {
      lotId: LOT,
      player: real(1),
      deadline: 1797600010000,
      arenaRecord: null,
      preload: [],
    }),
  );

  it('offers the creator both skips with a player on the block, and only Skip to tournament between players', () => {
    expect(skipOptions(opened, true)).toEqual({ set: true, tournament: true });
    expect(skipOptions(start(), true)).toEqual({ set: false, tournament: true });
  });

  it('offers nothing to other owners, while paused or after the auction; no Skip set in the unsold round', () => {
    expect(skipOptions(opened, false)).toEqual({ set: false, tournament: false });
    expect(skipOptions({ ...opened, paused: true }, true)).toEqual({
      set: false,
      tournament: false,
    });
    expect(skipOptions({ ...opened, finished: true }, true)).toEqual({
      set: false,
      tournament: false,
    });
    const unsoldRound = apply(opened, ev(12, 'auction.accelerated', { lots: 40 }));
    expect(skipOptions(unsoldRound, true)).toEqual({ set: false, tournament: true });
  });

  it('a skip event leaves the view as it is: the next lot.opened or auction.finished moves it on', () => {
    const between = apply(opened, ev(12, 'lot.unsold', { lotId: LOT, playerId: real(1).playerId }));
    expect(apply(between, ev(13, 'auction.skipped', { mode: 'set', lots: 7 }))).toEqual(between);
  });
});

describe('entering the room after the auction ended', () => {
  it('shows that it is over, not "next player coming up"', () => {
    const state = { leagueId: LOT, seasonNo: 1, phase: 'AUCTION' as const, franchises, lot: null };
    expect(fromSnapshot(10, { ...state, finished: true }).finished).toBe(true);
    expect(fromSnapshot(10, state).finished).toBe(false);
  });
});
