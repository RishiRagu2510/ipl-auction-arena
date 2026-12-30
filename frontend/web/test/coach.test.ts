// The squad coach's price to stop at (auction/coach.tsx): amounts in lakh.

import { positionOf } from '@arena/rules';
import { describe, expect, it } from 'vitest';
import { positionLine, suggestedMax, verdict } from '../src/auction/coach';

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

describe('where he would play in my side', () => {
  const bat = (n: number) => positionOf('BAT', Array(n).fill('BAT'));
  it('says the place and how many are open', () => {
    expect(positionLine('Asha', bat(3))).toBe(
      'Asha would bat 1 to 4 (top order). You have 3 of 4: 1 place still open.',
    );
  });
  it('tells the bidder when the position is filled', () => {
    expect(positionLine('Asha', bat(4))).toBe(
      'Asha would bat 1 to 4 (top order), but that position is filled: 4 of 4. Buy him only as a reserve.',
    );
    expect(positionLine('Asha', bat(6))).toContain('You do not need him');
    expect(positionLine('Asha', positionOf('WK', []))).toContain('would bat 5 (keeper)');
  });
});
