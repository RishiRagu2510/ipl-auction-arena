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
  maxRetentions: 5,
  rtmInMini: true,
  purse: 12500,
  submitted: 0,
  squad: real.slice(0, 18),
  mine: null,
  revealed: null,
  ...over,
});
const ids = (n: number, from = 0) => real.slice(from, from + n).map((p) => p.playerId);

describe('summarize', () => {
  it('mini: last prices, the purse left and the RTM cards', () => {
    const s = summarize(view(), ids(3));
    const cost = real.slice(0, 3).reduce((a, p) => a + p.lastPrice, 0);
    expect(s).toMatchObject({
      cost,
      purseLeft: 12500 - cost,
      rtmCards: 2,
      errors: [],
      canSubmit: true,
    });
    expect(s.prices).toEqual(real.slice(0, 3).map((p) => p.lastPrice));
  });

  it("refuses a 6th pick and a cost over the purse, with the server's codes", () => {
    expect(summarize(view(), ids(6)).errors).toContain('TOO_MANY_RETENTIONS');
    expect(summarize(view({ purse: 100 }), ids(3)).errors).toContain('PURSE_EXCEEDED');
    expect(summarize(view(), ids(6)).canSubmit).toBe(false);
  });

  it('mega: slabs in pick order, no RTM cards', () => {
    const capped = real
      .slice(0, 18)
      .filter((p) => p.isCapped)
      .map((p) => p.playerId);
    const s = summarize(view({ kind: 'MEGA', maxRetentions: 6 }), capped.slice(0, 3));
    expect([s.prices, s.cost, s.rtmCards]).toEqual([[1800, 1400, 1100], 4300, 0]);
  });

  it('keeping nobody is a valid choice', () => {
    expect(summarize(view(), [])).toMatchObject({ cost: 0, rtmCards: 5, canSubmit: true });
  });
});

describe('choosing', () => {
  it('toggle adds at the end or removes; moveUp reorders (mega slab order)', () => {
    expect(toggle([1, 2], 3)).toEqual([1, 2, 3]);
    expect(toggle([1, 2, 3], 2)).toEqual([1, 3]);
    expect(moveUp([1, 2, 3], 3)).toEqual([1, 3, 2]);
    expect(moveUp([1, 2, 3], 1)).toEqual([1, 2, 3]);
  });
});
