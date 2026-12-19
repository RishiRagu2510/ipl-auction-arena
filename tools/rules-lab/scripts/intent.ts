// Measures called batting intent (P4-05; docs/adr/0045) for the owner's approval: how much ATTACK
// and DEFEND change runs and wickets, and whether always pressing one button wins more matches
// than leaving it to the game situation (it should not: the skill is in when to press it).
// Real XIs from the 2027 pool (drawSides), real base rates.
// Run: pnpm --filter @arena/rules-lab exec tsx scripts/intent.ts [matches] [firstSeed] [b/w/d,...]
import { type IntentModel, type OverCall, simulateMatch, simulateUntil } from '@arena/sim-engine';
import { drawSides } from '../src/calibration';
import { loadData } from '../src/data';

const data = loadData();
const N = Number(process.argv[2] ?? 2000);
const FIRST = Number(process.argv[3] ?? 1);
const grid = (process.argv[4] ?? '200/450/100').split(',').map((g) => {
  const [boundary, wicket, dot] = g.split('/').map(Number) as [number, number, number];
  return { boundary, wicket, dot };
});

type Mode = 'NONE' | 'ATTACK' | 'DEFEND' | 'DEATH_ATTACK';
/** One side presses the button in every over it bats (DEATH_ATTACK: overs 17-20 only). */
export function measure(intents: IntentModel, innings: 1 | 2) {
  const out: Record<string, number> = {};
  for (const mode of ['NONE', 'ATTACK', 'DEFEND', 'DEATH_ATTACK'] as Mode[]) {
    let runs = 0;
    let wkts = 0;
    let balls = 0;
    let allOut = 0;
    let wins = 0;
    for (let i = 0; i < N; i++) {
      const seed = FIRST + i;
      const [home, away] = drawSides(data, seed);
      const s = simulateUntil({ seed, home, away, rates: data.rates }, { innings: 1, over: 0 });
      if (!('paused' in s)) throw new Error('no window');
      const me = innings === 1 ? s.paused.batting : s.paused.fielding;
      const calls: OverCall[] = [];
      if (mode !== 'NONE')
        for (let over = mode === 'DEATH_ATTACK' ? 16 : 0; over < 20; over++)
          calls.push({
            innings,
            over,
            franchiseId: me,
            intent: mode === 'DEFEND' ? 'DEFEND' : 'ATTACK',
          });
      const r = simulateMatch({ seed, home, away, rates: data.rates, calls, intents });
      const inn = r.innings[innings - 1];
      runs += inn.runs;
      wkts += inn.wickets;
      balls += inn.legalBalls;
      if (inn.wickets === 10) allOut++;
      if (r.result.kind !== 'NO_RESULT' && r.result.winner === me) wins++;
    }
    out[`${mode}.runs`] = runs / N;
    out[`${mode}.rpo`] = (6 * runs) / balls;
    out[`${mode}.wkts`] = wkts / N;
    out[`${mode}.allOut%`] = (100 * allOut) / N;
    out[`${mode}.win%`] = (100 * wins) / N;
  }
  return out;
}
const r2 = (v: number) => Math.round(v * 100) / 100;
for (const g of grid)
  for (const innings of [1, 2] as const) {
    const r = measure(g, innings);
    console.log(
      JSON.stringify({
        ...g,
        innings,
        ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, r2(v)])),
      }),
    );
  }
