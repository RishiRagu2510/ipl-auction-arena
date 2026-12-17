// Fits the role starting values and the rating model to the real role evidence (P0-06, part 2;
// docs/adr/0010). Writes data/out/role-ratings-candidate.json with status PROPOSED; the approved
// values are in role-ratings-v1.json and change only with the owner's approval. Run: pnpm calibrate
import { readFileSync, writeFileSync } from 'node:fs';
import {
  adjustedWeight,
  type BaseRates,
  type PhaseName,
  phaseTables,
  type RatingModel,
  simulateMatch,
  type TeamSheet,
} from '../src/index';

const file = (p: string) => new URL(`../../../data/${p}`, import.meta.url);
const RATES: BaseRates = JSON.parse(readFileSync(file('out/base-rates.json'), 'utf8'));
const EVIDENCE = JSON.parse(readFileSync(file('out/role-evidence.json'), 'utf8'));
const TABLES = phaseTables(RATES);
const PHASES: PhaseName[] = ['powerplay', 'middle', 'death'];
const WICKET_STRENGTH = 10; // owner decision: 1 point of edge = 1% wicket chance
const BOWLER_KINDS = new Set([
  'bowled',
  'caught',
  'caught and bowled',
  'lbw',
  'stumped',
  'hit wicket',
]);

type Stat = { balls: number; runs: number; out: number };
const sum = (
  groups: string[],
  src: Record<string, Record<PhaseName, Record<string, number>>>,
  outKey: string,
) => {
  const by: Record<PhaseName, Stat> = {} as Record<PhaseName, Stat>;
  for (const ph of PHASES) {
    by[ph] = { balls: 0, runs: 0, out: 0 };
    for (const g of groups) {
      const r = src[g]?.[ph];
      if (!r) throw new Error(`missing evidence ${g} ${ph}`);
      by[ph].balls += r.balls ?? 0;
      by[ph].runs += r.runs ?? 0;
      by[ph].out += r[outKey] ?? 0;
    }
  }
  return by;
};

// Owner-approved mapping (17 Dec 2026).
const BAT_GROUPS = {
  BAT_WK: sum(['1-3', '4-5'], EVIDENCE.batting_by_position, 'dismissals'),
  AR: sum(['6-7'], EVIDENCE.batting_by_position, 'dismissals'),
  BOWLER: sum(['8-11'], EVIDENCE.batting_by_position, 'dismissals'),
};
const BOWL_GROUPS = {
  BOWLER: sum(['4 overs'], EVIDENCE.bowling_by_overs_bowled, 'wickets'),
  AR: sum(['2 overs', '3 overs'], EVIDENCE.bowling_by_overs_bowled, 'wickets'),
  BAT_WK: sum(['1 over'], EVIDENCE.bowling_by_overs_bowled, 'wickets'),
};
type Group = keyof typeof BAT_GROUPS;
const GROUPS: Group[] = ['BAT_WK', 'AR', 'BOWLER'];

/** Expected runs off the bat and chance of a dismissal on a fair ball, with this edge. */
function perBall(ph: PhaseName, edge: number, m: RatingModel) {
  const t = TABLES[ph];
  let total = 0;
  let runs = 0;
  let wicket = 0;
  for (const o of t.legalOutcomes) {
    const w = adjustedWeight(o.value, o.weight, 50 + edge, 50, m);
    total += w;
    if (o.value === 'wicket') wicket += w;
    else if (o.value.startsWith('bat_')) runs += w * Number(o.value.slice(4));
  }
  const kinds = t.dismissals.reduce((s, d) => s + d.weight, 0);
  const credited =
    t.dismissals.filter((d) => BOWLER_KINDS.has(d.value)).reduce((s, d) => s + d.weight, 0) / kinds;
  return { runs: runs / total, wicket: wicket / total, credited };
}

interface Params {
  bat: Record<Group, number>;
  bowl: Record<Group, number>;
  boundary: number;
  dot: number;
}
const model = (p: Params): RatingModel => ({
  boundary: p.boundary,
  dot: p.dot,
  wicket: WICKET_STRENGTH,
});

function predict(p: Params) {
  const m = model(p);
  const rows: Array<{
    what: string;
    group: Group;
    actualRuns: number;
    predRuns: number;
    actualOut: number;
    predOut: number;
    balls: number;
  }> = [];
  for (const g of GROUPS) {
    let pr = 0;
    let po = 0;
    for (const ph of PHASES) {
      const s = BAT_GROUPS[g][ph];
      const b = perBall(ph, p.bat[g] - 50, m);
      pr += s.balls * b.runs;
      po += s.balls * b.wicket;
    }
    const a = Object.values(BAT_GROUPS[g]);
    rows.push({
      what: 'batting',
      group: g,
      actualRuns: a.reduce((s, x) => s + x.runs, 0),
      predRuns: pr,
      actualOut: a.reduce((s, x) => s + x.out, 0),
      predOut: po,
      balls: a.reduce((s, x) => s + x.balls, 0),
    });
  }
  for (const g of GROUPS) {
    let pr = 0;
    let po = 0;
    for (const ph of PHASES) {
      const s = BOWL_GROUPS[g][ph];
      const b = perBall(ph, 50 - p.bowl[g], m);
      pr += s.balls * b.runs;
      po += s.balls * b.wicket * b.credited;
    }
    const a = Object.values(BOWL_GROUPS[g]);
    rows.push({
      what: 'bowling',
      group: g,
      actualRuns: a.reduce((s, x) => s + x.runs, 0),
      predRuns: pr,
      actualOut: a.reduce((s, x) => s + x.out, 0),
      predOut: po,
      balls: a.reduce((s, x) => s + x.balls, 0),
    });
  }
  return rows;
}

const loss = (p: Params) =>
  predict(p).reduce(
    (s, r) => s + Math.log(r.predRuns / r.actualRuns) ** 2 + Math.log(r.predOut / r.actualOut) ** 2,
    0,
  );

// Coordinate descent over whole numbers: ratings 0..99, strengths 0..40 per mille per point.
let best: Params = {
  bat: { BAT_WK: 50, AR: 50, BOWLER: 50 },
  bowl: { BAT_WK: 50, AR: 50, BOWLER: 50 },
  boundary: 10,
  dot: 10,
};
let bestLoss = loss(best);
for (let improved = true; improved; ) {
  improved = false;
  const moves: Array<(p: Params, d: number) => Params | undefined> = [
    ...GROUPS.flatMap((g) => [
      (p: Params, d: number) =>
        p.bat[g] + d < 0 || p.bat[g] + d > 99
          ? undefined
          : { ...p, bat: { ...p.bat, [g]: p.bat[g] + d } },
      (p: Params, d: number) =>
        p.bowl[g] + d < 0 || p.bowl[g] + d > 99
          ? undefined
          : { ...p, bowl: { ...p.bowl, [g]: p.bowl[g] + d } },
    ]),
    (p, d) =>
      p.boundary + d < 0 || p.boundary + d > 40 ? undefined : { ...p, boundary: p.boundary + d },
    (p, d) => (p.dot + d < 0 || p.dot + d > 40 ? undefined : { ...p, dot: p.dot + d }),
  ];
  for (const move of moves) {
    for (const d of [-5, 5, -1, 1]) {
      const next = move(best, d);
      if (!next) continue;
      const l = loss(next);
      if (l < bestLoss - 1e-12) {
        best = next;
        bestLoss = l;
        improved = true;
      }
    }
  }
}

const roles = {
  BAT: { bat: best.bat.BAT_WK, bowl: best.bowl.BAT_WK },
  WK: { bat: best.bat.BAT_WK, bowl: best.bowl.BAT_WK },
  AR: { bat: best.bat.AR, bowl: best.bowl.AR },
  PACE: { bat: best.bat.BOWLER, bowl: best.bowl.BOWLER },
  SPIN: { bat: best.bat.BOWLER, bowl: best.bowl.BOWLER },
};
const fit = predict(best).map((r) => ({
  what: r.what,
  group: r.group,
  balls: r.balls,
  actualPer100: Number(((100 * r.actualRuns) / r.balls).toFixed(1)),
  fittedPer100: Number(((100 * r.predRuns) / r.balls).toFixed(1)),
  actualBallsPerOut: Number((r.balls / r.actualOut).toFixed(1)),
  fittedBallsPerOut: Number((r.balls / r.predOut).toFixed(1)),
}));

// Check in full simulated matches: XIs shaped like the mapping (4 BAT, WK, 2 AR, 2 PACE, 2 SPIN).
const xi = (franchiseId: number, base: number): TeamSheet => {
  const shape: Array<keyof typeof roles> = [
    'BAT',
    'BAT',
    'BAT',
    'WK',
    'BAT',
    'AR',
    'AR',
    'PACE',
    'SPIN',
    'PACE',
    'SPIN',
  ];
  const battingOrder = shape.map((r, i) => ({
    playerId: base + i,
    bat: roles[r].bat,
    bowl: roles[r].bowl,
  }));
  return { franchiseId, battingOrder, bowlers: battingOrder.slice(5).map((p) => p.playerId) };
};
const home = xi(1, 1000);
const away = xi(2, 2000);
const N = 3000;
const pos = { '1-5': [0, 0, 0], '6-7': [0, 0, 0], '8-11': [0, 0, 0] } as Record<
  string,
  [number, number, number]
>;
let first = 0;
let firstW = 0;
for (let seed = 0; seed < N; seed++) {
  const mt = simulateMatch({ seed, home, away, rates: RATES, model: model(best) });
  first += mt.innings[0].runs;
  firstW += mt.innings[0].wickets;
  for (const e of mt.events) {
    if (e.kind !== 'LEGAL') continue;
    const idx = (e.batter % 1000) + 1;
    const g = idx <= 5 ? '1-5' : idx <= 7 ? '6-7' : '8-11';
    const row = pos[g] as [number, number, number];
    row[0]++;
    row[1] += e.batRuns;
    if (e.wicket && e.wicket.playerOut === e.batter) row[2]++;
  }
}
const realFirst = RATES.innings_totals.first_innings;
const check = {
  matches: N,
  firstInningsRuns: [
    Number((first / N).toFixed(1)),
    Number((realFirst.runs / realFirst.innings).toFixed(1)),
  ],
  firstInningsWickets: [
    Number((firstW / N).toFixed(2)),
    Number((realFirst.wickets / realFirst.innings).toFixed(2)),
  ],
  battingByPosition: Object.fromEntries(
    Object.entries(pos).map(([g, [b, r, o]]) => [
      g,
      { per100: Number(((100 * r) / b).toFixed(1)), ballsPerOut: Number((b / o).toFixed(1)) },
    ]),
  ),
};

const out = {
  schema_version: 1,
  status: 'PROPOSED',
  note: 'Candidate fitted to data/out/role-evidence.json. Not used: the approved values are in role-ratings-v1.json (docs/adr/0010).',
  model: model(best),
  roles,
  fit,
  check,
};
writeFileSync(file('out/role-ratings-candidate.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ model: out.model, roles, lossBest: Number(bestLoss.toFixed(5)) }));
console.table(fit);
console.log(JSON.stringify(check, null, 1));
