// What "Share on WhatsApp" sends, and quick reactions on screen (docs/adr/0071).
import type { HandView, PlayerOfMatch, SeasonTable, ServerEvent } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { addReaction, type Floating, SHOW_MS } from '../src/chat/reaction-state';
import { chaseLine, outcomeLine } from '../src/season/hand-view';
import { myQuick } from '../src/season/quick-view';
import { awardsShare, matchShare, scorecardShare, whatsappLink } from '../src/season/share';

const name = (id: number) => `Team ${id}`;
const SITE = 'https://example.test';
const inn = (franchiseId: number, runs: number, wickets: number, legalBalls: number) => ({
  franchiseId,
  runs,
  wickets,
  legalBalls,
});
const best: PlayerOfMatch = {
  playerId: 32,
  name: 'Player A',
  franchiseId: 1,
  batted: true,
  runs: 40,
  balls: 12,
  out: true,
  ballsBowled: 15,
  runsConceded: 34,
  wickets: 3,
};

describe('how a match ended', () => {
  const end = (...innings: ReturnType<typeof inn>[]) =>
    outcomeLine({ innings } as unknown as HandView, name);
  it('by runs, by wickets, or tied', () => {
    expect(end(inn(1, 138, 10, 61), inn(2, 69, 10, 33))).toBe('Team 1 won by 69 runs');
    expect(end(inn(1, 138, 10, 61), inn(2, 139, 9, 33))).toBe('Team 2 won by 1 wicket');
    expect(end(inn(1, 138, 10, 61), inn(2, 138, 9, 120))).toBe('Match tied (Super Over)');
    expect(end(inn(1, 138, 10, 61))).toBe('Match complete');
  });
});

describe('sharing', () => {
  it('a match: both scores, the result, the player of the match and the site', () => {
    const v = {
      innings: [inn(1, 138, 10, 61), inn(2, 69, 10, 33)],
      playerOfMatch: best,
    } as unknown as HandView;
    expect(matchShare(v, name, SITE)).toBe(
      [
        '🏏 Auction Arena',
        'Team 1 138/10 (10.1)',
        'Team 2 69/10 (5.3)',
        'Team 1 won by 69 runs',
        '⭐ Player of the match: Player A (Team 1), 40 (12) and 3/34',
        SITE,
      ].join('\n'),
    );
  });
  it('an old scorecard without a player of the match', () => {
    expect(scorecardShare('A beat B', undefined, name, SITE)).toBe(
      `🏏 Auction Arena\nA beat B\n${SITE}`,
    );
  });
  it('a season: every award, a shared one twice, and "1 six" not "1 sixes"', () => {
    const award = (
      a: SeasonTable['awards'][number]['award'],
      franchiseId: number,
      player: string | null,
      value: number | null,
    ) => ({ award: a, franchiseId, playerId: player ? 1 : null, name: player, value });
    const text = awardsShare(
      {
        seasonNo: 2,
        awards: [
          award('CHAMPION', 1, null, null),
          award('ORANGE_CAP', 2, 'Player A', 310),
          award('MOST_SIXES', 2, 'Player A', 1),
          award('MOST_SIXES', 3, 'Player B', 1),
        ],
      },
      name,
      SITE,
    );
    expect(text.split('\n')).toEqual([
      '🏏 Auction Arena: season 2',
      '🏆 Champion: Team 1',
      'Orange Cap: Player A (Team 2), 310 runs',
      'Most Sixes: Player A (Team 2), 1 six',
      'Most Sixes: Player B (Team 3), 1 six',
      SITE,
    ]);
  });
  it('the link keeps line breaks, & and emoji', () => {
    const url = new URL(whatsappLink('🏏 A & B\nsecond'));
    expect(url.origin + url.pathname).toBe('https://wa.me/');
    expect(url.searchParams.get('text')).toBe('🏏 A & B\nsecond');
  });
});

describe('quick reactions', () => {
  const ev = (seq: number, type = 'reaction') =>
    ({
      v: 1,
      seq,
      at: 1797600000000,
      type,
      payload: { franchiseId: 6, reaction: 'FIRE' },
    }) as ServerEvent;
  it('shows a fresh one once; an old one, replayed after a drop, is left out', () => {
    const one = addReaction([], ev(5), 100);
    expect(one).toEqual([{ seq: 5, franchiseId: 6, reaction: 'FIRE' }]);
    expect(addReaction(one, ev(5), 100)).toBe(one);
    expect(addReaction(one, ev(6), SHOW_MS + 1)).toBe(one);
    expect(addReaction(one, ev(7, 'auction.paused'), 0)).toBe(one);
  });
  it('keeps the newest six', () => {
    let list: Floating[] = [];
    for (let i = 1; i <= 9; i++) list = addReaction(list, ev(i), 0);
    expect(list.map((x) => x.seq)).toEqual([4, 5, 6, 7, 8, 9]);
  });
});

describe('quick matches', () => {
  const q = (
    host: number,
    guest: number,
    status: 'INVITED' | 'PLAYING' | 'DONE',
    createdAt = 1,
  ) => ({
    host,
    guest,
    status,
    createdAt,
  });
  it('mine: one under way before one that is over, then the latest; never another pair’s', () => {
    expect(myQuick([q(1, 2, 'PLAYING')], 3)).toBeNull();
    expect(myQuick([q(1, 2, 'DONE', 9), q(3, 1, 'INVITED', 5)], 1)?.host).toBe(3);
    expect(myQuick([q(1, 2, 'DONE', 1), q(2, 1, 'DONE', 2)], 1)?.host).toBe(2);
    expect(myQuick([q(1, 2, 'PLAYING')], null)).toBeNull();
  });
  it('the shared text says it was a quick match; the chase counts 5 overs', () => {
    const v = {
      status: 'PLAYING',
      overs: 5,
      innings: [inn(1, 60, 2, 30), inn(2, 40, 3, 24)],
    } as unknown as HandView;
    expect(matchShare(v, name, SITE)).toMatch(/^🏏 Auction Arena: quick match, 5 overs\n/);
    expect(chaseLine(v, name)).toBe('Team 2 need 21 runs from 6 balls');
  });
});
