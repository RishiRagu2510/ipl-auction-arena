// The league settings form (P3-01; docs/adr/0037): what it sends and what it refuses, before the
// server checks again.
import type { LeagueSettings } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { formOf, nextKinds, settingsPatch } from '../src/league/settings';

const DEFAULTS: LeagueSettings = {
  megaEvery: 3,
  bidTimerSeconds: 10,
  lotGapSeconds: 3,
  acceleratedRound: true,
  miniMaxRetentions: 5,
  rtmInMini: true,
  retentionMinutes: 10,
  retentionDefault: 'AUTO_TOP',
  purseBase: 12000,
  purseGrowth: 500,
  groupMeetings: 1,
};

describe('settingsPatch', () => {
  it('sends only what changed; purses are typed in crore and sent in lakh', () => {
    const f = {
      ...formOf(DEFAULTS),
      megaEvery: '4',
      purseGrowth: '7.5',
      rtmInMini: false,
      groupMeetings: '2',
    };
    expect(settingsPatch(DEFAULTS, f)).toEqual({
      patch: { megaEvery: 4, purseGrowth: 750, rtmInMini: false, groupMeetings: 2 },
      errors: [],
    });
    expect(formOf(DEFAULTS).purseBase).toBe('120');
  });
  it('nothing changed: nothing to send', () => {
    expect(settingsPatch(DEFAULTS, formOf(DEFAULTS))).toEqual({ patch: {}, errors: [] });
  });
  it('names every value out of range, and sends nothing then', () => {
    const f = {
      ...formOf(DEFAULTS),
      megaEvery: '11',
      bidTimerSeconds: '4',
      purseBase: '120.333',
      retentionMinutes: 'ten',
    };
    const r = settingsPatch(DEFAULTS, f);
    expect(r.patch).toEqual({});
    expect(r.errors).toEqual([
      'Mega auction every: 2 to 10 seasons.',
      'Bid timer: 5 to 60 seconds.',
      'Retention window: 1 to 10080 minutes.',
      'Season 1 purse: ₹10 Cr to ₹500 Cr, in steps of ₹1 L.',
    ]);
  });
});

describe('nextKinds', () => {
  it('shows the coming seasons with the cycle as set', () => {
    expect(nextKinds(1, 3, 4)).toEqual([
      { seasonNo: 2, kind: 'MINI' },
      { seasonNo: 3, kind: 'MINI' },
      { seasonNo: 4, kind: 'MEGA' },
      { seasonNo: 5, kind: 'MINI' },
    ]);
    expect(nextKinds(4, 2, 2).map((s) => s.kind)).toEqual(['MEGA', 'MINI']);
  });
});
