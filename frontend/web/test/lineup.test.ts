// The lineup screen's state (P4-03): placing, ordering, the rules' checks in plain words, and the
// result lines. Real players from players.csv.
import { readFileSync } from 'node:fs';
import type { MatchSummary } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  ballKind,
  check,
  type Draft,
  draftOf,
  economy,
  move,
  place,
  resultDays,
  resultLine,
  type Squad,
  scoreText,
  sideNotes,
  strikeRate,
  swapIn,
  xiReport,
} from '../src/season/lineup';

const squad: Squad = readFileSync(
  new URL('../../../data/input/players.csv', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => l.split(','))
  .filter((c) => c[3] === 'N')
  .slice(0, 14)
  .map((c) => ({
    playerId: Number(c[0]),
    name: c[1] as string,
    role: 'BAT' as const,
    isOverseas: false,
  }));
const ids = squad.map((p) => p.playerId);

describe('the lineup draft', () => {
  it('builds a lineup by placing players; captain and keeper must stay in the XI', () => {
    let d: Draft = draftOf(null);
    for (const id of ids.slice(0, 11)) d = place(d, id, 'XI');
    d = place(d, ids[11] as number, 'SUB');
    expect(check(squad, d).problems).toEqual([
      'Choose a captain from the XI.',
      'Choose a wicketkeeper from the XI.',
    ]);
    d = { ...d, captainId: ids[0] as number, keeperId: ids[1] as number };
    const ok = check(squad, d);
    expect(ok.problems).toEqual([]);
    expect(ok.lineup).toEqual({
      battingOrder: ids.slice(0, 11),
      substitutes: [ids[11]],
      captainId: ids[0],
      keeperId: ids[1],
    });
    // Benching the captain clears the choice.
    d = place(d, ids[0] as number, 'SUB');
    expect(d.captainId).toBeNull();
    expect(check(squad, d).problems).toContain('Pick exactly 11 players for the XI.');
  });
  it('swaps a player into a full XI, in the same place; the other takes his old one', () => {
    const d: Draft = {
      xi: ids.slice(0, 11),
      subs: [ids[11] as number],
      captainId: ids[2] as number,
      keeperId: ids[1] as number,
    };
    const fromSub = swapIn(d, ids[11] as number, ids[2] as number);
    expect(fromSub.xi[2]).toBe(ids[11]);
    expect(fromSub.xi).toHaveLength(11);
    expect(fromSub.subs).toEqual([ids[2]]);
    expect([fromSub.captainId, fromSub.keeperId]).toEqual([null, ids[1]]);
    // From outside the lineup: the other leaves it.
    const fromOut = swapIn(d, ids[12] as number, ids[0] as number);
    expect([fromOut.xi[0], fromOut.subs]).toEqual([ids[12], [ids[11]]]);
    // Not for someone in the XI already, or in place of someone who is not.
    expect(swapIn(d, ids[0] as number, ids[1] as number)).toBe(d);
    expect(swapIn(d, ids[12] as number, ids[13] as number)).toBe(d);
  });
  it('says how balanced the XI is', () => {
    const roles = ['BAT', 'BAT', 'BAT', 'BAT', 'AR', 'WK', 'AR', 'PACE', 'PACE', 'SPIN'] as const;
    const mixed: Squad = squad.map((p, i) => ({ ...p, role: roles[i] ?? 'SPIN' }));
    const d = { ...draftOf(null), xi: ids.slice(0, 11) };
    expect(xiReport(mixed, d)).toEqual({
      score: 100,
      batting: 10,
      bowling: 10,
      overseas: 0,
      keepers: 1,
      gaps: [],
    });
    // Without the keeper: he is suggested.
    const gaps = xiReport(mixed, place(d, ids[5] as number, 'OUT')).gaps;
    expect(gaps).toEqual([`No specialist keeper: consider ${squad[5]?.name}`]);
    // Eleven batters: nobody to bowl.
    expect(xiReport(squad, d).gaps).toContain('5 more bowling options');
  });
  it('moves batters up and down, not past the ends', () => {
    const d = draftOf({
      battingOrder: ids.slice(0, 11),
      substitutes: [],
      captainId: ids[0] as number,
      keeperId: ids[0] as number,
    });
    expect(move(d, ids[1] as number, -1).xi.slice(0, 2)).toEqual([ids[1], ids[0]]);
    expect(move(d, ids[0] as number, -1)).toBe(d);
    expect(move(d, ids[10] as number, 1)).toBe(d);
  });
});

describe('result lines', () => {
  const m: MatchSummary = {
    matchNo: 1,
    matchday: 1,
    stage: 'LEAGUE',
    table: 'A',
    home: 1,
    away: 2,
    battedFirst: 2,
    homeScore: { runs: 171, wickets: 4, balls: 116 },
    awayScore: { runs: 170, wickets: 9, balls: 120 },
    winner: 1,
    byRuns: null,
    byWickets: 6,
    superOver: false,
    homeLineup: 'OWNER',
    awayLineup: 'AI',
    homeCovered: false,
    awayCovered: true,
  };
  const name = (id: number) => `Team ${id}`;
  it('writes a score as a scoreboard does', () => {
    expect(scoreText({ runs: 249, wickets: 10, balls: 79 })).toEqual({
      runs: '249',
      detail: 'all out, 13.1 overs',
    });
    expect(scoreText({ runs: 175, wickets: 6, balls: 120 })).toEqual({
      runs: '175/6',
      detail: '20 overs',
    });
  });
  it('works out strike rate and economy, and none before a ball', () => {
    expect([strikeRate(127, 56), strikeRate(0, 0)]).toEqual(['226.8', '–']);
    expect([economy(38, 24), economy(9, 7)]).toEqual(['9.5', '7.7']);
  });
  it('knows each kind of ball', () => {
    expect(['W', '6', '4', '0', '1wd', '4nb', '2lb', '3'].map(ballKind)).toEqual([
      'WICKET',
      'SIX',
      'FOUR',
      'DOT',
      'EXTRA',
      'EXTRA',
      'EXTRA',
      'RUNS',
    ]);
  });
  it('lists the matchdays newest first, playoffs by name', () => {
    const days = resultDays([
      m,
      { ...m, matchNo: 5, matchday: 2 },
      { ...m, matchNo: 21, matchday: 6, stage: 'Q1', table: null },
      { ...m, matchNo: 22, matchday: 6, stage: 'ELIM', table: null },
    ]);
    expect(days.map((d) => d.short)).toEqual(['Qualifier 1 and Eliminator', 'Day 2', 'Day 1']);
    expect(days[1]?.title).toBe('Matchday 2');
  });
  it('names the winner, both scores and the margin', () => {
    expect(resultLine(m, name)).toBe('Team 1 171/4 (19.2) beat Team 2 170/9 (20) by 6 wickets');
    expect(resultLine({ ...m, winner: 2, byWickets: null, byRuns: 1 }, name)).toBe(
      'Team 2 170/9 (20) beat Team 1 171/4 (19.2) by 1 run',
    );
    expect(resultLine({ ...m, byWickets: null, superOver: true }, name)).toMatch(
      /in the Super Over$/,
    );
  });
  it('notes AI lineups and cover only for owners', () => {
    expect(sideNotes(m, 'away', true)).toEqual(['AI lineup', 'AI cover']);
    expect(sideNotes(m, 'away', false)).toEqual([]);
    expect(sideNotes(m, 'home', true)).toEqual([]);
  });
});
