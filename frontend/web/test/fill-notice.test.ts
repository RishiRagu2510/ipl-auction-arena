// The room's notice after the squads are completed (decision D1, 20 Dec 2026).
import { describe, expect, it } from 'vitest';
import { fillNotice } from '../src/auction/fill-notice';

const name = (id: number) => ['', 'CSK', 'MI'][id] ?? `Team ${id}`;

describe('fillNotice', () => {
  it('counts the places filled', () => {
    expect(fillNotice(1, undefined, name)).toBe('1 place filled from unsold players.');
    expect(fillNotice(12, undefined, name)).toBe('12 places filled from unsold players.');
  });
  it('names each squad that starts the season short', () => {
    expect(
      fillNotice(
        3,
        [
          { franchiseId: 1, missing: 1 },
          { franchiseId: 2, missing: 5 },
        ],
        name,
      ),
    ).toBe(
      '3 places filled from unsold players. CSK start the season 1 player short and can fill up at the next auction. MI start the season 5 players short and can fill up at the next auction.',
    );
    expect(fillNotice(0, [{ franchiseId: 2, missing: 2 }], name)).toBe(
      'MI start the season 2 players short and can fill up at the next auction.',
    );
  });
});
