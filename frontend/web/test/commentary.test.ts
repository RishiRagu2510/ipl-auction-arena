// The auction commentator (owner decisions, 20 December 2026): key moments only, in English.
import type { PlayerSummary, ServerEvent } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { Commentator, spokenLakh } from '../src/auction/commentary';
import type { AuctionView } from '../src/auction/state';

const TEAMS: Record<number, string> = { 1: 'CSK', 3: 'MI', 8: 'PBKS' };
const rinku: PlayerSummary = {
  playerId: 19,
  name: 'Rinku Singh',
  role: 'BAT',
  country: 'India',
  isOverseas: false,
  isCapped: true,
  basePrice: 200,
  auctionSet: 1,
  setCode: 'BA1',
};
const ev = (type: string, payload: object) =>
  ({ v: 1, seq: 1, at: 0, type, payload }) as unknown as ServerEvent;
const view = (current: { franchiseId: number; amount: number } | null) =>
  ({ lot: { lotId: 'L1', player: rinku, current } }) as unknown as AuctionView;
const opened = ev('lot.opened', {
  lotId: 'L1',
  player: rinku,
  deadline: 0,
  arenaRecord: null,
  preload: [],
});
const bid = (franchiseId: number, amount: number) =>
  ev('bid.placed', { lotId: 'L1', franchiseId, amount, deadline: 0 });

describe('the commentator', () => {
  it('introduces the player, with the set the first time', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    const line = c.on(opened, null, view(null));
    expect(line?.text).toMatch(
      /^Set 1, capped batters 1\. .+: Rinku Singh, batter, base price ₹2 Cr\.$/,
    );
    expect(line?.speech).toContain('Base price 2 crore.');
    // The next player of the same set: no set line.
    const next = c.on(
      ev('lot.opened', {
        lotId: 'L2',
        player: { ...rinku, playerId: 20, name: 'Shubman Gill' },
        deadline: 0,
        arenaRecord: null,
        preload: [],
      }),
      null,
      null,
    );
    expect(next?.text).not.toContain('Set 1');
  });

  it('calls the first bid, a bidding war once, crore milestones; quiet otherwise', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    c.on(opened, null, null);
    expect(c.on(bid(1, 200), null, null)?.text).toBe('CSK open the bidding at ₹2 Cr.');
    expect(c.on(bid(3, 220), null, null)).toBeNull();
    expect(c.on(bid(1, 240), null, null)).toBeNull();
    expect(c.on(bid(3, 260), null, null)?.text).toMatch(/CSK.*MI|MI.*CSK/);
    expect(c.on(bid(1, 280), null, null)).toBeNull(); // the war is called once
    expect(c.on(bid(3, 500), null, null)?.text).toBe('₹5 Cr reached! MI lead at ₹5 Cr.');
    expect(c.on(bid(1, 525), null, null)).toBeNull();
    expect(c.on(bid(8, 1050), null, null)?.speech).toBe('10 crore! PBKS lead at 10.5 crore.');
  });

  it('going once with the leader and price, going twice; no bids yet', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    c.on(opened, null, null);
    expect(
      c.on(
        ev('lot.going', { lotId: 'L1', stage: 'ONCE' }),
        null,
        view({ franchiseId: 3, amount: 575 }),
      )?.text,
    ).toBe('Going once, at ₹5.75 Cr, to MI…');
    expect(
      c.on(
        ev('lot.going', { lotId: 'L1', stage: 'TWICE' }),
        null,
        view({ franchiseId: 3, amount: 575 }),
      )?.text,
    ).toBe('Going twice…');
    expect(c.on(ev('lot.going', { lotId: 'L1', stage: 'ONCE' }), null, view(null))?.text).toBe(
      'No bids yet for Rinku Singh…',
    );
  });

  it('sold, a big buy, right to match, unsold', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    const before = view({ franchiseId: 3, amount: 575 });
    const sold = (price: number, source = 'AUCTION') =>
      c.on(
        ev('lot.sold', { lotId: 'L1', playerId: 19, franchiseId: 3, price, source }),
        before,
        null,
      )?.text;
    expect(sold(575)).toBe('Sold! Rinku Singh to MI for ₹5.75 Cr.');
    expect(sold(900)).toBe('Sold! Rinku Singh to MI for ₹9 Cr. What a buy!');
    expect(sold(575, 'RTM')).toBe('Right to match! Rinku Singh goes to MI for ₹5.75 Cr.');
    expect(c.on(ev('lot.unsold', { lotId: 'L1', playerId: 19 }), before, null)?.text).toBe(
      'Rinku Singh goes unsold.',
    );
  });

  it('says amounts in words', () => {
    expect(spokenLakh(75)).toBe('75 lakh');
    expect(spokenLakh(200)).toBe('2 crore');
    expect(spokenLakh(575)).toBe('5.75 crore');
    expect(spokenLakh(1050)).toBe('10.5 crore');
  });
});
