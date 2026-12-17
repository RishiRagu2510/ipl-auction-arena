// Pure helpers for the simulator preview: read the data files, pick two XIs from the real 2027
// pool, and sum up many matches. No DOM here, so it can be tested.
import {
  type BaseRates,
  type MatchResult,
  type Player,
  seededRandom,
  type TeamSheet,
} from '@arena/sim-engine';

export interface PoolPlayer {
  playerId: number;
  name: string;
  country: string;
  role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
  isOverseas: boolean;
}

export interface Team {
  franchiseId: number;
  name: string;
  code: string;
  primary: string;
  secondary: string;
}

function rows(csv: string): Array<Record<string, string>> {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const cols = (header ?? '').split(',');
  return lines.map((l) => {
    const cells = l.split(',');
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
}

export const parsePlayers = (csv: string): PoolPlayer[] =>
  rows(csv).map((r) => ({
    playerId: Number(r.player_id),
    name: r.player_name ?? '',
    country: r.country ?? '',
    role: r.role as PoolPlayer['role'],
    isOverseas: r.is_overseas === 'Y',
  }));

export const parseTeams = (csv: string): Team[] =>
  rows(csv).map((r) => ({
    franchiseId: Number(r.franchise_id),
    name: r.team_name ?? '',
    code: r.short_code ?? '',
    primary: r.primary_colour ?? '',
    secondary: r.secondary_colour ?? '',
  }));

/** XI make-up for the preview: 4 batters, a keeper, 2 all-rounders, 2 pace, 2 spin; at most 4 overseas. */
export const XI_SHAPE: ReadonlyArray<[PoolPlayer['role'], number]> = [
  ['BAT', 4],
  ['WK', 1],
  ['AR', 2],
  ['PACE', 2],
  ['SPIN', 2],
];
const MAX_OVERSEAS = 4;
export type RoleRatings = Record<PoolPlayer['role'], { bat: number; bowl: number }>;

export interface PreviewXI {
  sheet: TeamSheet;
  players: PoolPlayer[];
}

function pickXI(pool: PoolPlayer[], taken: Set<number>): PoolPlayer[] {
  const need = new Map(XI_SHAPE);
  const xi: PoolPlayer[] = [];
  let overseas = 0;
  for (const p of pool) {
    if (taken.has(p.playerId) || (need.get(p.role) ?? 0) === 0) continue;
    if (p.isOverseas && overseas === MAX_OVERSEAS) continue;
    xi.push(p);
    taken.add(p.playerId);
    need.set(p.role, (need.get(p.role) ?? 0) - 1);
    if (p.isOverseas) overseas++;
  }
  if (xi.length !== 11) throw new RangeError('the pool cannot fill an XI');
  const order = XI_SHAPE.map(([role]) => role);
  return xi.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
}

/** Two different XIs drawn from the pool by a seeded shuffle. The same seed gives the same XIs. */
export function drawXIs(
  pool: readonly PoolPlayer[],
  homeId: number,
  awayId: number,
  seed: number,
  ratings: RoleRatings,
): [PreviewXI, PreviewXI] {
  const shuffled = seededRandom(seed).shuffle([...pool].sort((a, b) => a.playerId - b.playerId));
  const taken = new Set<number>();
  const make = (franchiseId: number): PreviewXI => {
    const players = pickXI(shuffled, taken);
    // Each player starts from his role's approved rating (docs/adr/0010).
    const battingOrder: Player[] = players.map((p) => ({
      playerId: p.playerId,
      ...ratings[p.role],
    }));
    const bowlers = players
      .filter((p) => p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN')
      .map((p) => p.playerId);
    return { sheet: { franchiseId, battingOrder, bowlers }, players };
  };
  return [make(homeId), make(awayId)];
}

export interface Summary {
  matches: number;
  firstInningsRuns: number;
  firstInningsWickets: number;
  firstAllOutPct: number;
  secondAllOutPct: number;
  tiePct: number;
  chasingWinPct: number;
  runsPerOver: Record<'powerplay' | 'middle' | 'death', number>;
}

const PHASE_OVERS = { powerplay: [0, 5], middle: [6, 14], death: [15, 19] } as const;

export function summarize(matches: readonly MatchResult[]): Summary {
  const n = matches.length;
  const mean = (f: (m: MatchResult) => number) => matches.reduce((s, m) => s + f(m), 0) / n;
  const runsPerOver = {} as Summary['runsPerOver'];
  for (const [phase, [first, last]] of Object.entries(PHASE_OVERS) as Array<
    [keyof typeof PHASE_OVERS, readonly [number, number]]
  >) {
    let runs = 0;
    let fair = 0;
    for (const m of matches) {
      for (const e of m.events) {
        if (e.over < first || e.over > last) continue;
        runs += e.batRuns + e.extras.wides + e.extras.noballs + e.extras.byes + e.extras.legbyes;
        if (e.kind === 'LEGAL') fair++;
      }
    }
    runsPerOver[phase] = (6 * runs) / fair;
  }
  return {
    matches: n,
    firstInningsRuns: mean((m) => m.innings[0].runs),
    firstInningsWickets: mean((m) => m.innings[0].wickets),
    firstAllOutPct: 100 * mean((m) => Number(m.innings[0].wickets === 10)),
    secondAllOutPct: 100 * mean((m) => Number(m.innings[1].wickets === 10)),
    tiePct: 100 * mean((m) => Number(m.result.kind === 'TIE')),
    chasingWinPct:
      100 * mean((m) => Number(m.result.kind === 'WIN' && m.result.byWickets !== undefined)),
    runsPerOver,
  };
}

/** The same figures from the real 2023-2026 counts (developer calibration only). */
export function realSummary(
  rates: BaseRates,
): Omit<Summary, 'matches' | 'tiePct' | 'chasingWinPct'> {
  const f = rates.innings_totals.first_innings;
  const s = rates.innings_totals.second_innings;
  const rpo = (p: 'powerplay' | 'middle' | 'death') =>
    (6 * rates.counts_by_phase[p].runs_total) / rates.counts_by_phase[p].legal_balls;
  return {
    firstInningsRuns: f.runs / f.innings,
    firstInningsWickets: f.wickets / f.innings,
    firstAllOutPct: (100 * f.all_out) / f.innings,
    secondAllOutPct: (100 * s.all_out) / s.innings,
    runsPerOver: { powerplay: rpo('powerplay'), middle: rpo('middle'), death: rpo('death') },
  };
}

/** "12.3": the over (1-based count of completed overs) and fair ball, as a scorer writes it. */
export const overBall = (over: number, fairBallInOver: number) => `${over}.${fairBallInOver}`;
export const oversText = (fairBalls: number) => `${Math.floor(fairBalls / 6)}.${fairBalls % 6}`;
