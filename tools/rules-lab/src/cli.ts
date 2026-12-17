// pnpm sim --leagues 100 --seasons 5 --seed 42 [--out report.json]
import { writeFileSync } from 'node:fs';
import { loadData } from './data';
import { runLeague } from './league';
import { buildReport, formatReport } from './report';
import { mixSeed } from './seeds';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  if (!Number.isInteger(v) || v < (name === 'seed' ? 0 : 1))
    throw new RangeError(`--${name} must be a whole number`);
  return v;
}

const leagues = arg('leagues', 100);
const seasons = arg('seasons', 5);
const seed = arg('seed', 42);
const outAt = process.argv.indexOf('--out');
const data = loadData();
const started = performance.now();
const results = Array.from({ length: leagues }, (_, i) =>
  runLeague(data, mixSeed(seed, i), seasons),
);
const report = buildReport(data, results, seed);
console.log(formatReport(report));
console.log(`\n(${((performance.now() - started) / 1000).toFixed(1)} s)`);
if (outAt >= 0 && process.argv[outAt + 1])
  writeFileSync(process.argv[outAt + 1] as string, `${JSON.stringify(report, null, 2)}\n`);
process.exitCode = report.violations > 0 ? 1 : 0;
