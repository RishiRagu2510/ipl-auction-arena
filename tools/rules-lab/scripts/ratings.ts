// The rating update design check (ROADMAP P5-04; docs/adr/0052): bot leagues from the real pool
// play season after season with the rating update between seasons, and the spread of the league
// adjustments is reported season by season. Same seed, same report. The approved rules by default;
// --league --pull 0 is the first (README) design.
// pnpm --filter @arena/rules-lab ratings --leagues 20 --seasons 20 --seed 42 [--pull 20] [--step 5]
//   [--cap 15] [--k-bat 300] [--k-bowl 240] [--league] [--out report.json]
import { writeFileSync } from 'node:fs';
import { RATING_RULES, type RatingRules } from '@arena/rules';
import { calibrationTable } from '@arena/sim-engine';
import { loadData } from '../src/data';
import { runLeague, type SeasonRecord } from '../src/league';
import { mixSeed } from '../src/seeds';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  if (!Number.isInteger(v) || v < 0) throw new RangeError(`--${name} must be a whole number`);
  return v;
};
const leagues = arg('leagues', 20);
const seasons = arg('seasons', 20);
const seed = arg('seed', 42);
const rules: RatingRules = {
  ...RATING_RULES,
  kBat: arg('k-bat', RATING_RULES.kBat),
  kBowl: arg('k-bowl', RATING_RULES.kBowl),
  maxStep: arg('step', RATING_RULES.maxStep),
  maxAdjustment: arg('cap', RATING_RULES.maxAdjustment),
  pullPct: arg('pull', RATING_RULES.pullPct),
  baseline: process.argv.includes('--league') ? 'LEAGUE' : RATING_RULES.baseline,
};
const data = loadData();
const table = calibrationTable(data.rates);
const started = performance.now();
const runs: SeasonRecord[][] = Array.from({ length: leagues }, (_, i) =>
  runLeague(data, mixSeed(seed, i), seasons, undefined, { table, rules }),
);

const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
/** Least-squares slope and intercept of y on x. */
const fit = (pts: Array<[number, number]>) => {
  const mx = mean(pts.map((p) => p[0]));
  const my = mean(pts.map((p) => p[1]));
  const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  const slope = sxx ? pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / sxx : 0;
  return { slope, intercept: my - slope * mx };
};

const BATTERS = new Set(['BAT', 'WK']);
const BOWLERS = new Set(['PACE', 'SPIN']);
const start = data.roles;
const rows = [];
for (let s = 0; s < seasons; s++) {
  const recs = runs.map((r) => r[s] as SeasonRecord);
  const all = recs.flatMap((r) => r.ratings ?? []);
  const bat = all.filter((x) => BATTERS.has(x.role) && x.ballsFaced >= rules.minBallsFaced);
  const arBat = all.filter((x) => x.role === 'AR' && x.ballsFaced >= rules.minBallsFaced);
  const bowl = all.filter((x) => BOWLERS.has(x.role) && x.ballsBowled >= rules.minBallsBowled);
  const arBowl = all.filter((x) => x.role === 'AR' && x.ballsBowled >= rules.minBallsBowled);
  const atCap = (xs: number[]) =>
    xs.filter((x) => Math.abs(x) >= rules.maxAdjustment).length / (xs.length || 1);
  const first = recs.reduce(
    (t, r) => ({ runs: t.runs + r.firstInnings.runs, n: t.n + r.firstInnings.innings }),
    { runs: 0, n: 0 },
  );
  rows.push({
    season: s + 1,
    batters: bat.length,
    batSd: sd(bat.map((x) => x.after.bat)),
    batMean: mean(bat.map((x) => x.after.bat)),
    batAtCap: atCap(bat.map((x) => x.after.bat)),
    arBatMean: mean(arBat.map((x) => x.after.bat)),
    arBatSd: sd(arBat.map((x) => x.after.bat)),
    bowlers: bowl.length,
    bowlSd: sd(bowl.map((x) => x.after.bowl)),
    bowlMean: mean(bowl.map((x) => x.after.bowl)),
    bowlAtCap: atCap(bowl.map((x) => x.after.bowl)),
    arBowlMean: mean(arBowl.map((x) => x.after.bowl)),
    arBowlSd: sd(arBowl.map((x) => x.after.bowl)),
    firstInnings: first.runs / first.n,
    // Is the implied rating an unbiased reading of the rating played with? slope 1, intercept 0.
    batFit: fit(
      bat.map((x) => [x.before.bat, (x.impliedBat as number) - start[x.role as 'BAT'].bat]),
    ),
    bowlFit: fit(
      bowl.map((x) => [x.before.bowl, (x.impliedBowl as number) - start[x.role as 'PACE'].bowl]),
    ),
  });
}
// Luck test: with every same-role player alike in season 1, the season-1 adjustments are luck
// alone. How much of a season's adjustment is still there 1, 5 and 10 seasons on?
const carry = (lag: number) => {
  const pts: Array<[number, number]> = [];
  for (const r of runs)
    for (let s = 0; s + lag < seasons; s++) {
      const now = new Map((r[s]?.ratings ?? []).map((x) => [x.playerId, x]));
      for (const later of r[s + lag]?.ratings ?? []) {
        const x = now.get(later.playerId);
        if (x && BATTERS.has(x.role) && x.ballsFaced >= rules.minBallsFaced)
          pts.push([x.after.bat, later.after.bat]);
      }
    }
  return fit(pts).slope;
};
const report = {
  leagues,
  seasons,
  seed,
  rules,
  rows,
  carry: { 1: carry(1), 5: carry(5), 10: carry(10) },
  seconds: Math.round((performance.now() - started) / 1000),
};
const f = (x: number, d = 2) => x.toFixed(d);
console.log(
  `Rules ${JSON.stringify(rules)}; ${leagues} leagues x ${seasons} seasons, seed ${seed}`,
);
console.log(
  'Season | Bat SD | Bat mean | Bat at cap | AR bat mean | Bowl SD | Bowl mean | Bowl at cap | AR bowl mean | 1st inns | bat fit (slope, int) | bowl fit',
);
for (const r of rows)
  console.log(
    [
      r.season,
      f(r.batSd),
      f(r.batMean),
      `${f(100 * r.batAtCap, 1)}%`,
      f(r.arBatMean),
      f(r.bowlSd),
      f(r.bowlMean),
      `${f(100 * r.bowlAtCap, 1)}%`,
      f(r.arBowlMean),
      f(r.firstInnings, 1),
      `${f(r.batFit.slope)}, ${f(r.batFit.intercept)}`,
      `${f(r.bowlFit.slope)}, ${f(r.bowlFit.intercept)}`,
    ].join(' | '),
  );
console.log(
  `Batters' adjustment carried 1 season on: ${f(report.carry[1])}, 5: ${f(report.carry[5])}, 10: ${f(report.carry[10])}`,
);
console.log(`(${report.seconds} s)`);
const outAt = process.argv.indexOf('--out');
if (outAt >= 0 && process.argv[outAt + 1])
  writeFileSync(process.argv[outAt + 1] as string, `${JSON.stringify(report, null, 2)}\n`);
