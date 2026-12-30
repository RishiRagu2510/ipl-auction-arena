// The story of a match and of a season (docs/adr/0075), worked out from what the server told: the
// partnerships, the over that turned a match, what a team needs, and landmarks as they happen.
// Tested in test/story.test.ts.
import type { HandView, Highlights, LiveView, Scorecard } from '@arena/contracts';

type Innings = Scorecard['innings'][number];
type Name = (franchiseId: number) => string;

export interface Partnership {
  names: [string, string];
  runs: number;
  balls: number;
  /** Which wicket it was for (1 to 10). */
  wicket: number;
  unbroken: boolean;
}

/** Every stand of an innings, extras included, in order: from the fall of wickets. */
export function partnerships(inn: Innings): Partnership[] {
  // The batting list is in the order they came in.
  const [a, b, ...next] = inn.batting;
  if (!a || !b) return [];
  let pair = [a, b];
  let [runs, balls] = [0, 0];
  const out: Partnership[] = [];
  const add = (r: number, n: number, wicket: number, unbroken: boolean) =>
    out.push({
      names: [pair[0]?.name ?? '', pair[1]?.name ?? ''],
      runs: r - runs,
      balls: n - balls,
      wicket,
      unbroken,
    });
  for (const w of inn.fallOfWickets) {
    add(w.runs, w.balls, w.wicket, false);
    [runs, balls] = [w.runs, w.balls];
    const come = next.shift();
    pair = pair.flatMap((p) => (p.playerId === w.player.playerId ? (come ? [come] : []) : [p]));
  }
  if (pair.length === 2 && (inn.balls > balls || inn.runs > runs))
    add(inn.runs, inn.balls, inn.fallOfWickets.length + 1, true);
  return out;
}

export const bestStand = (inn: Innings): Partnership | null =>
  partnerships(inn).reduce<Partnership | null>((m, p) => (!m || p.runs > m.runs ? p : m), null);

export const wicketsIn = (balls: readonly string[]) => balls.filter((b) => b === 'W').length;

/** What a wicket is worth, in runs, when overs are compared. */
const WICKET_RUNS = 6;

export interface TurningPoint {
  innings: number;
  over: number;
  bowler: string;
  runs: number;
  wickets: number;
  batting: number;
  /** The winners were batting. */
  won: 'BAT' | 'BOWL';
}

/**
 * The over that did most for the winners: against the match's runs an over, a wicket counting as 6
 * runs. None when there is no winner, or a Super Over decided it.
 */
export function turningPoint(
  c: Pick<Scorecard, 'innings' | 'summary' | 'superOvers'>,
): TurningPoint | null {
  const { winner } = c.summary;
  if (winner === null || c.superOvers.length) return null;
  const all = c.innings.flatMap((inn, i) => inn.overs.map((o) => ({ ...o, inn, innings: i + 1 })));
  const total = all.reduce((t, o) => t + o.runs, 0);
  let best: { swing: number; at: TurningPoint } | null = null;
  for (const o of all) {
    const wickets = wicketsIn(o.balls);
    const batted = o.inn.franchiseId === winner;
    // Whole numbers: everything times the number of overs.
    const forBatting = (o.runs - wickets * WICKET_RUNS) * all.length - total;
    const swing = batted ? forBatting : -forBatting;
    if (!best || swing > best.swing)
      best = {
        swing,
        at: {
          innings: o.innings,
          over: o.over + 1,
          bowler: o.bowler.name,
          runs: o.runs,
          wickets,
          batting: o.inn.franchiseId,
          won: batted ? 'BAT' : 'BOWL',
        },
      };
  }
  return best?.at ?? null;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function turningLine(t: TurningPoint, name: Name): string {
  if (t.won === 'BAT')
    return `${name(t.batting)} took ${plural(t.runs, 'run')} off ${t.bowler} in over ${t.over}.`;
  const took = t.wickets ? ` and took ${plural(t.wickets, 'wicket')}` : '';
  return `${t.bowler} gave ${plural(t.runs, 'run')}${took} in over ${t.over} against ${name(t.batting)}.`;
}

/** What a team needs, in one line. Net run rate can decide only between level teams. */
export function raceLine(r: Highlights['race'][number]): string {
  if (r.status === 'THROUGH') return 'Through to the playoffs.';
  if (r.status === 'OUT') return 'Out of the playoffs.';
  if (r.left === 0) return 'All played: waiting for the other results.';
  const games = r.left === 1 ? 'the last match' : `all ${r.left} matches left`;
  const last = r.canLose === 0;
  if (r.winsNeeded === 1)
    return `Win ${r.left === 1 ? 'the last match' : '1 more match'} and you are in.`;
  if (r.winsNeeded !== null)
    return r.winsNeeded === r.left
      ? `Win ${games} to be sure of a place.${last ? ' One defeat and you are out.' : ''}`
      : `Win ${r.winsNeeded} of the ${r.left} matches left to be sure of a place.`;
  return last
    ? `Must win ${games}, and then other results or net run rate must go your way.`
    : `Winning ${games} may still need other results or net run rate.`;
}

export const MILESTONE_WORDS: Record<Highlights['milestones'][number]['kind'], string> = {
  FIFTY: 'Fifty',
  HUNDRED: 'Hundred',
  FIVE_WICKETS: 'Five wickets',
  HAT_TRICK: 'Hat-trick',
};

export interface Figures {
  /** A batter's runs or a bowler's wickets, by who and what. bowled: his balls and runs given. */
  [key: string]: {
    name: string;
    kind: 'RUNS' | 'WICKETS';
    n: number;
    bowled?: { balls: number; runs: number };
  };
}

export type LandmarkCue = 'fifty' | 'hundred' | 'fiveWickets' | 'hatTrick';
/** Each bowler's wickets with his latest balls in a row, by his key in the figures. */
export type InARow = Readonly<Record<string, number>>;

/**
 * Follows each bowler's wickets in a row between two looks at a match: another bowler's over between
 * does not end the run; any other ball of his own (runs, a no-ball, a dot) does.
 */
export function wicketsInARow(before: Figures, now: Figures, row: InARow): InARow {
  const next: Record<string, number> = { ...row };
  for (const [key, f] of Object.entries(now)) {
    if (!f.bowled) continue;
    const had = before[key];
    const wickets = f.n - (had?.n ?? 0);
    const balls = f.bowled.balls - (had?.bowled?.balls ?? 0);
    const runs = f.bowled.runs - (had?.bowled?.runs ?? 0);
    if (!wickets && !balls && !runs) continue;
    next[key] = wickets > 0 && wickets === balls && !runs ? (row[key] ?? 0) + wickets : 0;
  }
  return next;
}

/** The landmark just reached, if any, between two looks at a match: what to say and its sound. */
export function landmark(
  before: Figures,
  now: Figures,
  rowBefore: InARow = {},
  row: InARow = {},
): { line: string; cue: LandmarkCue } | null {
  for (const [key, f] of Object.entries(now)) {
    const had = before[key]?.n ?? 0;
    const passed = (n: number) => had < n && f.n >= n;
    if (f.kind === 'RUNS' && passed(100)) return { line: `Hundred for ${f.name}!`, cue: 'hundred' };
    if (f.kind === 'RUNS' && passed(50)) return { line: `Fifty for ${f.name}!`, cue: 'fifty' };
    // 4 in 4 is still one hat-trick; 6 in 6 are two (as in the season's records).
    if (Math.floor((row[key] ?? 0) / 3) > Math.floor((rowBefore[key] ?? 0) / 3))
      return {
        line: `Hat-trick${passed(5) ? ' and five wickets' : ''} for ${f.name}!`,
        cue: 'hatTrick',
      };
    if (f.kind === 'WICKETS' && passed(5))
      return { line: `Five wickets for ${f.name}!`, cue: 'fiveWickets' };
  }
  return null;
}

/** A hand cricket match: every batter and bowler so far. */
export const handFigures = (v: Pick<HandView, 'innings'>): Figures =>
  Object.fromEntries(
    v.innings.flatMap((i) => [
      ...(i.batting ?? []).map((b) => [
        `r${b.playerId}`,
        { name: b.name, kind: 'RUNS' as const, n: b.runs },
      ]),
      ...(i.bowling ?? []).map((b) => [
        `w${b.playerId}`,
        {
          name: b.name,
          kind: 'WICKETS' as const,
          n: b.wickets,
          bowled: { balls: b.legalBalls, runs: b.runs },
        },
      ]),
    ]),
  );

/** A match played over by over: the two batters. */
export const creaseFigures = (v: Pick<LiveView, 'atCrease'>): Figures =>
  Object.fromEntries(
    v.atCrease.map((b) => [b.name, { name: b.name, kind: 'RUNS' as const, n: b.runs }]),
  );

/** How many of the best XI each team has, the most first. */
export function teamsInXi(team: Highlights['team']): { franchiseId: number; players: number }[] {
  const n = new Map<number, number>();
  for (const p of team) n.set(p.franchiseId, (n.get(p.franchiseId) ?? 0) + 1);
  return [...n]
    .map(([franchiseId, players]) => ({ franchiseId, players }))
    .sort((a, b) => b.players - a.players || a.franchiseId - b.franchiseId);
}

/** What a player of the best XI is shown for: bowlers' wickets first, everyone else's runs. */
export function xiFigures(
  p: Pick<Highlights['team'][number], 'role' | 'runs' | 'wickets'>,
): { value: number; unit: string }[] {
  const runs = { value: p.runs, unit: p.runs === 1 ? 'run' : 'runs' };
  const wickets = { value: p.wickets, unit: p.wickets === 1 ? 'wicket' : 'wickets' };
  if (p.role === 'PACE' || p.role === 'SPIN') return p.runs ? [wickets, runs] : [wickets];
  return p.wickets || p.role === 'AR' ? [runs, wickets] : [runs];
}
