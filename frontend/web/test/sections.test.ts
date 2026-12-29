import { describe, expect, it } from 'vitest';
import { sectionTabs } from '../src/season/sections';

const labels = (phase: string, lot = false) => sectionTabs(phase, lot).map((t) => t.label);

describe('the room’s tabs (docs/adr/0076)', () => {
  it('has a tab for each part of the season, the phase’s own first', () => {
    const all = ['Results', 'Predictions', 'Table', 'Stats', 'Quick match', 'Chat'];
    expect(labels('LEAGUE_STAGE')).toEqual(['Matches', ...all]);
    expect(labels('PLAYOFFS')).toEqual(['Matches', ...all]);
    expect(labels('ARCHIVED')).toEqual(['Awards', 'Best XI', ...all.slice(1)]);
    expect(labels('TRADES')).toEqual(['Trades', 'Quick match', 'Chat']);
    expect(labels('RETENTION')).toEqual(['Retention', 'Quick match', 'Chat']);
  });
  it('has none before or during an auction', () => {
    expect(labels('SETUP')).toEqual([]);
    expect(labels('AUCTION')).toEqual([]);
    expect(labels('TRADES', true)).toEqual([]);
    expect(sectionTabs(undefined, false)).toEqual([]);
  });
});
