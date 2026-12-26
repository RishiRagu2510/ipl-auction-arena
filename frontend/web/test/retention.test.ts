// The retention screen's sums (P2-03): the same rules as the server (checkRetentions,
// retentionPrices, rtmCards), so the screen never offers a choice the server would refuse.
// Real players from data/input/players.csv.
import { readFileSync } from 'node:fs';
import type { RetentionView } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { moveUp, summarize, toggle } from '../src/season/retention';

const rows = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n');
const head = (rows[0] as string).split(',');
const real = rows.slice(1, 40).map((l) => {
  const c = l.split(',');
  const v = (k: string) => c[head.indexOf(k)] as string;
  return {
    playerId: Number(v('player_id')),
    name: v('player_name'),
    role: v('role') as 'BAT',
    isOverseas: v('is_overseas') === 'Y',
    isCapped: v('is_capped') === 'Y',
    lastPrice: Number(v('base_price_lakh')),
  };
});
const view = (over: Partial<RetentionView> = {}): RetentionView => ({
  seasonNo: 2,
  kind: 'MINI',
  status: 'OPEN',
  deadline: 1797600600000,
  maxRetentions: 6,
  rtmInMini: true,
  purse: 12500,
  submitted: 0,
  squad: real.slice(0, 18),
  mine: null,
  revealed: null,
  ...over,
});

describe('summarize', () => {
  const capped = real.filter((p) => p.isCapped).slice(0, 7);
  const squad = [...capped, ...real.filter((p) => !p.isCapped)];
  const first = (n: number) => capped.slice(0, n).map((p) => p.playerId);

  it('mini: the fixed prices in pick order, the purse left and the RTM cards', () => {
    expect(summarize(view({ squad }), first(3))).toMatchObject({
      prices: [1800, 1400, 1100],
      cost: 4300,
      purseLeft: 12500 - 4300,
      rtmCards: 3,
      errors: [],
      canSubmit: true,
    });
  });

  it("refuses too many picks and a cost over the purse, with the server's codes", () => {
    expect(summarize(view({ squad }), first(6)).errors).toEqual(['TOO_MANY_CAPPED']);
    expect(summarize(view({ squad, maxRetentions: 2 }), first(3)).errors).toEqual([
      'TOO_MANY_RETENTIONS',
    ]);
    expect(summarize(view({ squad, purse: 100 }), first(3)).errors).toContain('PURSE_EXCEEDED');
    expect(summarize(view({ squad }), first(6)).canSubmit).toBe(false);
  });

  it('mega: nobody is kept, no RTM cards', () => {
    const mega = view({ squad, kind: 'MEGA', maxRetentions: 0 });
    expect(summarize(mega, [])).toMatchObject({ cost: 0, rtmCards: 0, canSubmit: true });
    expect(summarize(mega, first(1)).errors).toEqual(['TOO_MANY_RETENTIONS']);
  });

  it('keeping nobody is a valid choice', () => {
    expect(summarize(view(), [])).toMatchObject({ cost: 0, rtmCards: 6, canSubmit: true });
  });
});

describe('choosing', () => {
  it('toggle adds at the end or removes; moveUp reorders (the price order)', () => {
    expect(toggle([1, 2], 3)).toEqual([1, 2, 3]);
    expect(toggle([1, 2, 3], 2)).toEqual([1, 3]);
    expect(moveUp([1, 2, 3], 3)).toEqual([1, 3, 2]);
    expect(moveUp([1, 2, 3], 1)).toEqual([1, 2, 3]);
  });
});
