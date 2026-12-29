// The lineup screen's state (P4-03; docs/adr/0043): who is in the XI (in batting order), who is a
// substitute, the captain and the keeper; checked with the rules package's own checks, so the
// screen and the server agree. The server still decides.
import type { Lineup, MatchesView, MatchSummary } from '@arena/contracts';
import { type LineupError, lineupErrors, MAX_SUBSTITUTES, XI_SIZE } from '@arena/rules';

export type Squad = NonNullable<MatchesView['me']>['squad'];
export interface Draft {
  xi: number[];
  subs: number[];
  captainId: number | null;
  keeperId: number | null;
}

export const draftOf = (l: Lineup | null | undefined): Draft =>
  l
    ? {
        xi: [...l.battingOrder],
        subs: [...l.substitutes],
        captainId: l.captainId,
        keeperId: l.keeperId,
      }
    : { xi: [], subs: [], captainId: null, keeperId: null };

/** Moves a player to the XI (at the end of the order), the substitutes, or out. */
export function place(d: Draft, playerId: number, where: 'XI' | 'SUB' | 'OUT'): Draft {
  const xi = d.xi.filter((id) => id !== playerId);
  const subs = d.subs.filter((id) => id !== playerId);
  if (where === 'XI') xi.push(playerId);
  if (where === 'SUB') subs.push(playerId);
  return {
    xi,
    subs,
    captainId: xi.includes(d.captainId ?? -1) ? d.captainId : null,
    keeperId: xi.includes(d.keeperId ?? -1) ? d.keeperId : null,
  };
}

/** Swaps a batter with the one above (-1) or below (+1). */
export function move(d: Draft, playerId: number, by: -1 | 1): Draft {
  const i = d.xi.indexOf(playerId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= d.xi.length) return d;
  const xi = [...d.xi];
  [xi[i], xi[j]] = [xi[j] as number, xi[i] as number];
  return { ...d, xi };
}

export const WORDS: Record<LineupError | 'NO_CAPTAIN' | 'NO_KEEPER', string> = {
  LINEUP_SIZE: `Pick exactly ${XI_SIZE} players for the XI.`,
  TOO_MANY_SUBSTITUTES: `Name at most ${MAX_SUBSTITUTES} Impact substitutes.`,
  DUPLICATE_PLAYER: 'A player can be picked once.',
  NOT_IN_SQUAD: 'That player is not in your squad.',
  TOO_MANY_OVERSEAS: 'At most 4 overseas players can be in the XI.',
  CAPTAIN_NOT_IN_XI: 'Choose a captain from the XI.',
  KEEPER_NOT_IN_XI: 'Choose a wicketkeeper from the XI.',
  NO_CAPTAIN: 'Choose a captain from the XI.',
  NO_KEEPER: 'Choose a wicketkeeper from the XI.',
};

/** The draft as a lineup, or what is wrong with it (in plain words). */
export function check(squad: Squad, d: Draft): { lineup: Lineup | null; problems: string[] } {
  const lineup: Lineup = {
    battingOrder: d.xi,
    substitutes: d.subs,
    captainId: d.captainId ?? -1,
    keeperId: d.keeperId ?? -1,
  };
  const players = squad.map((p) => ({ ...p, bat: 0, bowl: 0, lastPrice: 0 }));
  const codes: Array<keyof typeof WORDS> = lineupErrors(players, lineup).map((c) =>
    c === 'CAPTAIN_NOT_IN_XI' && d.captainId === null
      ? 'NO_CAPTAIN'
      : c === 'KEEPER_NOT_IN_XI' && d.keeperId === null
        ? 'NO_KEEPER'
        : c,
  );
  const problems = [...new Set(codes.map((c) => WORDS[c]))];
  return { lineup: problems.length ? null : lineup, problems };
}

/** The playoff matches' names (README "Playoffs"). */
export const STAGE_WORDS: Record<MatchSummary['stage'], string> = {
  LEAGUE: 'League',
  Q1: 'Qualifier 1',
  ELIM: 'Eliminator',
  Q2: 'Qualifier 2',
  FINAL: 'Final',
};

export const overs = (balls: number) =>
  `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ''}`;

/** "Mumbai 187/6 (20) beat Chennai 170/9 (20) by 17 runs" (team names from the caller). */
export function resultLine(m: MatchSummary, name: (id: number) => string): string {
  const score = (id: number) => {
    const s = id === m.home ? m.homeScore : m.awayScore;
    return `${name(id)} ${s.runs}/${s.wickets} (${overs(s.balls)})`;
  };
  const first = m.battedFirst;
  const second = first === m.home ? m.away : m.home;
  if (m.winner === null) return `${score(first)} v ${score(second)}: no result`;
  const loser = m.winner === m.home ? m.away : m.home;
  return `${score(m.winner)} beat ${score(loser)} ${margin(m)}`;
}

/** "by 17 runs", "by 1 wicket", "in the Super Over". */
export const margin = (m: MatchSummary): string =>
  m.superOver
    ? 'in the Super Over'
    : m.byRuns !== null
      ? `by ${m.byRuns} run${m.byRuns === 1 ? '' : 's'}`
      : `by ${m.byWickets} wicket${m.byWickets === 1 ? '' : 's'}`;

/** A score as on a scoreboard: "157" and "all out", or "175/6". */
export const scoreText = (s: MatchSummary['homeScore']) => ({
  runs: s.wickets === 10 ? String(s.runs) : `${s.runs}/${s.wickets}`,
  detail: `${s.wickets === 10 ? 'all out, ' : ''}${overs(s.balls)} overs`,
});

/** Runs per 100 balls and runs an over, for showing only. */
export const strikeRate = (runs: number, balls: number): string =>
  balls ? (Math.round((runs * 1000) / balls) / 10).toFixed(1) : '–';
export const economy = (runs: number, balls: number): string =>
  balls ? (Math.round((runs * 60) / balls) / 10).toFixed(1) : '–';

/** What a ball in the ball-by-ball was, for its colour. */
export function ballKind(text: string): 'WICKET' | 'SIX' | 'FOUR' | 'DOT' | 'EXTRA' | 'RUNS' {
  if (text === 'W') return 'WICKET';
  if (text === '6') return 'SIX';
  if (text === '4') return 'FOUR';
  if (text === '0') return 'DOT';
  return /[a-z]/.test(text) ? 'EXTRA' : 'RUNS';
}

/** The matchdays played, newest first, each with a short name for its button. */
export function resultDays(
  results: readonly MatchSummary[],
): { day: number; short: string; title: string }[] {
  return [...new Set(results.map((r) => r.matchday))]
    .sort((a, b) => b - a)
    .map((day) => {
      const stages = [...new Set(results.filter((r) => r.matchday === day).map((r) => r.stage))];
      const playoff = stages.some((s) => s !== 'LEAGUE');
      const words = stages.map((s) => STAGE_WORDS[s]).join(' and ');
      return {
        day,
        short: playoff ? words : `Day ${day}`,
        title: playoff ? `Matchday ${day}: ${words}` : `Matchday ${day}`,
      };
    });
}

/** Notes for an owner's side: the AI's lineup, their last lineup reused, the AI covering them. */
export function sideNotes(m: MatchSummary, side: 'home' | 'away', isHuman: boolean): string[] {
  if (!isHuman) return [];
  const lineup = side === 'home' ? m.homeLineup : m.awayLineup;
  const covered = side === 'home' ? m.homeCovered : m.awayCovered;
  return [
    ...(lineup === 'AI' ? ['AI lineup'] : lineup === 'LAST' ? ['last lineup'] : []),
    ...(covered ? ['AI cover'] : []),
  ];
}
