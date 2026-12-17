// Real refusals from @arena/rules are valid contract error codes (ROADMAP P1-01).
import { ErrorCode } from '@arena/contracts';
import { checkBasePrice, checkBid, checkRetentions, checkSquad } from '@arena/rules';
import { describe, expect, it } from 'vitest';
import { loadData } from '../src/data';

const { players } = loadData();

describe('rules refusals are contract error codes', () => {
  it('for squads, bids, base prices and retentions built from real players', () => {
    const overseas = players.filter((p) => p.isOverseas);
    const codes = [
      ...checkSquad(players.slice(0, 5)),
      ...checkSquad(overseas.slice(0, 26)),
      ...checkBid({
        purse: 100,
        squad: overseas.slice(0, 25),
        player: overseas[25] as (typeof players)[number],
        amount: 20,
      }),
      ...checkBasePrice(25),
      ...checkRetentions(
        'MINI',
        players
          .slice(0, 7)
          .map((p) => ({ playerId: p.playerId, capped: p.isCapped, lastPrice: p.basePrice })),
        { miniMaxRetentions: 5, hasPriorSquads: false, rtmInMini: true, purse: 10 },
      ).errors,
    ];
    expect(codes.length).toBeGreaterThan(5);
    for (const c of codes) expect([c, ErrorCode.safeParse(c).success]).toEqual([c, true]);
  });
});
