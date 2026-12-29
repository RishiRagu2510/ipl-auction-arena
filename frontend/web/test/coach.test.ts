// The squad coach's price to stop at (auction/coach.tsx): amounts in lakh.
import { describe, expect, it } from 'vitest';
import { suggestedMax, verdict } from '../src/auction/coach';

describe('the price to stop at', () => {
  it('is one and a half even shares of what is safe to spend', () => {
    // ₹130 Cr and nobody yet: 17 places after this one keep ₹30 L each, so 12,490 is safe.
    expect(suggestedMax({ purse: 13000, squadSize: 0 }, 200)).toBe(1050);
  });
  it('is never under the base price, nor over what is safe', () => {
    expect(suggestedMax({ purse: 1000, squadSize: 5 }, 200)).toBe(200);
    expect(suggestedMax({ purse: 400, squadSize: 5 }, 200)).toBe(40);
    expect(suggestedMax({ purse: 100, squadSize: 5 }, 30)).toBe(0);
  });
});

describe('the word on the badge', () => {
  it('follows the AI and the price', () => {
    const buy = { call: 'BUY', stopAt: 400 } as const;
    expect([verdict(buy, 400)[0], verdict(buy, 420)[0]]).toEqual(['Go for him', 'Stop here']);
    expect(verdict({ call: 'MAYBE', stopAt: 300 }, 200)[0]).toBe('Only at a good price');
    expect(verdict({ call: 'SKIP', stopAt: null }, 200)[0]).toBe('Leave him');
  });
});
