// Searches the game-situation settings (P4-02; docs/adr/0042) and prints the best against the
// owner's bands: 1st-innings all-out 6-10%, 2nd-innings 12-18%, 1st-innings runs and wickets
// within 4% of the real 2023-2026 averages. Run: pnpm --filter @arena/rules-lab calibrate
import { NO_SITUATION, type SituationModel } from '@arena/sim-engine';
import { calibrate } from '../src/calibration';
import { loadData } from '../src/data';

const data = loadData();
const N = Number(process.argv[2] ?? 1500);
const base = calibrate(data, NO_SITUATION, N);
console.log('no situation', JSON.stringify(base));
const score = (r: ReturnType<typeof calibrate>) => {
  const rel = (a: number, b: number) => Math.abs(a - b) / b;
  return (
    Math.abs(r.first.allOutPct - 7.7) / 2 +
    Math.abs(r.second.allOutPct - 15.1) / 3 +
    (rel(r.first.runs, r.real.first.runs) * 100) / 4 +
    (rel(r.first.wickets, r.real.first.wickets) * 100) / 4
  );
};
let best: { m: SituationModel; r: ReturnType<typeof calibrate>; s: number } | null = null;
for (const protectFrom of [3, 4, 5])
  for (const protect of [300, 500, 700])
    for (const accelerate of [0, 60, 120])
      for (const chase of [40, 80, 120]) {
        const m: SituationModel = {
          protectFrom,
          protect,
          accelerateFrom: 3,
          accelerate,
          chase,
          par: 95,
          boundary: 800,
          wicket: 1000,
          dot: 500,
        };
        const r = calibrate(data, m, N);
        const s = score(r);
        if (!best || s < best.s) {
          best = { m, r, s };
          console.log(
            s.toFixed(2),
            JSON.stringify(m),
            JSON.stringify({ f: r.first, s: r.second, chase: r.chaseWinPct.toFixed(1) }),
          );
        }
      }
console.log('BEST', JSON.stringify(best));
